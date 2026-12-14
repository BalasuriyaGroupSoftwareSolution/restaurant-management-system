import { Check, Column, Entity, Index } from 'typeorm';
import { ID_LENGTH } from '../base.entity.js';
import { moneyTransformer } from '../catalog/entities/money.transformer.js';
import { TenantOwnedEntity } from '../tenancy/entities/tenant-owned.entity.js';

/** A plan the restaurant sells, for example "20 lunches in 30 days". */
@Entity('meal_plan')
@Index('UQ_MEAL_PLAN_NAME', ['tenantId', 'name'], { unique: true })
@Check('CHK_MEAL_PLAN_NUMBERS', `"meals" > 0 AND "validDays" > 0 AND "priceMinor" >= 0`)
export class MealPlanEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: 80 })
  name!: string;

  @Column({ type: 'varchar', length: 300, nullable: true })
  description!: string | null;

  @Column({ type: 'int' })
  meals!: number;

  @Column({ type: 'int' })
  validDays!: number;

  @Column({ type: 'bigint', transformer: moneyTransformer })
  priceMinor!: number;

  @Column({ type: 'boolean', default: true })
  active!: boolean;
}

/** A customer's plan: what they paid, how many meals, until when. */
@Entity('meal_plan_subscription')
@Index('UQ_MEAL_SUB_NUMBER', ['tenantId', 'number'], { unique: true })
@Index('IDX_MEAL_SUB_PHONE', ['tenantId', 'customerPhone'])
@Check('CHK_MEAL_SUB_STATUS', `"status" IN ('ACTIVE', 'AWAITING_PAYMENT', 'CANCELLED')`)
@Index('UQ_MEAL_SUB_RENEWAL', ['renewalOf'], { unique: true, where: '"renewalOf" IS NOT NULL' })
@Index('IDX_MEAL_SUB_RENEW', ['autoRenew', 'status'])
export class MealPlanSubscriptionEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: 12 })
  number!: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  planId!: string;

  @Column({ type: 'varchar', length: 80 })
  planName!: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId!: string;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  customerId!: string | null;

  @Column({ type: 'varchar', length: 120 })
  customerName!: string;

  @Column({ type: 'varchar', length: 30 })
  customerPhone!: string;

  @Column({ type: 'int' })
  mealsTotal!: number;

  /** Kept equal to the sum of the use rows, updated under a lock. */
  @Column({ type: 'int', default: 0 })
  mealsUsed!: number;

  @Column({ type: 'bigint', transformer: moneyTransformer })
  paidMinor!: number;

  @Column({ type: 'varchar', length: 16 })
  paymentMethod!: 'CASH' | 'CARD' | 'BANK';

  @Column({ type: 'varchar', length: 60, nullable: true })
  paymentReference!: string | null;

  @Column({ type: 'date' })
  startsOn!: string;

  @Column({ type: 'date' })
  endsOn!: string;

  @Column({ type: 'varchar', length: 16, default: 'ACTIVE' })
  status!: 'ACTIVE' | 'AWAITING_PAYMENT' | 'CANCELLED';

  /** Renews by itself: the next period is set up a few days before this one ends or once the meals are used. */
  @Column({ type: 'boolean', default: false })
  autoRenew!: boolean;

  /** The plan this one renews. */
  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  renewalOf!: string | null;

  /** What is to be collected for a renewal waiting for payment. */
  @Column({ type: 'bigint', transformer: moneyTransformer, default: 0 })
  dueMinor!: number;

  @Column({ type: 'varchar', length: 300, nullable: true })
  cancelReason!: string | null;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  createdBy!: string | null;
}

/**
 * A meal taken (meals > 0) or a mistake put right (meals < 0, with the
 * row it reverses). Rows are never changed or deleted.
 */
@Entity('meal_plan_use')
@Index('IDX_MEAL_USE_SUB', ['tenantId', 'subscriptionId', 'createdAt'])
@Check('CHK_MEAL_USE_MEALS', `"meals" <> 0`)
export class MealPlanUseEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  subscriptionId!: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId!: string;

  @Column({ type: 'int' })
  meals!: number;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  reverses!: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  note!: string | null;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  createdBy!: string | null;
}

export const MEAL_PLAN_ENTITIES = [MealPlanEntity, MealPlanSubscriptionEntity, MealPlanUseEntity];
