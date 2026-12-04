import { Column, Entity, Index } from 'typeorm';
import { ID_LENGTH } from '../../base.entity.js';
import { TenantOwnedEntity } from '../../tenancy/entities/tenant-owned.entity.js';

/**
 * How much of a stock item a branch has now. Changed only together with a
 * stock_movement row in the same transaction, so the level always equals the
 * sum of its movements.
 */
@Entity('stock_level')
@Index('UQ_STOCK_LEVEL_BRANCH_ITEM', ['tenantId', 'branchId', 'stockItemId'], { unique: true })
export class StockLevelEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId!: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  stockItemId!: string;

  @Column({ type: 'bigint', default: 0, transformer: { to: (v: number) => v, from: (v: string) => Number(v) } })
  quantityMilli!: number;
}
