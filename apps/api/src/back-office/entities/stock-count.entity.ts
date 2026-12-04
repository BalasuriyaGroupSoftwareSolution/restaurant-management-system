import { Column, Entity, Index } from 'typeorm';
import { ID_LENGTH } from '../../base.entity.js';
import { TenantOwnedEntity } from '../../tenancy/entities/tenant-owned.entity.js';

export interface StockCountLine {
  stockItemId: string;
  name: string;
  unitCode: string;
  expectedMilli: number;
  countedMilli: number;
  varianceMilli: number;
  /** Variance valued at the item's cost, when known. */
  varianceValueMinor: number | null;
}

/** A physical stock count and what it found (the reconciliation report). */
@Entity('stock_count')
@Index('IDX_STOCK_COUNT_BRANCH', ['tenantId', 'branchId', 'countedAt'])
export class StockCountEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId!: string;

  @Column({ type: 'timestamptz' })
  countedAt!: Date;

  @Column({ type: 'varchar', length: ID_LENGTH })
  countedBy!: string;

  @Column({ type: 'varchar', length: 300, nullable: true })
  note!: string | null;

  @Column({ type: 'jsonb' })
  lines!: StockCountLine[];
}
