import type { KitchenTicketStatus } from '@dineflow/shared-types';
import type { CustomerView } from '../../shared/customer-display.js';
import type { KitchenTicketView } from '../../shared/kitchen.js';
import { HubDevices, HubError } from './hub-devices.js';
import { CUSTOMER_CSS, CUSTOMER_HTML, CUSTOMER_JS } from './customer-page.js';
import { KDS_CSS, KDS_HTML, KDS_JS } from './kds-page.js';
import { RemoteTickets } from './hub-relay.js';

export interface HubKitchen {
  list(station?: string): KitchenTicketView[];
  setStatus(ticketId: string, status: KitchenTicketStatus): KitchenTicketView;
  stations(): { code: string; name: string; targetMinutes: number }[];
}

/** A request from the shop network, however it reached the till. */
export interface HubRequest {
  method: string;
  /** Path and query, e.g. /hub/kitchen/tickets?station=BAR. */
  url: string;
  ip: string;
  authorization: string;
  /** Reads the body as text; must fail with a 413 HubError when it is longer than max bytes. */
  text(max: number): Promise<string>;
}
export interface HubAnswer {
  status: number;
  headers: Record<string, string>;
  body: string;
}

const MAX_BODY = 4096;
/** A till forwarding its whole open set of tickets. */
export const MAX_TICKETS_BODY = 1024 * 1024;
const STATUSES = new Set(['NEW', 'PREPARING', 'READY', 'DONE']);
const JSON_TYPE = 'application/json; charset=utf-8';
const PAGE = { 'content-security-policy': "default-src 'self'; frame-ancestors 'none'" };
const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
  'cache-control': 'no-store',
};
/** The pages anyone on the shop network may open; they show nothing until paired. */
const FILES: Record<string, { body: string; type: string; headers?: Record<string, string> }> = {
  '/kds': { body: KDS_HTML, type: 'text/html; charset=utf-8', headers: PAGE },
  '/kds.js': { body: KDS_JS, type: 'text/javascript; charset=utf-8' },
  '/kds.css': { body: KDS_CSS, type: 'text/css; charset=utf-8' },
  '/customer': { body: CUSTOMER_HTML, type: 'text/html; charset=utf-8', headers: PAGE },
  '/customer.js': { body: CUSTOMER_JS, type: 'text/javascript; charset=utf-8' },
  '/customer.css': { body: CUSTOMER_CSS, type: 'text/css; charset=utf-8' },
};
const KINDS = { TILL: 'TILL', DISPLAY: 'DISPLAY' } as const;

/**
 * What the hub answers, apart from the network itself: Windows has its own
 * web server (hub-server.ts), the Android till gets requests from the app.
 */
export class HubDesk {
  private pairTries = new Map<string, { count: number; since: number }>();

  constructor(
    private readonly devices: HubDevices,
    private readonly kitchen: HubKitchen,
    private readonly now: () => number = Date.now,
    /** Tickets other tills in the branch forward here. */
    readonly remote: RemoteTickets = new RemoteTickets(now),
    /** What the customer may see of the bill now. */
    private readonly customer: () => CustomerView = () => ({ kind: 'IDLE', businessName: null, branchName: null }),
  ) {}

  /** This till's open tickets and those forwarded by other tills, oldest first. */
  private allTickets(station?: string): KitchenTicketView[] {
    return [...this.kitchen.list(station), ...this.remote.list(station)].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  private reply(status: number, body: unknown, type = JSON_TYPE, extra: Record<string, string> = {}): HubAnswer {
    return { status, headers: { 'content-type': type, ...SECURITY_HEADERS, ...extra }, body: typeof body === 'string' ? body : JSON.stringify(body) };
  }

  private async body(req: HubRequest, max = MAX_BODY): Promise<Record<string, unknown>> {
    const text = await req.text(max);
    try {
      const parsed: unknown = JSON.parse(text || '{}');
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

  /** Never throws: every problem becomes an answer the screen can show. */
  async answer(req: HubRequest): Promise<HubAnswer> {
    try {
      return await this.route(req);
    } catch (error) {
      if (error instanceof HubError) return this.reply(error.status, { message: error.message });
      return this.reply(500, { message: 'Something went wrong on the till' });
    }
  }

  private async route(req: HubRequest): Promise<HubAnswer> {
    const url = new URL(req.url || '/', 'http://hub');
    const { method } = req;
    const file = method === 'GET' ? FILES[url.pathname === '/' ? '/kds' : url.pathname] : undefined;
    if (file) return this.reply(200, file.body, file.type, file.headers);
    if (method === 'POST' && url.pathname === '/hub/pair') {
      this.checkPairRate(req.ip || '?');
      const b = await this.body(req);
      if (typeof b.code !== 'string' || !/^\d{6}$/.test(b.code)) throw new HubError(400, 'The code is six digits');
      return this.reply(201, this.devices.pair(b.code, typeof b.name === 'string' ? b.name : '', KINDS[b.kind as keyof typeof KINDS] ?? 'KDS'));
    }

    const auth = req.authorization;
    const device = this.devices.verify(auth.startsWith('Bearer ') ? auth.slice(7) : null);
    if (!device) throw new HubError(401, 'This screen is not connected to the till');

    if (method === 'GET' && url.pathname === '/hub/customer/view') return this.reply(200, this.customer());
    // The customer's screen stands in the shop, so its key opens nothing else.
    if (device.kind === 'DISPLAY') throw new HubError(403, 'A customer display cannot do this');

    if (method === 'PUT' && url.pathname === '/hub/remote/tickets') {
      if (device.kind !== 'TILL') throw new HubError(403, 'Only a connected till can send tickets');
      const b = await this.body(req, MAX_TICKETS_BODY);
      return this.reply(200, { statuses: this.remote.replace(device.id, b.tickets) });
    }

    if (method === 'GET' && url.pathname === '/hub/kitchen/stations') {
      const named = this.kitchen.stations();
      const seen = new Set(named.map((s) => s.code));
      const fromTickets = [...new Set(this.allTickets().map((t) => t.station))].filter((c) => !seen.has(c)).map((code) => ({ code, name: code, targetMinutes: 20 }));
      return this.reply(200, [...named, ...fromTickets]);
    }
    if (method === 'GET' && url.pathname === '/hub/kitchen/tickets') {
      const station = url.searchParams.get('station');
      return this.reply(200, this.allTickets(station ? station.slice(0, 40) : undefined));
    }
    const m = /^\/hub\/kitchen\/tickets\/([A-Za-z0-9_-]{1,64})\/status$/.exec(url.pathname);
    if (method === 'POST' && m) {
      const b = await this.body(req);
      if (typeof b.status !== 'string' || !STATUSES.has(b.status)) throw new HubError(400, 'Status: NEW, PREPARING, READY or DONE');
      try {
        const ticketId = m[1]!;
        if (this.remote.owner(ticketId)) return this.reply(200, this.remote.setStatus(ticketId, b.status as KitchenTicketStatus));
        return this.reply(200, this.kitchen.setStatus(ticketId, b.status as KitchenTicketStatus));
      } catch (error) {
        throw new HubError(409, error instanceof Error ? error.message : 'Could not change the ticket');
      }
    }
    throw new HubError(404, 'Not found');
  }
}
