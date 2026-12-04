import { Column, Entity, Index } from 'typeorm';
import { ID_LENGTH } from '../../base.entity.js';
import { TenantOwnedEntity } from '../../tenancy/entities/tenant-owned.entity.js';

/**
 * Every change a till has pushed, exactly as it arrived, kept forever (append-only).
 *
 * The unique key (tenant, idempotency key) is what makes a retry harmless:
 * the second copy of an event finds the first and changes nothing. A refused
 * event is kept here too, so nothing a till sent is ever lost.
 */
@Entity('sync_event')
@Index('UQ_SYNC_EVENT_KEY', ['tenantId', 'idempotencyKey'], { unique: true })
@Index('IDX_SYNC_EVENT_AGGREGATE', ['tenantId', 'aggregateId'])
export class SyncEventEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId!: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  terminalId!: string;

  @Column({ type: 'varchar', length: 64 })
  idempotencyKey!: string;

  @Column({ type: 'varchar', length: 48 })
  type!: string;

  @Column({ type: 'varchar', length: 64 })
  aggregateId!: string;

  @Column({ type: 'jsonb' })
  payload!: unknown;

  /** When the till saved the change (its own clock). */
  @Column({ type: 'timestamptz' })
  deviceCreatedAt!: Date;

  /** APPLIED, STALE or REJECTED (see SyncPushStatus). */
  @Column({ type: 'varchar', length: 16 })
  status!: string;

  @Column({ type: 'text', nullable: true })
  error!: string | null;
}
