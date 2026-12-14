import { Column, Entity, Index } from 'typeorm';
import { ID_LENGTH } from '../../base.entity.js';
import { TenantOwnedEntity } from '../../tenancy/entities/tenant-owned.entity.js';

export const StockMovementType = {
  /** A delivery came in. */
  Receive: 'RECEIVE',
  /** Used by a paid sale, from the product's recipe (automatic). */
  Sale: 'SALE',
  /** Thrown away (spoiled, dropped). */
  Waste: 'WASTE',
  /** A correction with a reason. */
  Adjust: 'ADJUST',
  /** The difference found by a stock count. */
  Count: 'COUNT',
  /** Moved between two branches: minus at one, plus at the other (advanced stock). */
  Transfer: 'TRANSFER',
} as const;
export type StockMovementType = (typeof StockMovementType)[keyof typeof StockMovementType];

/** Every change to a branch's stock. Never edited: a mistake is corrected with an ADJUST. */
@Entity('stock_movement')
@Index('IDX_STOCK_MOVEMENT_BRANCH_AT', ['tenantId', 'branchId', 'at'])
@Index('UQ_STOCK_MOVEMENT_SALE', ['tenantId', 'salesOrderId', 'stockItemId'], { unique: true, where: `"type" = 'SALE'` })
export class StockMovementEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId!: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  stockItemId!: string;

  @Column({ type: 'varchar', length: 10 })
  type!: StockMovementType;

  /** Positive in, negative out, in thousandths of the unit. */
  @Column({ type: 'bigint', transformer: { to: (v: number) => v, from: (v: string) => Number(v) } })
  quantityMilli!: number;

  @Column({ type: 'bigint', nullable: true, transformer: { to: (v: number | null) => v, from: (v: string | null) => (v === null ? null : Number(v)) } })
  unitCostMinor!: number | null;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  salesOrderId!: string | null;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  stockCountId!: string | null;

  /** The purchase order a delivery was received against (purchasing module). */
  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  purchaseOrderId!: string | null;

  /** The transfer between branches this movement is half of (advanced stock). */
  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  stockTransferId!: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  reason!: string | null;

  /** User id, or SYSTEM for sales. */
  @Column({ type: 'varchar', length: ID_LENGTH })
  by!: string;

  @Column({ type: 'timestamptz' })
  at!: Date;
}
