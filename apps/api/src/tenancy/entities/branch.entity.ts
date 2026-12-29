import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import type { OrderChannel } from '@dineflow/shared-types';
import { ID_LENGTH } from '../../base.entity.js';
import { TenantOwnedEntity } from './tenant-owned.entity.js';
import { TaxProfileEntity } from './tax-profile.entity.js';

/** One restaurant location. */
@Entity('branch')
@Index('UQ_BRANCH_TENANT_CODE', ['tenantId', 'code'], { unique: true })
@Index('UQ_BRANCH_TENANT_SERIES', ['tenantId', 'invoiceSeriesCode'], { unique: true })
export class BranchEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: 120 })
  name!: string;

  /** Short code used in invoice numbers, e.g. "BR03". Cannot be changed once set. */
  @Column({ type: 'varchar', length: 6 })
  code!: string;

  /**
   * The QQQQ part of this branch's tax invoice numbers (YYMMM_QQQQ_XXXXX).
   * Defaults to the branch code. Fixed once set, because the branch's invoice
   * counter (Stage 10) belongs to it. Tax invoices are numbered only in the cloud.
   */
  @Column({ type: 'varchar', length: 15 })
  invoiceSeriesCode!: string;

  @Column({ type: 'varchar', length: 400 })
  address!: string;

  @Column({ type: 'varchar', length: 30, nullable: true })
  phone!: string | null;

  /** Overrides the tenant time zone when a branch is in another zone. */
  @Column({ type: 'varchar', length: 64, nullable: true })
  timeZone!: string | null;

  /** Service charge added to bills, in basis points (1000 = 10%). 0 = none. */
  @Column({ type: 'int', default: 0 })
  serviceChargeBp!: number;

  /** The kinds of order the service charge is added to. */
  @Column({ type: 'jsonb', default: ['DINE_IN'] })
  serviceChargeChannels!: OrderChannel[];

  @Column({ type: 'boolean', default: true })
  active!: boolean;

  @Index()
  @Column({ type: 'varchar', length: ID_LENGTH })
  taxProfileId!: string;

  @ManyToOne(() => TaxProfileEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'taxProfileId' })
  taxProfile?: TaxProfileEntity;
}
