import { Column, Entity } from 'typeorm';
import { CatalogEntity } from './catalog-entity.js';

/** A section of the menu, e.g. "Rice and curry" or "Drinks". */
@Entity('menu_category')
export class MenuCategoryEntity extends CatalogEntity {
  @Column({ type: 'varchar', length: 80 })
  name!: string;

  @Column({ type: 'int', default: 0 })
  sortOrder!: number;

  /** Colour of the category button on the POS, e.g. "#E07A5F". */
  @Column({ type: 'varchar', length: 7, nullable: true })
  color!: string | null;
}
