import type { KitchenTicketStatus } from '@dineflow/shared-types';
import type { KitchenTicketView } from '../../shared/kitchen.js';
import { HubError } from './hub-devices.js';

const STEPS: KitchenTicketStatus[] = ['NEW', 'PREPARING', 'READY', 'DONE'];
/** A forwarding till that has not checked in for this long is treated as gone; its tickets stop showing. */
export const REMOTE_STALE_MS = 2 * 60_000;
const MAX_TICKETS = 300;
const MAX_LINES = 100;

const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '');
const strOrNull = (v: unknown, max: number): string | null => (typeof v === 'string' ? v.slice(0, max) : null);
const iso = (v: unknown): string | null => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);

/**
 * Checks and trims a ticket sent by another till, so a broken or hostile
 * sender cannot put odd shapes or huge strings in front of kitchen screens.
 */
export function cleanRemoteTicket(raw: unknown): KitchenTicketView | null {
  if (!raw || typeof raw !== 'object') return null;
  const t = raw as Record<string, unknown>;
  const id = str(t.id, 64);
  const status = str(t.status, 12) as KitchenTicketStatus;
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id) || !STEPS.includes(status) || !Array.isArray(t.lines)) return null;
  const createdAt = iso(t.createdAt);
  if (!createdAt) return null;
  return {
    id,
    orderId: str(t.orderId, 64),
    station: str(t.station, 40) || 'MAIN',
    number: typeof t.number === 'number' && Number.isInteger(t.number) ? t.number : 0,
    kind: t.kind === 'CANCEL' ? 'CANCEL' : 'NEW',
    status,
    lineIds: [],
    createdAt,
    startedAt: iso(t.startedAt),
    readyAt: iso(t.readyAt),
    doneAt: iso(t.doneAt),
    receiptNo: str(t.receiptNo, 32),
    channel: (str(t.channel, 16) || 'DINE_IN') as KitchenTicketView['channel'],
    tableLabel: strOrNull(t.tableLabel, 40),
    customerName: strOrNull(t.customerName, 120),
    printed: t.printed === true,
    lines: (t.lines as unknown[]).slice(0, MAX_LINES).flatMap((l) => {
      if (!l || typeof l !== 'object') return [];
      const x = l as Record<string, unknown>;
      return [
        {
          id: str(x.id, 64),
          quantity: typeof x.quantity === 'number' && Number.isFinite(x.quantity) ? x.quantity : 0,
          name: str(x.name, 120),
          variantName: strOrNull(x.variantName, 60),
          modifiers: Array.isArray(x.modifiers) ? x.modifiers.slice(0, 20).map((m) => str(m, 80)) : [],
          note: strOrNull(x.note, 300),
          voided: x.voided === true,
        },
      ];
    }),
  };
}

/**
 * On the hub till: kitchen tickets other tills in the branch forward here,
 * so every kitchen screen sees every till's orders. Each forwarding till
 * sends its whole open set every few seconds; bumps made on a screen are
 * kept here until that till has taken them on.
 */
export class RemoteTickets {
  private sets = new Map<string, { tickets: KitchenTicketView[]; receivedAt: number }>();
  /** Status changes made on screens, waiting for the till that owns the ticket. */
  private pending = new Map<string, { deviceId: string; status: KitchenTicketStatus }>();

  constructor(private readonly now: () => number = Date.now) {}

  /** Takes a till's open tickets; returns the screen bumps it should apply. */
  replace(deviceId: string, raw: unknown): { ticketId: string; status: KitchenTicketStatus }[] {
    if (!Array.isArray(raw)) throw new HubError(400, 'Send tickets as a list');
    if (raw.length > MAX_TICKETS) throw new HubError(413, 'Too many tickets');
    const tickets = raw.map(cleanRemoteTicket).filter((t): t is KitchenTicketView => !!t);
    // The till has caught up with a bump once its own copy shows that status.
    for (const t of tickets) {
      const p = this.pending.get(t.id);
      if (p && p.deviceId === deviceId && p.status === t.status) this.pending.delete(t.id);
    }
    const ids = new Set(tickets.map((t) => t.id));
    for (const [id, p] of this.pending) if (p.deviceId === deviceId && !ids.has(id) && p.status === 'DONE') this.pending.delete(id);
    this.sets.set(deviceId, { tickets, receivedAt: this.now() });
    return [...this.pending.entries()].filter(([, p]) => p.deviceId === deviceId).map(([ticketId, p]) => ({ ticketId, status: p.status }));
  }

  /** Open tickets from tills that checked in recently, with screen bumps already applied. */
  list(station?: string): KitchenTicketView[] {
    const cutoff = this.now() - REMOTE_STALE_MS;
    const out: KitchenTicketView[] = [];
    for (const [, set] of this.sets) {
      if (set.receivedAt < cutoff) continue;
      for (const t of set.tickets) {
        const status = this.pending.get(t.id)?.status ?? t.status;
        if (status === 'DONE' || (station && t.station !== station)) continue;
        out.push({ ...t, status });
      }
    }
    return out;
  }

  owner(ticketId: string): string | null {
    for (const [deviceId, set] of this.sets) if (set.tickets.some((t) => t.id === ticketId)) return deviceId;
    return null;
  }

  /** A screen bumped a forwarded ticket: one step at a time, like the till's own. */
  setStatus(ticketId: string, status: KitchenTicketStatus): KitchenTicketView {
    const deviceId = this.owner(ticketId);
    if (!deviceId) throw new Error('Ticket not found');
    const t = this.sets.get(deviceId)!.tickets.find((x) => x.id === ticketId)!;
    const current = this.pending.get(ticketId)?.status ?? t.status;
    const from = STEPS.indexOf(current);
    const to = STEPS.indexOf(status);
    if (to < 0 || Math.abs(to - from) !== 1) throw new Error(`A ticket cannot go from ${current} to ${status}`);
    this.pending.set(ticketId, { deviceId, status });
    return { ...t, status };
  }

  /** Forget a till that was disconnected. */
  drop(deviceId: string): void {
    this.sets.delete(deviceId);
    for (const [id, p] of this.pending) if (p.deviceId === deviceId) this.pending.delete(id);
  }

  /** How many tills forwarded recently, for the settings screen. */
  liveSenders(): string[] {
    const cutoff = this.now() - REMOTE_STALE_MS;
    return [...this.sets.entries()].filter(([, s]) => s.receivedAt >= cutoff).map(([id]) => id);
  }
}

export interface ForwardTarget {
  url: string;
  token: string;
}

export type TicketBump = { ticketId: string; status: KitchenTicketStatus };
/** Sends a till's open tickets somewhere and returns the bumps made there. */
export type TicketSend = (tickets: KitchenTicketView[]) => Promise<TicketBump[]>;

/** Sends tickets to a hub till on the shop network. */
export function lanSender(target: ForwardTarget, fetcher: typeof fetch = fetch): TicketSend {
  return async (tickets) => {
    const res = await fetcher(`${target.url}/hub/remote/tickets`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${target.token}` },
      body: JSON.stringify({ tickets }),
      signal: AbortSignal.timeout(5000),
    });
    const body = (await res.json().catch(() => ({}))) as { statuses?: TicketBump[]; message?: string };
    if (!res.ok) throw new Error(body.message ?? `The hub till answered ${res.status}`);
    return body.statuses ?? [];
  };
}

/**
 * Sends this till's open kitchen tickets every few seconds (to the hub till,
 * or through the cloud) and applies the bumps kitchen screens made there.
 */
export class HubForwarder {
  private timer: ReturnType<typeof setInterval> | null = null;
  private inFlight: Promise<boolean> | null = null;
  lastOkAt: string | null = null;
  lastError: string | null = null;

  constructor(
    private readonly sender: () => TicketSend | null,
    private readonly tickets: () => KitchenTicketView[],
    private readonly apply: (ticketId: string, status: KitchenTicketStatus) => void,
    private readonly now: () => number = Date.now,
  ) {}

  start(everyMs = 3000): void {
    this.stop();
    this.timer = setInterval(() => void this.tick(), everyMs);
    void this.tick();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  get running(): boolean {
    return !!this.timer;
  }

  /** One round trip (or the one already under way). Errors are kept for the settings screen, never thrown. */
  tick(): Promise<boolean> {
    if (!this.inFlight) this.inFlight = this.roundTrip().finally(() => (this.inFlight = null));
    return this.inFlight;
  }

  private async roundTrip(): Promise<boolean> {
    const send = this.sender();
    if (!send) return false;
    try {
      for (const s of await send(this.tickets())) {
        try {
          this.apply(s.ticketId, s.status);
        } catch {
          // Already moved on this till, or a step that no longer fits: the till's own copy wins.
        }
      }
      this.lastOkAt = new Date(this.now()).toISOString();
      this.lastError = null;
      return true;
    } catch (error) {
      this.lastError = error instanceof Error ? error.message : String(error);
      return false;
    }
  }
}
