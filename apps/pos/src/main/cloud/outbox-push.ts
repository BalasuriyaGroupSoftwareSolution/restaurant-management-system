import { OutboxStatus, SYNC_PUSH_MAX_EVENTS, SyncPushStatus, type SyncPushEvent } from '@dineflow/shared-types';
import type { PosDatabase } from '../db/database.js';
import type { CloudClient, DeviceCredentials } from './cloud-client.js';

/** Stay well under the cloud's 2 MB request limit. */
const MAX_BATCH_BYTES = 1_000_000;
const FIRST_RETRY_MS = 5_000;
const MAX_RETRY_MS = 5 * 60_000;

export interface OutboxCounts {
  pending: number;
  rejected: number;
  oldestPendingAt: string | null;
}

interface OutboxRow {
  seq: number;
  idempotency_key: string;
  type: string;
  aggregate_id: string;
  payload: string;
  created_at: string;
}

/**
 * Sends the outbox to the cloud, oldest first, in batches.
 *
 * - An entry is marked SYNCED only after the cloud answers for it (APPLIED,
 *   DUPLICATE or STALE). If the answer is lost, the entry is sent again and the
 *   cloud recognises it by its idempotency key, so nothing is applied twice.
 * - A REJECTED entry is kept, with the cloud's reason, for a manager to see. It is never deleted.
 * - When the cloud cannot be reached, it waits 5 s, then 10 s, 20 s... up to 5 minutes between tries.
 */
export class OutboxPusher {
  private failures = 0;
  private nextTryAt = 0;
  private running: Promise<number> | null = null;

  constructor(
    private readonly db: PosDatabase,
    private readonly cloud: CloudClient,
    private readonly now: () => number,
  ) {}

  counts(): OutboxCounts {
    const row = this.db
      .prepare(
        `SELECT sum(status = 'PENDING') AS pending, sum(status = 'REJECTED') AS rejected,
                min(CASE WHEN status = 'PENDING' THEN created_at END) AS oldest FROM outbox`,
      )
      .get() as { pending: number | null; rejected: number | null; oldest: string | null };
    return { pending: row.pending ?? 0, rejected: row.rejected ?? 0, oldestPendingAt: row.oldest };
  }

  /** Pushes until nothing is pending. Returns how many entries the cloud accepted. Only one push runs at a time. */
  push(creds: DeviceCredentials, { force = false } = {}): Promise<number> {
    if (!force && this.now() < this.nextTryAt) return Promise.resolve(0);
    this.running ??= this.pushAll(creds).finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async pushAll(creds: DeviceCredentials): Promise<number> {
    let accepted = 0;
    for (;;) {
      const batch = this.nextBatch();
      if (batch.length === 0) break;
      const events: SyncPushEvent[] = batch.map((r) => ({
        idempotencyKey: r.idempotency_key,
        type: r.type,
        aggregateId: r.aggregate_id,
        payload: JSON.parse(r.payload) as unknown,
        createdAt: r.created_at,
      }));
      let response;
      try {
        response = await this.cloud.push(creds, events);
      } catch (error) {
        this.recordFailure(batch, error);
        throw error;
      }
      const at = new Date(this.now()).toISOString();
      const byKey = new Map(response.results.map((r) => [r.idempotencyKey, r]));
      const synced = this.db.prepare(`UPDATE outbox SET status = '${OutboxStatus.Synced}', synced_at = ?, attempts = attempts + 1, last_error = NULL WHERE seq = ?`);
      const rejected = this.db.prepare(`UPDATE outbox SET status = '${OutboxStatus.Rejected}', synced_at = ?, attempts = attempts + 1, last_error = ? WHERE seq = ?`);
      let answered = 0;
      this.db.transaction(() => {
        for (const row of batch) {
          const result = byKey.get(row.idempotency_key);
          if (!result) continue; // not answered: stays PENDING and goes again
          answered++;
          if (result.status === SyncPushStatus.Rejected) rejected.run(at, result.error ?? 'Rejected', row.seq);
          else {
            synced.run(at, row.seq);
            accepted++;
          }
        }
      })();
      this.failures = 0;
      this.nextTryAt = 0;
      if (answered < batch.length) break; // the cloud skipped some; try again later rather than loop
    }
    return accepted;
  }

  private nextBatch(): OutboxRow[] {
    const rows = this.db
      .prepare(`SELECT seq, idempotency_key, type, aggregate_id, payload, created_at FROM outbox WHERE status = 'PENDING' ORDER BY seq LIMIT ?`)
      .all(SYNC_PUSH_MAX_EVENTS) as OutboxRow[];
    const batch: OutboxRow[] = [];
    let bytes = 0;
    for (const row of rows) {
      bytes += row.payload.length + 200;
      if (batch.length > 0 && bytes > MAX_BATCH_BYTES) break;
      batch.push(row);
    }
    return batch;
  }

  private recordFailure(batch: OutboxRow[], error: unknown): void {
    // Unreachable, or refused as a whole (e.g. a newer cloud): wait longer each time.
    this.failures++;
    this.nextTryAt = this.now() + Math.min(MAX_RETRY_MS, FIRST_RETRY_MS * 2 ** (this.failures - 1));
    const message = error instanceof Error ? error.message : String(error);
    const update = this.db.prepare('UPDATE outbox SET attempts = attempts + 1, last_error = ? WHERE seq = ?');
    this.db.transaction(() => {
      for (const row of batch) update.run(message.slice(0, 500), row.seq);
    })();
  }
}
