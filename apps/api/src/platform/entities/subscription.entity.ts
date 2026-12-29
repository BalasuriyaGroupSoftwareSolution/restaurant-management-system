import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { BillingPeriod, PayHereSubscriptionState, SubscriptionStatus } from '@dineflow/shared-types';
import { ID_LENGTH } from '../../base.entity.js';
import { TenantOwnedEntity } from '../../tenancy/entities/tenant-owned.entity.js';
import { moneyTransformer } from '../../catalog/entities/money.transformer.js';
import { PlanEntity } from './plan.entity.js';

/** One per restaurant: which plan it is on and until when it is paid. */
@Entity('subscription')
@Index('UQ_SUBSCRIPTION_TENANT', ['tenantId'], { unique: true })
@Index('UQ_SUBSCRIPTION_PAYHERE_ID', ['payhereSubscriptionId'], { unique: true, where: '"payhereSubscriptionId" IS NOT NULL' })
export class SubscriptionEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  planId!: string;

  @ManyToOne(() => PlanEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'planId' })
  plan?: PlanEntity;

  @Column({ type: 'varchar', length: 16 })
  status!: SubscriptionStatus;

  @Column({ type: 'varchar', length: 8, default: BillingPeriod.MONTHLY })
  billingPeriod!: BillingPeriod;

  @Column({ type: 'timestamptz', nullable: true })
  trialEndsAt!: Date | null;

  /** Paid up to this moment. null until the first payment. */
  @Column({ type: 'timestamptz', nullable: true })
  currentPeriodEnd!: Date | null;

  /** Set when the subscription becomes PAST_DUE: the day it will be suspended. */
  @Column({ type: 'timestamptz', nullable: true })
  graceEndsAt!: Date | null;

  /** The date the last "payment due soon" email was sent for, so it is sent once. */
  @Column({ type: 'timestamptz', nullable: true })
  reminderSentFor!: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  cancelledAt!: Date | null;

  @Column({ type: 'varchar', length: 80, nullable: true })
  payhereSubscriptionId!: string | null;

  @Column({ type: 'varchar', length: 16, nullable: true })
  payhereSubscriptionState!: PayHereSubscriptionState | null;

  @Column({ type: 'bigint', nullable: true, transformer: moneyTransformer })
  payhereAmountMinor!: number | null;

  @Column({ type: 'char', length: 3, nullable: true })
  payhereCurrencyCode!: string | null;

  @Column({ type: 'int', nullable: true })
  payherePeriods!: number | null;
}
