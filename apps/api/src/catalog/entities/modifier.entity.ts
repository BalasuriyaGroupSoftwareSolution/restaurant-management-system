import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { ID_LENGTH } from '../../base.entity.js';
import { CatalogEntity } from './catalog-entity.js';
import { ModifierGroupEntity } from './modifier-group.entity.js';
import { moneyTransformer } from './money.transformer.js';

/** One choice in a modifier group, e.g. "Extra cheese", with its added price (may be 0). */
@Entity('modifier')
export class ModifierEntity extends CatalogEntity {
  @Index()
  @Column({ type: 'varchar', length: ID_LENGTH })
  groupId!: string;

  @ManyToOne(() => ModifierGroupEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'groupId' })
  group?: ModifierGroupEntity;

  @Column({ type: 'varchar', length: 80 })
  name!: string;

  @Column({ type: 'bigint', default: 0, transformer: moneyTransformer })
  priceMinor!: number;

  @Column({ type: 'int', default: 0 })
  sortOrder!: number;
}
