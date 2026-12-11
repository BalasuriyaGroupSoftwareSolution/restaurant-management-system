import { Column, Entity, Index } from 'typeorm';
import { ID_LENGTH } from '../../base.entity.js';
import { TenantOwnedEntity } from '../../tenancy/entities/tenant-owned.entity.js';
import { moneyTransformer } from '../../catalog/entities/money.transformer.js';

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
@Index('UQ_LOYALTY_PROGRAM_TENANT', ['tenantId'], { unique: true })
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

  @Column({ type: 'varchar', length: 40, nullable: true })
  updatedBy!: string | null;
}

/** A customer's points. Changed only through loyalty_transaction. */
@Entity('loyalty_account')
@Index('UQ_LOYALTY_ACCOUNT_CUSTOMER', ['customerId'], { unique: true })
export class LoyaltyAccountEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  customerId!: string;

  @Column({ type: 'int', default: 0 })
  points!: number;

  @Column({ type: 'int', default: 0 })
  lifetimeEarned!: number;

  @Column({ type: 'int', default: 0 })
  lifetimeRedeemed!: number;

  @Column({ type: 'varchar', length: 24, nullable: true })
  tier!: string | null;
}

export const LoyaltyKind = { Earn: 'EARN', Redeem: 'REDEEM', Reverse: 'REVERSE', Adjust: 'ADJUST' } as const;
export type LoyaltyKind = (typeof LoyaltyKind)[keyof typeof LoyaltyKind];

/** One change to a customer's points. `key` is unique per tenant, so the same order can never be counted twice. */
@Entity('loyalty_transaction')
@Index('UQ_LOYALTY_TRANSACTION_KEY', ['tenantId', 'key'], { unique: true })
export class LoyaltyTransactionEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  customerId!: string;

  @Column({ type: 'varchar', length: 12 })
  kind!: LoyaltyKind;

  /** Plus for earning, minus for using. */
  @Column({ type: 'int' })
  points!: number;

  @Column({ type: 'int' })
  balanceAfter!: number;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  salesOrderId!: string | null;

  @Column({ type: 'varchar', length: 80 })
  key!: string;

  @Column({ type: 'varchar', length: 300, nullable: true })
  note!: string | null;

  @Column({ type: 'varchar', length: 40, nullable: true })
  createdBy!: string | null;
}

export const LOYALTY_ENTITIES = [LoyaltyProgramEntity, LoyaltyAccountEntity, LoyaltyTransactionEntity];
