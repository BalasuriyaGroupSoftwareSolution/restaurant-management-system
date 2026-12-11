import { Column, Entity, Index } from 'typeorm';
import { TenantOwnedEntity } from './tenant-owned.entity.js';

/** A tenant-scoped customer contact shared by its paired POS tills. */
@Entity('customer')
@Index('UQ_CUSTOMER_TENANT_PHONE', ['tenantId', 'phoneNormalized'], {
  unique: true,
})
export class CustomerEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: 120 })
  name!: string;

  @Column({ type: 'varchar', length: 30 })
  phone!: string;

  @Column({ type: 'varchar', length: 15 })
  phoneNormalized!: string;

  @Column({ type: 'varchar', length: 400, nullable: true })
  deliveryAddress!: string | null;
}
