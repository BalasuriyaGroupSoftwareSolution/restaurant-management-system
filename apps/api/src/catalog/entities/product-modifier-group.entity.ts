import { Column, Entity, Index } from 'typeorm';
import { ID_LENGTH } from '../../base.entity.js';
import { TenantOwnedEntity } from '../../tenancy/entities/tenant-owned.entity.js';

/** Which modifier groups a product offers, in which order. */
@Entity('product_modifier_group')
@Index('UQ_PRODUCT_MODIFIER_GROUP', ['productId', 'groupId'], { unique: true })
export class ProductModifierGroupEntity extends TenantOwnedEntity {
  @Index()
  @Column({ type: 'varchar', length: ID_LENGTH })
  productId!: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  groupId!: string;

  @Column({ type: 'int', default: 0 })
  sortOrder!: number;
}
