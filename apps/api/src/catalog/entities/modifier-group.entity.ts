import { Column, Entity } from 'typeorm';
import { CatalogEntity } from './catalog-entity.js';

/**
 * Choices added to a product, e.g. "Spice level" (pick 1) or "Extras"
 * (pick up to 3). Shared by many products.
 */
@Entity('modifier_group')
export class ModifierGroupEntity extends CatalogEntity {
  @Column({ type: 'varchar', length: 80 })
  name!: string;

  @Column({ type: 'smallint', default: 0 })
  minSelect!: number;

  @Column({ type: 'smallint', default: 1 })
  maxSelect!: number;
}
