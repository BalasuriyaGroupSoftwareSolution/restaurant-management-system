import { Check, Column, Entity, Index } from 'typeorm';
import type { PromotionReward, PromotionStatus, PromotionType, StackingPolicy } from '@dineflow/promotion-core';
import { ID_LENGTH } from '../../base.entity.js';
import { TenantOwnedEntity } from '../../tenancy/entities/tenant-owned.entity.js';
import { moneyTransformer } from '../../catalog/entities/money.transformer.js';

/**
 * A promotion as managers set it up. The rule columns are exactly what the
 * promotion engine (@dineflow/promotion-core) reads; the reward (which items,
 * how much off, what is free) is kept as one JSON value checked on every save.
 *
 * Only ACTIVE promotions reach the tills. Every change adds 1 to `version`,
 * and each approved version is kept in promotion_revision, so an order can
 * always be checked against the version the till used.
 */
@Entity('promotion')
@Index('IDX_PROMOTION_TENANT_STATUS', ['tenantId', 'status'])
// Partial unique index (coupon code among promotions not archived), kept as the migration made it.
@Index('UQ_PROMOTION_COUPON', { synchronize: false })
@Check('CHK_PROMOTION_MONEY', `coalesce("minOrderMinor", 0) >= 0 AND coalesce("budgetMinor", 0) >= 0`)
export class PromotionEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: 120 })
  name!: string;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  description!: string | null;

  @Column({ type: 'varchar', length: 24 })
  type!: PromotionType;

  @Column({ type: 'varchar', length: 20, default: 'DRAFT' })
  status!: PromotionStatus;

  @Column({ type: 'int', default: 1 })
  version!: number;

  @Column({ type: 'int', default: 0 })
  priority!: number;

  @Column({ type: 'varchar', length: 20, default: 'COMBINE' })
  stacking!: StackingPolicy;

  /** Empty: every branch. */
  @Column({ type: 'varchar', length: ID_LENGTH, array: true, default: () => "'{}'" })
  branchIds!: string[];

  @Column({ type: 'date', nullable: true })
  startsOn!: string | null;

  @Column({ type: 'date', nullable: true })
  endsOn!: string | null;

  /** HH:MM in the branch's time zone. */
  @Column({ type: 'varchar', length: 5, nullable: true })
  startTime!: string | null;

  @Column({ type: 'varchar', length: 5, nullable: true })
  endTime!: string | null;

  /** 0 = Sunday ... 6 = Saturday. Empty: every day. */
  @Column({ type: 'smallint', array: true, default: () => "'{}'" })
  days!: number[];

  @Column({ type: 'bigint', nullable: true, transformer: moneyTransformer })
  minOrderMinor!: number | null;

  @Column({ type: 'varchar', length: ID_LENGTH, array: true, default: () => "'{}'" })
  customerIds!: string[];

  @Column({ type: 'varchar', length: 40, array: true, default: () => "'{}'" })
  segments!: string[];

  @Column({ type: 'boolean', default: false })
  firstPurchaseOnly!: boolean;

  @Column({ type: 'boolean', default: false })
  loyaltyMembersOnly!: boolean;

  /** Only customers in these loyalty tiers (tier benefits, loyalty v2). Upper-case codes; empty = any customer. */
  @Column({ type: 'varchar', length: 24, array: true, default: () => "'{}'" })
  loyaltyTiers!: string[];

  /** Upper case. Unique per tenant among promotions not archived. */
  @Column({ type: 'varchar', length: 32, nullable: true })
  couponCode!: string | null;

  /** Needs one of its own issued coupon codes (coupon table) instead of one shared code. */
  @Column({ type: 'boolean', default: false })
  uniqueCoupons!: boolean;

  @Column({ type: 'int', nullable: true })
  maxRedemptions!: number | null;

  @Column({ type: 'int', nullable: true })
  maxPerCustomer!: number | null;

  @Column({ type: 'bigint', nullable: true, transformer: moneyTransformer })
  budgetMinor!: number | null;

  @Column({ type: 'jsonb' })
  reward!: PromotionReward;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  createdBy!: string | null;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  submittedBy!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  submittedAt!: Date | null;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  approvedBy!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  approvedAt!: Date | null;

  /** Soft delete: hidden from lists, kept for old orders and reports. */
  @Column({ type: 'timestamptz', nullable: true })
  archivedAt!: Date | null;
}
