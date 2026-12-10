import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { ID_LENGTH } from '../../base.entity.js';
import { CatalogEntity } from './catalog-entity.js';
import { ProductEntity } from './product.entity.js';
import { moneyTransformer } from './money.transformer.js';

/** A size or version of a product with its own price, e.g. "Large". */
@Entity('product_variant')
export class ProductVariantEntity extends CatalogEntity {
  @Index()
  @Column({ type: 'varchar', length: ID_LENGTH })
  productId!: string;

  @ManyToOne(() => ProductEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'productId' })
  product?: ProductEntity;

  @Column({ type: 'varchar', length: 60 })
  name!: string;

  /** Full price of this variant, not a difference. */
  @Column({ type: 'bigint', transformer: moneyTransformer })
  priceMinor!: number;

  @Column({ type: 'int', default: 0 })
  sortOrder!: number;

  /**
   * This variant's value in the product's first option row (e.g. "Chicken"), or
   * null when the product has no option rows. A variant is one combination of
   * option values, with its own full price: Chicken + Full = 1,450.
   */
  @Column({ type: 'varchar', length: 40, nullable: true })
  option1!: string | null;

  /** Value in the second option row (e.g. "Full"), or null. */
  @Column({ type: 'varchar', length: 40, nullable: true })
  option2!: string | null;
}
