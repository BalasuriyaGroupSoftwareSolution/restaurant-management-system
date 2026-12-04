import type { BranchId, DeviceId, IsoDateTime, TenantId } from './common.js';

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
  Pending: 'PENDING',
  InFlight: 'IN_FLIGHT',
  Synced: 'SYNCED',
  Failed: 'FAILED',
  Conflict: 'CONFLICT',
} as const;
export type OutboxStatus = (typeof OutboxStatus)[keyof typeof OutboxStatus];

/**
 * One change recorded on a POS terminal and pushed to the cloud.
 * `idempotencyKey` is generated once on the terminal when the change is made and
 * never changes, so the server can safely ignore a retry it has already applied.
 * The full sync protocol is defined in a later stage; this is its envelope.
 */
export interface SyncEnvelope<TPayload = unknown> {
  idempotencyKey: string;
  tenantId: TenantId;
  branchId: BranchId;
  deviceId: DeviceId;
  /** Increases by 1 for every change made on this device. */
  deviceSeq: number;
  /** e.g. 'order.created', 'order.paid' */
  type: string;
  occurredAt: IsoDateTime;
  payload: TPayload;
}
