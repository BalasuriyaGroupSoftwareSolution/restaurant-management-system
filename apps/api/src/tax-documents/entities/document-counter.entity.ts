import { Column, Entity, Index } from 'typeorm';
import { ID_LENGTH } from '../../base.entity.js';
import { TenantOwnedEntity } from '../../tenancy/entities/tenant-owned.entity.js';

/**
 * The last number used in one document series (one per branch and document
 * type). Read with a row lock in the same transaction that saves the
 * document, so two cashiers never get the same number and a failed save never
 * leaves a gap. Never restarts (monthly restart is open with IRD, Q8).
 */
@Entity('document_counter')
@Index('UQ_DOCUMENT_COUNTER_SERIES', ['tenantId', 'type', 'seriesCode'], { unique: true })
export class DocumentCounterEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId!: string;

  @Column({ type: 'varchar', length: 20 })
  type!: string;

  @Column({ type: 'varchar', length: 15 })
  seriesCode!: string;

  @Column({ type: 'int', default: 0 })
  lastSeq!: number;
}
