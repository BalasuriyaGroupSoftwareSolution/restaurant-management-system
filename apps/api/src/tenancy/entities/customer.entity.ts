import { Column, Entity, Index } from 'typeorm';
import type { ContactChannel, CustomerStatus } from '@dineflow/shared-types';
import { TenantOwnedEntity } from './tenant-owned.entity.js';

/**
 * A tenant-scoped customer, shared by the back office and the tenant's tills.
 * The normalised mobile number is the key: one customer per number per tenant.
 */
@Entity('customer')
@Index('UQ_CUSTOMER_TENANT_PHONE', ['tenantId', 'phoneNormalized'], {
  unique: true,
})
@Index('UQ_CUSTOMER_TENANT_SEQ', ['tenantId', 'seq'], { unique: true })
@Index('IDX_CUSTOMER_TENANT_STATUS', ['tenantId', 'status'])
// ("tenantId", lower(name)): an expression index TypeORM cannot describe, kept as the migration made it.
@Index('IDX_CUSTOMER_TENANT_NAME', { synchronize: false })
export class CustomerEntity extends TenantOwnedEntity {
  /** 1, 2, 3... per tenant. Shown to staff as the customer code (C00001). */
  @Column({ type: 'int' })
  seq!: number;

  @Column({ type: 'varchar', length: 120 })
  name!: string;

  @Column({ type: 'varchar', length: 30 })
  phone!: string;

  @Column({ type: 'varchar', length: 15 })
  phoneNormalized!: string;

  @Column({ type: 'varchar', length: 30, nullable: true })
  altPhone!: string | null;

  @Column({ type: 'varchar', length: 254, nullable: true })
  email!: string | null;

  @Column({ type: 'date', nullable: true })
  dateOfBirth!: string | null;

  /** The customer's address (also used for deliveries). */
  @Column({ type: 'varchar', length: 400, nullable: true })
  deliveryAddress!: string | null;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  notes!: string | null;

  @Column({ type: 'varchar', length: 16, default: 'ACTIVE' })
  status!: CustomerStatus;

  /** The customer agreed to receive offers. Nothing is sent without it. */
  @Column({ type: 'boolean', default: false })
  marketingConsent!: boolean;

  /** When consent was last given or taken back, and by which staff member or till. */
  @Column({ type: 'timestamptz', nullable: true })
  consentChangedAt!: Date | null;

  @Column({ type: 'varchar', length: 40, nullable: true })
  consentChangedBy!: string | null;

  @Column({ type: 'varchar', length: 16, nullable: true })
  preferredChannel!: ContactChannel | null;

  /** Where the customer was first saved: POS or BACK_OFFICE. */
  @Column({ type: 'varchar', length: 16, default: 'POS' })
  source!: string;

  @Column({ type: 'timestamptz', nullable: true })
  erasedAt!: Date | null;
}
