import { Column, Entity, Index } from 'typeorm';
import { ID_LENGTH } from '../../base.entity.js';
import { TenantOwnedEntity } from '../../tenancy/entities/tenant-owned.entity.js';
import { moneyTransformer } from './money.transformer.js';

/**
 * Append-only history of every price change. Orders (Stage 6) copy the price
 * they were sold at, so a later change never alters a past sale; this table
 * lets anyone see which price applied on which day, and who changed it.
 */
@Entity('price_change')
@Index('IDX_PRICE_CHANGE_PRODUCT', ['tenantId', 'productId', 'createdAt'])
export class PriceChangeEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  productId!: string;

  /** null = the product's own price. */
  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  variantId!: string | null;

  /** null = the default price for every branch; set = one branch's own price. */
  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  branchId!: string | null;

  /** null = there was no price before (new item, or branch used the default). */
  @Column({ type: 'bigint', nullable: true, transformer: moneyTransformer })
  oldPriceMinor!: number | null;

  /** null = the branch went back to the default price. */
  @Column({ type: 'bigint', nullable: true, transformer: moneyTransformer })
  newPriceMinor!: number | null;

  @Column({ type: 'varchar', length: ID_LENGTH })
  changedByStaffId!: string;
}
