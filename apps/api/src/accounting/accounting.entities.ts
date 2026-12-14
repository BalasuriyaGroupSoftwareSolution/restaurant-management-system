import { Column, Entity, Index } from 'typeorm';
import { TenantOwnedEntity } from '../tenancy/entities/tenant-owned.entity.js';

/**
 * The restaurant's own account code for each kind of money DineFlow
 * records (sales, VAT, cash, card clearing, each expense category ...).
 * Used only to label the journal export.
 */
@Entity('account_mapping')
@Index('UQ_ACCOUNT_MAPPING_KEY', ['tenantId', 'key'], { unique: true })
export class AccountMappingEntity extends TenantOwnedEntity {
  /** SALES, VAT_OUTPUT, CASH ... or EXPENSE:<categoryId>. */
  @Column({ type: 'varchar', length: 40 })
  key!: string;

  @Column({ type: 'varchar', length: 30 })
  code!: string;

  @Column({ type: 'varchar', length: 80 })
  name!: string;
}

export const ACCOUNTING_ENTITIES = [AccountMappingEntity];
