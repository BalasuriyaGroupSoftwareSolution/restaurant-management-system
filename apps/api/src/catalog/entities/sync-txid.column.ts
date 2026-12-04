import { Column, Index } from 'typeorm';

/**
 * The id of the database transaction that last wrote the row. A trigger
 * (migration AddMenuSync) sets it; the app never writes it. /sync/pull reads
 * rows in this order and only up to the oldest transaction still running, so a
 * slow transaction can never be skipped by a till.
 */
export function SyncTxidColumn(): PropertyDecorator {
  return (target, property) => {
    Column({ type: 'bigint', default: 0, insert: false, update: false, select: false })(target, property);
    Index()(target, property);
  };
}
