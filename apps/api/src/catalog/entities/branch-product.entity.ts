import { Column, Entity, Index, VersionColumn } from 'typeorm';
import { ID_LENGTH } from '../../base.entity.js';
import { TenantOwnedEntity } from '../../tenancy/entities/tenant-owned.entity.js';
import { moneyTransformer } from './money.transformer.js';
import { SyncTxidColumn } from './sync-txid.column.js';

/**
 * A branch's own setting for a product or one of its variants: a different
 * price, or "not sold here". No row means the default price and available.
 */
@Entity('branch_product')
@Index('UQ_BRANCH_PRODUCT', ['branchId', 'productId', 'variantKey'], { unique: true })
export class BranchProductEntity extends TenantOwnedEntity {
  @Index()
  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId!: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  productId!: string;

  /** The variant id, or "-" for the product itself (so the unique index works without NULLs). */
  @Column({ type: 'varchar', length: ID_LENGTH })
  variantKey!: string;

  /** null = use the default price. */
  @Column({ type: 'bigint', nullable: true, transformer: moneyTransformer })
  priceMinor!: number | null;

  @Column({ type: 'boolean', default: true })
  available!: boolean;

  @VersionColumn()
  revision!: number;

  @SyncTxidColumn()
  syncTxid?: string;
}

export { PRODUCT_ITSELF } from '@dineflow/shared-types';
