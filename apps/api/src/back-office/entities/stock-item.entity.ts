import { Column, Entity, Index } from 'typeorm';
import { TenantOwnedEntity } from '../../tenancy/entities/tenant-owned.entity.js';

/**
 * Something the kitchen keeps in stock: rice, chicken, bottled water. Shared by
 * all branches of a tenant; each branch has its own quantity (stock_level).
 * Quantities are stored in thousandths of the unit (1 kg = 1000) so they are
 * whole numbers and never drift.
 */
@Entity('stock_item')
@Index('UQ_STOCK_ITEM_TENANT_NAME', ['tenantId', 'name'], { unique: true })
export class StockItemEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: 120 })
  name!: string;

  /** A unit from the country pack (KG, G, L, ML, EACH...). */
  @Column({ type: 'varchar', length: 16 })
  unitCode!: string;

  /** Latest cost of one unit, from the last delivery. Used to value counts and waste. */
  @Column({ type: 'bigint', nullable: true, transformer: { to: (v: number | null) => v, from: (v: string | null) => (v === null ? null : Number(v)) } })
  unitCostMinor!: number | null;

  /** Warn when a branch has less than this (thousandths of the unit). */
  @Column({ type: 'bigint', default: 0, transformer: { to: (v: number) => v, from: (v: string) => Number(v) } })
  reorderLevelMilli!: number;

  @Column({ type: 'timestamptz', nullable: true })
  archivedAt!: Date | null;
}
