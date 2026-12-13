import { Column, Entity, Index, JoinColumn, ManyToOne, Unique } from 'typeorm';
import { ID_LENGTH } from '../../base.entity.js';
import { TenantOwnedEntity } from '../../tenancy/entities/tenant-owned.entity.js';
import { CustomerEntity } from '../../tenancy/entities/customer.entity.js';
import { moneyTransformer } from '../../catalog/entities/money.transformer.js';
import type { RankedItem } from '../customer-stats.js';

/**
 * A customer's purchase figures and groups, worked out from their paid
 * orders. Rebuilt when one of their orders syncs and every night, so it is
 * never edited by hand.
 */
@Entity('customer_stats')
@Unique('UQ_CUSTOMER_STATS_CUSTOMER', ['customerId'])
// GIN index on segments, kept as the migration made it.
@Index('IDX_CUSTOMER_STATS_SEGMENTS', { synchronize: false })
export class CustomerStatsEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  customerId!: string;

  @ManyToOne(() => CustomerEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'customerId', foreignKeyConstraintName: 'FK_CUSTOMER_STATS_CUSTOMER' })
  customer?: CustomerEntity;

  @Column({ type: 'int', default: 0 })
  orders!: number;

  @Column({ type: 'bigint', transformer: moneyTransformer, default: 0 })
  totalSpendMinor!: number;

  @Column({ type: 'bigint', transformer: moneyTransformer, default: 0 })
  averageOrderMinor!: number;

  @Column({ type: 'bigint', transformer: moneyTransformer, default: 0 })
  discountMinor!: number;

  @Column({ type: 'int', default: 0 })
  discountedOrders!: number;

  @Column({ type: 'int', default: 0 })
  refundedOrders!: number;

  @Column({ type: 'bigint', transformer: moneyTransformer, default: 0 })
  refundedMinor!: number;

  @Column({ type: 'timestamptz', nullable: true })
  firstPurchaseAt!: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  lastPurchaseAt!: Date | null;

  @Column({ type: 'int', default: 0 })
  visitDays!: number;

  @Column({ type: 'double precision', nullable: true })
  averageDaysBetweenVisits!: number | null;

  @Column({ type: 'int', default: 0 })
  orders30!: number;

  @Column({ type: 'int', default: 0 })
  orders90!: number;

  @Column({ type: 'int', default: 0 })
  orders365!: number;

  @Column({ type: 'bigint', transformer: moneyTransformer, default: 0 })
  spend30Minor!: number;

  @Column({ type: 'bigint', transformer: moneyTransformer, default: 0 })
  spend90Minor!: number;

  @Column({ type: 'bigint', transformer: moneyTransformer, default: 0 })
  spend365Minor!: number;

  @Column({ type: 'jsonb', default: () => "'[]'" })
  favouriteProducts!: RankedItem[];

  @Column({ type: 'jsonb', default: () => "'[]'" })
  favouriteCategories!: RankedItem[];

  @Column({ type: 'smallint', nullable: true })
  usualHour!: number | null;

  @Column({ type: 'smallint', nullable: true })
  usualWeekday!: number | null;

  @Column({ type: 'varchar', length: 24, array: true, default: () => "'{}'" })
  segments!: string[];

  @Column({ type: 'timestamptz', default: () => 'now()' })
  computedAt!: Date;
}
