import { Column, Entity } from 'typeorm';
import { TenantStatus } from '@dineflow/shared-types';
import { BaseEntity } from '../../base.entity.js';

/** One restaurant business that subscribes to DineFlow. */
@Entity('tenant')
export class TenantEntity extends BaseEntity {
  @Column({ type: 'varchar', length: 120 })
  name!: string;

  @Column({ type: 'varchar', length: 40, unique: true })
  slug!: string;

  /** ISO 3166-1 alpha-2, e.g. "LK". Chooses the tax country module. */
  @Column({ type: 'char', length: 2 })
  countryCode!: string;

  /** ISO 4217, e.g. "LKR". */
  @Column({ type: 'char', length: 3 })
  currencyCode!: string;

  /** IANA time zone, e.g. "Asia/Colombo". Used for invoice dates and reports. */
  @Column({ type: 'varchar', length: 64 })
  timeZone!: string;

  @Column({ type: 'varchar', length: 16, default: TenantStatus.ACTIVE })
  status!: TenantStatus;
}
