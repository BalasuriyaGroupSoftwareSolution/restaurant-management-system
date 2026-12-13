import { Check, Column, Entity, Index, JoinColumn, ManyToOne, Unique } from 'typeorm';
import { ID_LENGTH } from '../../base.entity.js';
import { TenantOwnedEntity } from '../../tenancy/entities/tenant-owned.entity.js';
import { CustomerEntity } from '../../tenancy/entities/customer.entity.js';
import { SalesOrderEntity } from '../../sync/entities/sales-order.entity.js';
import { moneyTransformer } from '../../catalog/entities/money.transformer.js';
import type { LoyaltyRuleKind } from '@dineflow/loyalty-core';

/** A loyalty tier, reached by spending in the last 365 days. */
export interface LoyaltyTier {
  key: string;
  name: string;
  /** Paid spend in the last 365 days to reach it (minor units). */
  minSpendMinor: number;
  /** Points earned are multiplied by this (10000 = x1, 15000 = x1.5). */
  earnBp: number;
}

/** The restaurant's loyalty programme. Off until a manager switches it on. */
@Entity('loyalty_program')
@Unique('UQ_LOYALTY_PROGRAM_TENANT', ['tenantId'])
@Check('CHK_LOYALTY_PROGRAM_RATES', `"spendPerPointMinor" > 0 AND "pointValueMinor" > 0 AND "minRedeemPoints" >= 1 AND "maxRedeemBp" BETWEEN 1 AND 10000`)
@Check('CHK_LOYALTY_PROGRAM_V2', `"combine" IN ('HIGHEST', 'ADD') AND ("maxBonusPerOrder" IS NULL OR "maxBonusPerOrder" >= 0) AND ("expiryMonths" IS NULL OR "expiryMonths" BETWEEN 1 AND 120)`)
@Check('CHK_LOYALTY_PROGRAM_APPROVAL', `"adjustApprovalPoints" IS NULL OR "adjustApprovalPoints" >= 1`)
@Check('CHK_LOYALTY_PROGRAM_CONVERT', `"voucherConvertBp" IS NULL OR ("voucherConvertBp" >= 100 AND "voucherConvertBp" <= 30000)`)
export class LoyaltyProgramEntity extends TenantOwnedEntity {
  @Column({ type: 'boolean', default: false })
  enabled!: boolean;

  @Column({ type: 'bigint', transformer: moneyTransformer, default: 10000 })
  spendPerPointMinor!: number;

  @Column({ type: 'bigint', transformer: moneyTransformer, default: 100 })
  pointValueMinor!: number;

  @Column({ type: 'int', default: 100 })
  minRedeemPoints!: number;

  @Column({ type: 'int', default: 5000 })
  maxRedeemBp!: number;

  @Column({ type: 'jsonb', default: () => "'[]'" })
  tiers!: LoyaltyTier[];

  /** Count tax in the amount points are earned on (true keeps the stage 10 behaviour). */
  @Column({ type: 'boolean', default: true })
  includeTax!: boolean;

  /** Leave out the part of a bill paid with a gift or corporate voucher. */
  @Column({ type: 'boolean', default: true })
  excludeVoucherPaid!: boolean;

  /** When several bonus rules match: HIGHEST gives the biggest only, ADD adds them up. */
  @Column({ type: 'varchar', length: 8, default: 'HIGHEST' })
  combine!: 'HIGHEST' | 'ADD';

  /** Most bonus points one order can get from rules; null = no limit. */
  @Column({ type: 'int', nullable: true })
  maxBonusPerOrder!: number | null;

  /** Points expire this many months after they were earned; null = never. */
  @Column({ type: 'int', nullable: true })
  expiryMonths!: number | null;

  /** A manual change of this many points or more (either way) waits for a second person with loyalty.approve; null = never. */
  @Column({ type: 'int', nullable: true })
  adjustApprovalPoints!: number | null;

  /**
   * Voucher balance to points: each 1.00 of balance becomes points worth this
   * share of it (10000 = the same value, 12000 = 20% more). Null = off.
   */
  @Column({ type: 'int', nullable: true })
  voucherConvertBp!: number | null;

  @Column({ type: 'varchar', length: 40, nullable: true })
  updatedBy!: string | null;
}

/** A customer's points. Changed only through loyalty_transaction. */
@Entity('loyalty_account')
@Unique('UQ_LOYALTY_ACCOUNT_CUSTOMER', ['customerId'])
export class LoyaltyAccountEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  customerId!: string;

  @ManyToOne(() => CustomerEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'customerId', foreignKeyConstraintName: 'FK_LOYALTY_ACCOUNT_CUSTOMER' })
  customer?: CustomerEntity;

  @Column({ type: 'int', default: 0 })
  points!: number;

  @Column({ type: 'int', default: 0 })
  lifetimeEarned!: number;

  @Column({ type: 'int', default: 0 })
  lifetimeRedeemed!: number;

  @Column({ type: 'int', default: 0 })
  lifetimeExpired!: number;

  @Column({ type: 'varchar', length: 24, nullable: true })
  tier!: string | null;
}

export const LoyaltyKind = { Earn: 'EARN', Redeem: 'REDEEM', Reverse: 'REVERSE', Adjust: 'ADJUST', Expire: 'EXPIRE', Convert: 'CONVERT' } as const;
export type LoyaltyKind = (typeof LoyaltyKind)[keyof typeof LoyaltyKind];

/** One change to a customer's points. `key` is unique per tenant, so the same order can never be counted twice. */
@Entity('loyalty_transaction')
@Unique('UQ_LOYALTY_TRANSACTION_KEY', ['tenantId', 'key'])
@Index('IDX_LOYALTY_TRANSACTION_CUSTOMER', ['tenantId', 'customerId', 'createdAt'])
@Index('IDX_LOYALTY_TRANSACTION_ORDER', ['salesOrderId'])
@Check('CHK_LOYALTY_TRANSACTION_KIND', `"kind" IN ('EARN', 'REDEEM', 'REVERSE', 'ADJUST', 'EXPIRE', 'CONVERT')`)
export class LoyaltyTransactionEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  customerId!: string;

  @ManyToOne(() => CustomerEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'customerId', foreignKeyConstraintName: 'FK_LOYALTY_TRANSACTION_CUSTOMER' })
  customer?: CustomerEntity;

  @Column({ type: 'varchar', length: 12 })
  kind!: LoyaltyKind;

  /** Plus for earning, minus for using. */
  @Column({ type: 'int' })
  points!: number;

  @Column({ type: 'int' })
  balanceAfter!: number;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  salesOrderId!: string | null;

  @ManyToOne(() => SalesOrderEntity, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'salesOrderId', foreignKeyConstraintName: 'FK_LOYALTY_TRANSACTION_ORDER' })
  salesOrder?: SalesOrderEntity;

  @Column({ type: 'varchar', length: 80 })
  key!: string;

  @Column({ type: 'varchar', length: 300, nullable: true })
  note!: string | null;

  @Column({ type: 'varchar', length: 40, nullable: true })
  createdBy!: string | null;
}

/** A bonus rule: double points, item bonus, birthday, first purchase or an event bonus (loyalty v2). */
@Entity('loyalty_rule')
@Index('IDX_LOYALTY_RULE_TENANT', ['tenantId', 'active'])
@Check('CHK_LOYALTY_RULE_KIND', `"kind" IN ('MULTIPLIER', 'PRODUCT_BONUS', 'BIRTHDAY', 'FIRST_PURCHASE', 'FIXED_BONUS')`)
export class LoyaltyRuleEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: 60 })
  name!: string;

  @Column({ type: 'varchar', length: 16 })
  kind!: LoyaltyRuleKind;

  @Column({ type: 'boolean', default: true })
  active!: boolean;

  @Column({ type: 'int', nullable: true })
  multiplierBp!: number | null;

  @Column({ type: 'int', nullable: true })
  bonusPoints!: number | null;

  @Column({ type: 'varchar', length: ID_LENGTH, array: true, default: () => "'{}'" })
  productIds!: string[];

  @Column({ type: 'varchar', length: ID_LENGTH, array: true, default: () => "'{}'" })
  categoryIds!: string[];

  @Column({ type: 'varchar', length: ID_LENGTH, array: true, default: () => "'{}'" })
  branchIds!: string[];

  @Column({ type: 'varchar', length: 24, array: true, default: () => "'{}'" })
  tierKeys!: string[];

  @Column({ type: 'date', nullable: true })
  startsOn!: string | null;

  @Column({ type: 'date', nullable: true })
  endsOn!: string | null;

  @Column({ type: 'smallint', array: true, default: () => "'{}'" })
  days!: number[];

  @Column({ type: 'int', nullable: true })
  windowDays!: number | null;

  @Column({ type: 'bigint', transformer: moneyTransformer, default: 0 })
  minSpendMinor!: number;

  @Column({ type: 'int', default: 0 })
  sortOrder!: number;

  @Column({ type: 'timestamptz', nullable: true })
  archivedAt!: Date | null;

  @Column({ type: 'varchar', length: 40, nullable: true })
  updatedBy!: string | null;
}

/**
 * A manual points change waiting for a second person (loyalty v2, 6.6).
 * Nothing touches the balance until it is approved; then one ADJUST line
 * with key adjust:<id> is written, so approving twice changes nothing.
 */
@Entity('loyalty_adjustment')
@Index('IDX_LOYALTY_ADJUSTMENT_STATUS', ['tenantId', 'status', 'createdAt'])
@Check('CHK_LOYALTY_ADJUSTMENT_STATUS', `"status" IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED')`)
@Check('CHK_LOYALTY_ADJUSTMENT_POINTS', `"points" <> 0`)
export class LoyaltyAdjustmentEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  customerId!: string;

  @Column({ type: 'int' })
  points!: number;

  @Column({ type: 'varchar', length: 20, nullable: true })
  reasonCode!: string | null;

  @Column({ type: 'varchar', length: 300 })
  reason!: string;

  @Column({ type: 'varchar', length: 10, default: 'PENDING' })
  status!: 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';

  /** User id of the person who asked. */
  @Column({ type: 'varchar', length: ID_LENGTH })
  requestedBy!: string;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  decidedBy!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  decidedAt!: Date | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  decisionNote!: string | null;
}

/**
 * A reward customers can buy with points (loyalty v2, rewards catalogue).
 * FREE_ITEM: one of productId free (taken off the bill at the till);
 * AMOUNT_OFF: amountMinor off the bill. Archived, never deleted.
 */
@Entity('loyalty_reward')
@Index('IDX_LOYALTY_REWARD_TENANT', ['tenantId', 'active'])
@Check('CHK_LOYALTY_REWARD_KIND', `"kind" IN ('FREE_ITEM', 'AMOUNT_OFF')`)
@Check('CHK_LOYALTY_REWARD_SHAPE', `"pointsCost" >= 1 AND (("kind" = 'FREE_ITEM' AND "productId" IS NOT NULL) OR ("kind" = 'AMOUNT_OFF' AND "amountMinor" > 0))`)
export class LoyaltyRewardEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: 60 })
  name!: string;

  @Column({ type: 'varchar', length: 200, default: '' })
  description!: string;

  @Column({ type: 'varchar', length: 12 })
  kind!: 'FREE_ITEM' | 'AMOUNT_OFF';

  @Column({ type: 'int' })
  pointsCost!: number;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  productId!: string | null;

  @Column({ type: 'bigint', transformer: moneyTransformer, nullable: true })
  amountMinor!: number | null;

  @Column({ type: 'varchar', length: ID_LENGTH, array: true, default: () => "'{}'" })
  branchIds!: string[];

  @Column({ type: 'varchar', length: 24, array: true, default: () => "'{}'" })
  tierKeys!: string[];

  @Column({ type: 'boolean', default: true })
  active!: boolean;

  @Column({ type: 'int', default: 0 })
  sortOrder!: number;

  @Column({ type: 'timestamptz', nullable: true })
  archivedAt!: Date | null;

  @Column({ type: 'varchar', length: 40, nullable: true })
  updatedBy!: string | null;
}

export const LOYALTY_ENTITIES = [LoyaltyProgramEntity, LoyaltyAccountEntity, LoyaltyTransactionEntity, LoyaltyRuleEntity, LoyaltyAdjustmentEntity, LoyaltyRewardEntity];
