import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { networkInterfaces } from 'node:os';
import type { AddressInfo } from 'node:net';
import type { KitchenTicketStatus } from '@dineflow/shared-types';
import type { KitchenTicketView } from '../../shared/kitchen.js';
import { HubDevices, HubError } from './hub-devices.js';
import { KDS_CSS, KDS_HTML, KDS_JS } from './kds-page.js';
import { RemoteTickets } from './hub-relay.js';

export interface HubKitchen {
  list(station?: string): KitchenTicketView[];
  setStatus(ticketId: string, status: KitchenTicketStatus): KitchenTicketView;
  stations(): { code: string; name: string; targetMinutes: number }[];
}

const MAX_BODY = 4096;
/** A till forwarding its whole open set of tickets. */
const MAX_TICKETS_BODY = 1024 * 1024;
const STATUSES = new Set(['NEW', 'PREPARING', 'READY', 'DONE']);
const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'cache-control': 'no-store',
};

/** This till's addresses on the shop network, for the "open this on the screen" hint. */
export function lanAddresses(): string[] {
  return Object.values(networkInterfaces())
    .flat()
    .filter((a): a is NonNullable<typeof a> => !!a && a.family === 'IPv4' && !a.internal)
    .map((a) => a.address);
}

/**
 * The branch hub (Phase 2): a small web server on one till that kitchen
 * screens on the shop Wi-Fi use instead of a second monitor cable. Paired
 * screens see the kitchen tickets and bump them; nothing else is served.
 *
 * Plain HTTP inside the shop network: each screen has its own 256-bit token,
 * pairing codes expire in ten minutes, and it is off until a manager turns
 * it on.
 */
export class HubServer {
  private server: Server | null = null;
  private pairTries = new Map<string, { count: number; since: number }>();

  constructor(
    private readonly devices: HubDevices,
    private readonly kitchen: HubKitchen,
    private readonly now: () => number = Date.now,
    /** Tickets other tills in the branch forward here. */
    readonly remote: RemoteTickets = new RemoteTickets(now),
  ) {}

  /** This till's open tickets and those forwarded by other tills, oldest first. */
  private allTickets(station?: string): KitchenTicketView[] {
    return [...this.kitchen.list(station), ...this.remote.list(station)].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  get running(): boolean {
    return !!this.server?.listening;
  }

  get port(): number | null {
    const a = this.server?.address();
    return a && typeof a === 'object' ? (a as AddressInfo).port : null;
  }

  async start(port: number, host = '0.0.0.0'): Promise<number> {
    if (this.server) await this.stop();
    const server = createServer((req, res) => void this.handle(req, res));
    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, () => resolve());
    });
    this.server = server;
    return this.port!;
  }

  async stop(): Promise<void> {
    const s = this.server;
    this.server = null;
    if (s) await new Promise<void>((resolve) => s.close(() => resolve()));
  }

  private send(res: ServerResponse, status: number, body: unknown, type = 'application/json; charset=utf-8', extra: Record<string, string> = {}) {
    res.writeHead(status, { 'content-type': type, ...SECURITY_HEADERS, ...extra });
    res.end(typeof body === 'string' ? body : JSON.stringify(body));
  }

  private async body(req: IncomingMessage, max = MAX_BODY): Promise<Record<string, unknown>> {
    let size = 0;
    const chunks: Buffer[] = [];
    for await (const chunk of req) {
      size += (chunk as Buffer).length;
      if (size > max) throw new HubError(413, 'Too much data');
      chunks.push(chunk as Buffer);
    }
    try {
      const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
      return parsed as Record<string, unknown>;
    } catch {
      throw new HubError(400, 'Send JSON');
    }
  }

  /** At most 10 pairing attempts a minute from one address. */
  private checkPairRate(ip: string) {
    const now = this.now();
    const e = this.pairTries.get(ip);
    if (!e || now - e.since > 60_000) {
      this.pairTries.set(ip, { count: 1, since: now });
      return;
    }
    e.count += 1;
    if (e.count > 10) throw new HubError(429, 'Too many tries. Wait a minute.');
  }

  private async handle(req: IncomingMessage, res: ServerResponse) {
    try {
      const url = new URL(req.url ?? '/', 'http://hub');
      const method = req.method ?? 'GET';
      if (method === 'GET' && (url.pathname === '/' || url.pathname === '/kds')) {
        return this.send(res, 200, KDS_HTML, 'text/html; charset=utf-8', { 'content-security-policy': "default-src 'self'; frame-ancestors 'none'" });
      }
      if (method === 'GET' && url.pathname === '/kds.js') return this.send(res, 200, KDS_JS, 'text/javascript; charset=utf-8');
      if (method === 'GET' && url.pathname === '/kds.css') return this.send(res, 200, KDS_CSS, 'text/css; charset=utf-8');
      if (method === 'POST' && url.pathname === '/hub/pair') {
        this.checkPairRate(req.socket.remoteAddress ?? '?');
        const b = await this.body(req);
        if (typeof b.code !== 'string' || !/^\d{6}$/.test(b.code)) throw new HubError(400, 'The code is six digits');
        return this.send(res, 201, this.devices.pair(b.code, typeof b.name === 'string' ? b.name : '', b.kind === 'TILL' ? 'TILL' : 'KDS'));
      }

      const auth = req.headers.authorization ?? '';
      const device = this.devices.verify(auth.startsWith('Bearer ') ? auth.slice(7) : null);
      if (!device) throw new HubError(401, 'This screen is not connected to the till');

      if (method === 'PUT' && url.pathname === '/hub/remote/tickets') {
        if (device.kind !== 'TILL') throw new HubError(403, 'Only a connected till can send tickets');
        const b = await this.body(req, MAX_TICKETS_BODY);
        return this.send(res, 200, { statuses: this.remote.replace(device.id, b.tickets) });
      }

      if (method === 'GET' && url.pathname === '/hub/kitchen/stations') {
        const named = this.kitchen.stations();
        const seen = new Set(named.map((s) => s.code));
        const fromTickets = [...new Set(this.allTickets().map((t) => t.station))].filter((c) => !seen.has(c)).map((code) => ({ code, name: code, targetMinutes: 20 }));
        return this.send(res, 200, [...named, ...fromTickets]);
      }
      if (method === 'GET' && url.pathname === '/hub/kitchen/tickets') {
        const station = url.searchParams.get('station');
        return this.send(res, 200, this.allTickets(station ? station.slice(0, 40) : undefined));
      }
      const m = /^\/hub\/kitchen\/tickets\/([A-Za-z0-9_-]{1,64})\/status$/.exec(url.pathname);
      if (method === 'POST' && m) {
        const b = await this.body(req);
        if (typeof b.status !== 'string' || !STATUSES.has(b.status)) throw new HubError(400, 'Status: NEW, PREPARING, READY or DONE');
        try {
          const ticketId = m[1]!;
          if (this.remote.owner(ticketId)) return this.send(res, 200, this.remote.setStatus(ticketId, b.status as KitchenTicketStatus));
          return this.send(res, 200, this.kitchen.setStatus(ticketId, b.status as KitchenTicketStatus));
        } catch (error) {
          throw new HubError(409, error instanceof Error ? error.message : 'Could not change the ticket');
        }
      }
      throw new HubError(404, 'Not found');
    } catch (error) {
      if (error instanceof HubError) return this.send(res, error.status, { message: error.message });
      return this.send(res, 500, { message: 'Something went wrong on the till' });
    }
  }
}
