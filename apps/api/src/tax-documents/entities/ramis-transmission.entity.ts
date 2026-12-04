import { Column, Entity, Index } from 'typeorm';
import type { FilingStatus } from '@dineflow/shared-types';
import { ID_LENGTH } from '../../base.entity.js';
import { TenantOwnedEntity } from '../../tenancy/entities/tenant-owned.entity.js';

/**
 * Filing of one document with the tax authority (RAMIS). The cloud's outbox:
 * sent as soon as the document is issued, retried with backoff while the link
 * fails. The document itself never changes; only this record does.
 */
@Entity('ramis_transmission')
@Index('UQ_RAMIS_TRANSMISSION_DOCUMENT', ['documentId'], { unique: true })
@Index('IDX_RAMIS_TRANSMISSION_DUE', ['status', 'nextAttemptAt'])
export class RamisTransmissionEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  documentId!: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId!: string;

  @Column({ type: 'varchar', length: 16 })
  status!: FilingStatus;

  @Column({ type: 'int', default: 0 })
  attempts!: number;

  @Column({ type: 'timestamptz', nullable: true })
  nextAttemptAt!: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  lastAttemptAt!: Date | null;

  @Column({ type: 'varchar', length: 400, nullable: true })
  lastError!: string | null;

  /** The authority's reference once accepted, or the owner's reference for a manual filing. */
  @Column({ type: 'varchar', length: 100, nullable: true })
  reference!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  completedAt!: Date | null;

  /** Who confirmed a manual filing. */
  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  filedBy!: string | null;
}
