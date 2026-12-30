import type { PosShift, SyncPushEvent } from '@dineflow/shared-types';
import { audit, getMeta, setMeta, type PosDatabase } from '../../../pos/src/main/db/database';
import type { KeyStore } from '../../../pos/src/main/secrets';

/**
 * A tablet that used the first website cashier (December 2026) stays paired:
 * its till identity, receipt numbers and any sales it had not sent yet move
 * into the new till. A shift left open there is not moved (its cash was never
 * counted), so the cashier opens a new one. The old data is left where it is.
 */
const OLD = 'dineflow-browser-cashier';

function read<T>(db: IDBDatabase, store: string, key?: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const s = db.transaction(store).objectStore(store);
    const r = key === undefined ? s.getAll() : s.get(key);
    r.onsuccess = () => resolve(r.result as T);
    r.onerror = () => reject(r.error ?? new Error('Could not read the old cashier'));
  });
}

async function openOld(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    const request = indexedDB.open(OLD);
    // There was none: do not leave an empty one behind.
    request.onupgradeneeded = () => request.transaction?.abort();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
  });
}

export async function bringOverOldCashier(db: PosDatabase, keys: KeyStore): Promise<void> {
  if (getMeta(db, 'terminal') || getMeta(db, 'old_cashier_done')) return;
  const old = await openOld();
  if (!old) return;
  try {
    const value = async <T>(key: string) => (await read<{ value: T } | undefined>(old, 'state', key))?.value ?? null;
    const terminal = await value<{ terminalId: string; tenantId: string; branchId: string; terminalCode: string; deviceSecret: string; apiUrl: string }>('terminal');
    if (!terminal?.terminalId || !terminal.deviceSecret) return;
    const shift = await value<PosShift>('shift');
    const sequence = await value<number>('receipt-sequence');
    const events = (await read<(SyncPushEvent & { status: string })[]>(old, 'outbox'))
      .filter((e) => e.status === 'PENDING')
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || version(a) - version(b));
    const { deviceSecret, ...who } = terminal;
    keys.set('device-secret', deviceSecret);
    db.transaction(() => {
      setMeta(db, 'terminal', JSON.stringify(who));
      if (sequence) setMeta(db, 'receipt_seq', String(sequence));
      const add = db.prepare(`INSERT INTO outbox (idempotency_key, type, aggregate_id, payload, created_at) VALUES (?, ?, ?, ?, ?)`);
      for (const e of events) add.run(e.idempotencyKey, e.type, e.aggregateId, JSON.stringify(e.payload), e.createdAt);
      setMeta(db, 'old_cashier_done', new Date().toISOString());
      audit(db, 'terminal.moved_from_old_cashier', null, { terminalId: who.terminalId, unsent: events.length, openShift: shift?.status === 'OPEN' ? shift.id : null });
    })();
  } finally {
    old.close();
  }
}

const version = (e: SyncPushEvent) => Number((e.payload as { version?: number } | null)?.version ?? 0);
