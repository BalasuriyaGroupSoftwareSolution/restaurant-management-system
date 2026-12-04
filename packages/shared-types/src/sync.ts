import type { IsoDateTime } from './common.js';

/** What the POS shows in its connection indicator. */
export const ConnectionState = {
  Online: 'ONLINE',
  Offline: 'OFFLINE',
  Syncing: 'SYNCING',
  SyncError: 'SYNC_ERROR',
} as const;
export type ConnectionState = (typeof ConnectionState)[keyof typeof ConnectionState];

/** State of one entry in the POS outbox (the offline transaction queue). */
export const OutboxStatus = {
  /** Saved on the till, not yet accepted by the cloud. Retried until it is. */
  Pending: 'PENDING',
  /** The cloud has it (applied now, or already had it). */
  Synced: 'SYNCED',
  /** The cloud refused it. Kept on the till and in the cloud's sync log for a manager to look at; never deleted. */
  Rejected: 'REJECTED',
} as const;
export type OutboxStatus = (typeof OutboxStatus)[keyof typeof OutboxStatus];

/**
 * One change recorded on a till and pushed to the cloud (POST /sync/push).
 * `idempotencyKey` is made once on the till when the change is saved and never
 * changes, so the cloud safely ignores a retry it has already applied.
 * Tenant, branch and till are taken from the device credentials, never from the event.
 */
export interface SyncPushEvent {
  idempotencyKey: string;
  /** e.g. 'order.created', 'order.line_added' */
  type: string;
  aggregateId: string;
  /** Order events carry the whole order (`PosOrder`). */
  payload: unknown;
  /** When the till saved the change. */
  createdAt: IsoDateTime;
}

export interface SyncPushRequest {
  events: SyncPushEvent[];
}

export const SyncPushStatus = {
  /** Saved in the cloud. */
  Applied: 'APPLIED',
  /** Already received earlier (a retry). Nothing changed. */
  Duplicate: 'DUPLICATE',
  /** Saved in the sync log, but the cloud already had a newer version of the order. */
  Stale: 'STALE',
  /** Not accepted; `error` says why. The event is still kept in the cloud's sync log. */
  Rejected: 'REJECTED',
} as const;
export type SyncPushStatus = (typeof SyncPushStatus)[keyof typeof SyncPushStatus];

export interface SyncPushResult {
  idempotencyKey: string;
  status: SyncPushStatus;
  error?: string;
}

export interface SyncPushResponse {
  results: SyncPushResult[];
  serverTime: IsoDateTime;
}

/** Most events in one push. The till sends its outbox in batches of this size, oldest first. */
export const SYNC_PUSH_MAX_EVENTS = 50;

/** How often a till tries to send its outbox while it has something to send. */
export const OUTBOX_PUSH_INTERVAL_MS = 5_000;
