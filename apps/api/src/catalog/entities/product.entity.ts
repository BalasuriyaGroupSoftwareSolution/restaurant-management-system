import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import type { PriceMode, TaxCategory } from '@dineflow/tax-core';
import { ID_LENGTH } from '../../base.entity.js';
import { CatalogEntity } from './catalog-entity.js';
import { MenuCategoryEntity } from './menu-category.entity.js';
import { moneyTransformer } from './money.transformer.js';

/**
 * Something on the menu. Its price is the default for every branch; a branch
 * can override it (BranchPriceEntity). Tax category and price mode decide how
 * tax is worked out (Stage 6), and are copied onto every order line when sold.
 */
@Entity('product')
@Index('UQ_PRODUCT_TENANT_SKU', ['tenantId', 'sku'], { unique: true, where: '"sku" IS NOT NULL' })
export class ProductEntity extends CatalogEntity {
  @Index()
  @Column({ type: 'varchar', length: ID_LENGTH })
  categoryId!: string;

  @ManyToOne(() => MenuCategoryEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'categoryId' })
  category?: MenuCategoryEntity;

  @Column({ type: 'varchar', length: 120 })
  name!: string;

  /** Printed on receipts and tax invoices; the gazette needs a clear description. */
  @Column({ type: 'varchar', length: 200, nullable: true })
  description!: string | null;

  @Column({ type: 'varchar', length: 40, nullable: true })
  sku!: string | null;

  /** Barcode for scanning packaged items. */
  @Column({ type: 'varchar', length: 40, nullable: true })
  barcode!: string | null;

  @Column({ type: 'varchar', length: 16 })
  taxCategory!: TaxCategory;

  @Column({ type: 'varchar', length: 16 })
  priceMode!: PriceMode;

  /** Unit printed with the quantity, from the country pack (e.g. PLATE). */
  @Column({ type: 'varchar', length: 16 })
  unitCode!: string;

  /** Default price in minor units (cents), in the tenant's currency. */
  @Column({ type: 'bigint', transformer: moneyTransformer })
  priceMinor!: number;

  @Column({ type: 'int', default: 0 })
  sortOrder!: number;

  /** Shown on kitchen tickets; routes the item to a kitchen printer (Stage 9). */
  @Column({ type: 'varchar', length: 40, nullable: true })
  kitchenStation!: string | null;

  /**
   * Names of up to two option rows the till shows for this product's variants,
   * e.g. "Type" and "Portion" for Fried Rice. null = no such row. Each variant
   * then says which value it is in each row (ProductVariantEntity.option1/option2).
   */
  @Column({ type: 'varchar', length: 30, nullable: true })
  option1Name!: string | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  option2Name!: string | null;

  /**
   * Where the item's photo is kept in file storage (S3 / Garage), or null for no photo.
   * The file name is new on every upload, so tills and browsers can cache it for ever.
   * Set only through the photo routes (POST/DELETE /menu/products/:id/image).
   */
  @Column({ type: 'varchar', length: 300, nullable: true })
  imageKey!: string | null;
}
