import { Column, Entity, Index } from 'typeorm';
import { ID_LENGTH } from '../../base.entity.js';
import { TenantOwnedEntity } from '../../tenancy/entities/tenant-owned.entity.js';

/**
 * How much of a stock item one sold product (or one size of it) uses.
 * A line with a variant applies to that size only; lines without a variant
 * apply when the size has no lines of its own.
 */
@Entity('recipe_line')
@Index('UQ_RECIPE_LINE', ['tenantId', 'productId', 'variantKey', 'stockItemId'], { unique: true })
export class RecipeLineEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  productId!: string;

  /** The variant id, or '' for the product itself (so the unique index works). */
  @Column({ type: 'varchar', length: ID_LENGTH, default: '' })
  variantKey!: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  stockItemId!: string;

  @Column({ type: 'bigint', transformer: { to: (v: number) => v, from: (v: string) => Number(v) } })
  quantityMilli!: number;
}
