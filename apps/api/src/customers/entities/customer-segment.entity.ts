import { Column, Entity, Index } from 'typeorm';
import { TenantOwnedEntity } from '../../tenancy/entities/tenant-owned.entity.js';
import type { SegmentRule } from '../segments.js';

/** A customer group with its rule (e.g. VIP: spent LKR 50,000 in 90 days). Promotions target groups by key. */
@Entity('customer_segment')
@Index('UQ_CUSTOMER_SEGMENT_KEY', ['tenantId', 'key'], { unique: true })
export class CustomerSegmentEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: 24 })
  key!: string;

  @Column({ type: 'varchar', length: 60 })
  name!: string;

  @Column({ type: 'varchar', length: 300, nullable: true })
  description!: string | null;

  @Column({ type: 'jsonb' })
  rule!: SegmentRule;

  @Column({ type: 'boolean', default: false })
  builtIn!: boolean;

  @Column({ type: 'boolean', default: true })
  active!: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  archivedAt!: Date | null;
}
