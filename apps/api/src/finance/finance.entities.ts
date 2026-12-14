import { Check, Column, Entity, Index } from 'typeorm';
import { ID_LENGTH } from '../base.entity.js';
import { moneyTransformer } from '../catalog/entities/money.transformer.js';
import { TenantOwnedEntity } from '../tenancy/entities/tenant-owned.entity.js';

/** What money was spent on (rent, gas, repairs...). Archived, never deleted. */
@Entity('expense_category')
@Index('UQ_EXPENSE_CATEGORY_NAME', ['tenantId', 'name'], { unique: true })
export class ExpenseCategoryEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: 60 })
  name!: string;

  @Column({ type: 'timestamptz', nullable: true })
  archivedAt!: Date | null;
}

/**
 * The branch cash book: money spent (EXPENSE) and petty cash put in
 * (TOP_UP). Append-only: a mistake is voided with a reason, and the row
 * stays.
 */
@Entity('expense')
@Index('IDX_EXPENSE_BRANCH_DATE', ['tenantId', 'branchId', 'date'])
@Check('CHK_EXPENSE_AMOUNT', `"amountMinor" > 0`)
@Check('CHK_EXPENSE_KIND', `"kind" IN ('EXPENSE', 'TOP_UP')`)
@Check('CHK_EXPENSE_METHOD', `"method" IN ('PETTY_CASH', 'BANK', 'CARD')`)
@Check('CHK_EXPENSE_CATEGORY', `"kind" = 'TOP_UP' OR "categoryId" IS NOT NULL`)
export class ExpenseEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId!: string;

  @Column({ type: 'varchar', length: 8 })
  kind!: 'EXPENSE' | 'TOP_UP';

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  categoryId!: string | null;

  @Column({ type: 'date' })
  date!: string;

  @Column({ type: 'bigint', transformer: moneyTransformer })
  amountMinor!: number;

  /** Where the money came from. A top-up comes from the bank (or the till) into petty cash. */
  @Column({ type: 'varchar', length: 12 })
  method!: 'PETTY_CASH' | 'BANK' | 'CARD';

  @Column({ type: 'varchar', length: 100, nullable: true })
  payee!: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  note!: string | null;

  @Column({ type: 'varchar', length: ID_LENGTH })
  createdBy!: string;

  @Column({ type: 'timestamptz', nullable: true })
  voidedAt!: Date | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  voidReason!: string | null;
}

/**
 * Money the card company paid into the bank for a day's card sales, so the
 * owner can see what was short (fees, missing batches).
 */
@Entity('payment_settlement')
@Index('IDX_SETTLEMENT_BRANCH_DATE', ['tenantId', 'branchId', 'salesDate'])
@Check('CHK_SETTLEMENT_AMOUNTS', `"amountMinor" >= 0 AND "feeMinor" >= 0`)
export class PaymentSettlementEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId!: string;

  /** The trading day the card sales were made. */
  @Column({ type: 'date' })
  salesDate!: string;

  @Column({ type: 'date' })
  receivedOn!: string;

  @Column({ type: 'varchar', length: 60 })
  provider!: string;

  /** Paid into the bank, after fees. */
  @Column({ type: 'bigint', transformer: moneyTransformer })
  amountMinor!: number;

  @Column({ type: 'bigint', default: 0, transformer: moneyTransformer })
  feeMinor!: number;

  @Column({ type: 'varchar', length: 100, nullable: true })
  reference!: string | null;

  @Column({ type: 'varchar', length: ID_LENGTH })
  createdBy!: string;

  @Column({ type: 'timestamptz', nullable: true })
  voidedAt!: Date | null;
}

export const FINANCE_ENTITIES = [ExpenseCategoryEntity, ExpenseEntity, PaymentSettlementEntity];
