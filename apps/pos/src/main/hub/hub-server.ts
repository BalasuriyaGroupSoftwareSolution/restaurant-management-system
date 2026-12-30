import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { networkInterfaces } from 'node:os';
import type { AddressInfo } from 'node:net';
import { HubError } from './hub-devices.js';
import { HubDesk } from './hub-desk.js';

/** This till's addresses on the shop network, for the "open this on the screen" hint. */
export function lanAddresses(): string[] {
  return Object.values(networkInterfaces())
    .flat()
    .filter((a): a is NonNullable<typeof a> => !!a && a.family === 'IPv4' && !a.internal)
    .map((a) => a.address);
}

async function readText(req: IncomingMessage, max: number): Promise<string> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > max) throw new HubError(413, 'Too much data');
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/**
 * The branch hub (Phase 2): a small web server on one till that kitchen
 * screens and customer displays on the shop Wi-Fi use instead of a second
 * monitor cable. What it answers is in hub-desk.ts.
 *
 * Plain HTTP inside the shop network: each screen has its own 256-bit token,
 * pairing codes expire in ten minutes, and it is off until a manager turns
 * it on.
 */
export class HubServer extends HubDesk {
  private server: Server | null = null;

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

  private async handle(req: IncomingMessage, res: ServerResponse) {
    const a = await this.answer({
      method: req.method ?? 'GET',
      url: req.url ?? '/',
      ip: req.socket.remoteAddress ?? '?',
      authorization: req.headers.authorization ?? '',
      text: (max) => readText(req, max),
    });
    res.writeHead(a.status, a.headers);
    res.end(a.body);
  }
}
