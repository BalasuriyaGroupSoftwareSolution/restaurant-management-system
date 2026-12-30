import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

/** A screen paired with this till's hub (Phase 2, branch hub). Only a hash of its token is kept. */
export interface HubDevice {
  id: string;
  name: string;
  /** KDS = a kitchen screen; TILL = another till sending its tickets here; DISPLAY = the screen facing the customer. */
  kind: 'KDS' | 'TILL' | 'DISPLAY';
  tokenHash: string;
  createdAt: string;
  lastSeenAt: string | null;
}

export type HubDeviceView = Omit<HubDevice, 'tokenHash'>;

interface Store {
  load(): HubDevice[];
  save(devices: HubDevice[]): void;
}

const PAIRING_MINUTES = 10;
const PAIRING_TRIES = 5;
const hash = (token: string) => createHash('sha256').update(token).digest('hex');
/** A device without its token hash, for showing on screens. */
const view = (d: HubDevice): HubDeviceView => ({ id: d.id, name: d.name, kind: d.kind, createdAt: d.createdAt, lastSeenAt: d.lastSeenAt });

/**
 * Devices allowed to use the hub. A manager shows a six-digit code on the
 * till; the screen types it in within ten minutes and gets its own long
 * random token. Five wrong codes and the code is gone.
 */
export class HubDevices {
  private pairing: { code: string; expiresAt: number; triesLeft: number } | null = null;

  constructor(
    private readonly store: Store,
    private readonly now: () => number = Date.now,
  ) {}

  list(): HubDeviceView[] {
    return this.store.load().map(view);
  }

  /** A fresh pairing code; any earlier one stops working. */
  startPairing(): { code: string; expiresAt: string } {
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const expiresAt = this.now() + PAIRING_MINUTES * 60_000;
    this.pairing = { code, expiresAt, triesLeft: PAIRING_TRIES };
    return { code, expiresAt: new Date(expiresAt).toISOString() };
  }

  pairingOpen(): boolean {
    return !!this.pairing && this.pairing.expiresAt > this.now() && this.pairing.triesLeft > 0;
  }

  /** Swaps a valid pairing code for a device token (shown once). */
  pair(code: string, name: string, kind: HubDevice['kind'] = 'KDS'): { token: string; device: HubDeviceView } {
    const p = this.pairing;
    if (!p || p.expiresAt <= this.now() || p.triesLeft <= 0) {
      this.pairing = null;
      throw new HubError(403, 'No pairing code is open on the till. Ask a manager to show one.');
    }
    const ok = code.length === p.code.length && timingSafeEqual(Buffer.from(code), Buffer.from(p.code));
    if (!ok) {
      p.triesLeft -= 1;
      if (p.triesLeft <= 0) this.pairing = null;
      throw new HubError(403, 'That code is not right');
    }
    this.pairing = null;
    const cleanName = name.trim().slice(0, 40) || { KDS: 'Kitchen screen', TILL: 'Till', DISPLAY: 'Customer display' }[kind];
    const token = randomBytes(32).toString('hex'); // Tablets' Buffer has no base64url.
    const device: HubDevice = { id: randomBytes(6).toString('hex'), name: cleanName, kind, tokenHash: hash(token), createdAt: new Date(this.now()).toISOString(), lastSeenAt: null };
    this.store.save([...this.store.load(), device]);
    return { token, device: view(device) };
  }

  /** The device with this token, or null. Notes when it was last seen (at most once a minute). */
  verify(token: string | null | undefined): HubDeviceView | null {
    if (!token) return null;
    const h = Buffer.from(hash(token));
    const devices = this.store.load();
    const found = devices.find((d) => d.tokenHash.length === h.length && timingSafeEqual(Buffer.from(d.tokenHash), h));
    if (!found) return null;
    const now = this.now();
    if (!found.lastSeenAt || now - Date.parse(found.lastSeenAt) > 60_000) {
      found.lastSeenAt = new Date(now).toISOString();
      this.store.save(devices);
    }
    return view(found);
  }

  revoke(id: string): boolean {
    const devices = this.store.load();
    const left = devices.filter((d) => d.id !== id);
    this.store.save(left);
    return left.length !== devices.length;
  }
}

export class HubError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
