import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import bcrypt from 'bcryptjs';
import type { TerminalPairingResult, TerminalStaffSnapshot } from '@dineflow/shared-types';
import { KeyStore, type Protector } from './secrets.js';

/** Stands in for Windows DPAPI: a per-"PC" XOR key. Another FakeProtector cannot read this one's data. */
export class FakeProtector implements Protector {
  constructor(private readonly machineKey = Math.floor(Math.random() * 200) + 20) {}
  isAvailable() {
    return true;
  }
  encrypt(plain: string): Buffer {
    return Buffer.concat([Buffer.from([this.machineKey]), Buffer.from(plain, 'utf8').map((b) => b ^ this.machineKey)]);
  }
  decrypt(cipher: Buffer): string {
    if (cipher[0] !== this.machineKey) throw new Error('Cannot decrypt: protected on another PC or user');
    return Buffer.from(cipher.subarray(1).map((b) => b ^ this.machineKey)).toString('utf8');
  }
}

export function tempDir(): string {
  return mkdtempSync(join(tmpdir(), 'dineflow-pos-'));
}

export function keyStore(dir: string, protector: Protector = new FakeProtector()): KeyStore {
  return new KeyStore(join(dir, 'keys'), protector);
}

export const PAIRED: TerminalPairingResult = {
  terminalId: 'term00000001',
  tenantId: 'tenant000001',
  branchId: 'branch000001',
  terminalCode: 'T1',
  deviceSecret: 'secret-abc',
};

export function staffSnapshot(pin = '2580'): TerminalStaffSnapshot {
  return {
    branchId: PAIRED.branchId,
    staff: [
      { id: 'staff0000001', displayName: 'Nimal', role: 'CASHIER', pinHash: bcrypt.hashSync(pin, 4), pinUpdatedAt: null },
      { id: 'staff0000002', displayName: 'Kumari', role: 'MANAGER', pinHash: bcrypt.hashSync('1357', 4), pinUpdatedAt: null },
      { id: 'staff0000003', displayName: 'New Waiter', role: 'WAITER', pinHash: null, pinUpdatedAt: null },
    ],
    roles: [
      { role: 'CASHIER', permissions: ['order.take', 'payment.take', 'shift.open_close'], maxDiscountPercent: 10, version: 0 },
      { role: 'MANAGER', permissions: ['order.take', 'settings.manage', 'refund.issue'], maxDiscountPercent: 100, version: 0 },
      { role: 'WAITER', permissions: ['order.take'], maxDiscountPercent: 0, version: 0 },
    ],
    generatedAt: new Date().toISOString(),
  };
}

type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>;

/** A fake DineFlow Cloud. Set `mode` to simulate the internet going away or the till being disabled. */
export class FakeCloud {
  mode: 'ok' | 'offline' | 'revoked' = 'ok';
  calls: string[] = [];
  snapshot = staffSnapshot();

  fetch: typeof fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    this.calls.push(url);
    const handler: Handler = (u) => {
      if (this.mode === 'offline') throw new TypeError('fetch failed');
      if (u.endsWith('/terminals/pair')) {
        const body = JSON.parse(String(init?.body)) as { pairingCode: string };
        return body.pairingCode === 'ABCD2345' ? json(200, PAIRED) : json(401, { message: 'Pairing code is wrong or has expired' });
      }
      const auth = new Headers(init?.headers).get('authorization');
      if (this.mode === 'revoked' || auth !== `Device ${PAIRED.terminalId}.${PAIRED.deviceSecret}`) {
        return json(401, { message: 'Invalid device credentials' });
      }
      if (u.endsWith('/terminals/me/staff')) return json(200, this.snapshot);
      if (u.endsWith('/terminals/me')) return json(200, { id: PAIRED.terminalId, status: 'ACTIVE' });
      return json(404, { message: 'Not found' });
    };
    return handler(url, init);
  }) as typeof fetch;
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}
