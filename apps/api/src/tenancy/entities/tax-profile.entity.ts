import { Column, Entity, Index } from 'typeorm';
import { FilingPeriod } from '@dineflow/shared-types';
import { TenantOwnedEntity } from './tenant-owned.entity.js';

/**
 * The legal entity that issues invoices. A tenant can run branches under more
 * than one company, so each branch points at one tax profile. These fields are
 * printed on every tax invoice and are copied into the invoice when it is
 * finalised (Stage 8), so later edits never change an issued invoice.
 */
@Entity('tax_profile')
@Index('UQ_TAX_PROFILE_TENANT_TIN', ['tenantId', 'tin'], { unique: true, where: '"tin" IS NOT NULL' })
export class TaxProfileEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: 200 })
  legalName!: string;

  @Column({ type: 'varchar', length: 400 })
  registeredAddress!: string;

  /** Taxpayer identification number. For Sri Lanka, 9 digits. */
  @Column({ type: 'varchar', length: 30, nullable: true })
  tin!: string | null;

  @Column({ type: 'boolean', default: false })
  vatRegistered!: boolean;

  @Column({ type: 'varchar', length: 30, nullable: true })
  vatNumber!: string | null;

  @Column({ type: 'date', nullable: true })
  vatRegistrationDate!: string | null;

  @Column({ type: 'varchar', length: 16, default: FilingPeriod.MONTHLY })
  filingPeriod!: FilingPeriod;
}
