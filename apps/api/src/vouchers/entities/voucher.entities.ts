import { Check, Column, Entity, Index, JoinColumn, ManyToOne, Unique } from 'typeorm';
import { ID_LENGTH } from '../../base.entity.js';
import { moneyTransformer } from '../../catalog/entities/money.transformer.js';
import { TenantOwnedEntity } from '../../tenancy/entities/tenant-owned.entity.js';
import { CustomerEntity } from '../../tenancy/entities/customer.entity.js';
import { SalesOrderEntity } from '../../sync/entities/sales-order.entity.js';
import { PromotionEntity } from '../../promotions/entities/promotion.entity.js';

/*
 * Vouchers and corporate benefits (voucher work, stages 3 to 12). One file so
 * the relations between vouchers and corporate agreements need no circular
 * imports. Money is bigint minor units. Nothing with money in it is ever
 * deleted: rows are cancelled, voided or archived.
 */

/* --------------------------------- corporate --------------------------------- */

/** A company the restaurant has a meal-benefit arrangement with. */
@Entity('corporate_account')
@Unique('UQ_CORPORATE_ACCOUNT_NAME', ['tenantId', 'name'])
@Check('CHK_CORPORATE_ACCOUNT_STATUS', `"status" IN ('ACTIVE', 'INACTIVE')`)
export class CorporateAccountEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: 160 })
  name!: string;

  @Column({ type: 'varchar', length: 120, nullable: true })
  contactName!: string | null;

  @Column({ type: 'varchar', length: 160, nullable: true })
  email!: string | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  phone!: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  address!: string | null;

  /** The company's tax number, for invoices. */
  @Column({ type: 'varchar', length: 20, nullable: true })
  tin!: string | null;

  @Column({ type: 'varchar', length: 10, default: 'ACTIVE' })
  status!: 'ACTIVE' | 'INACTIVE';

  /** Postpaid: most the company may owe. Null: no limit. */
  @Column({ type: 'bigint', nullable: true, transformer: moneyTransformer })
  creditLimitMinor!: number | null;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  notes!: string | null;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  createdBy!: string | null;
}

/**
 * A commercial arrangement with a company. The money rules are settings the
 * restaurant reviews (rulesReviewedBy/At); DineFlow does not decide tax or
 * accounting treatment for the restaurant.
 */
@Entity('corporate_agreement')
@Index('IDX_CORPORATE_AGREEMENT_ACCOUNT', ['tenantId', 'accountId'])
@Check('CHK_CORPORATE_AGREEMENT_MODEL', `"model" IN ('PREPAID', 'POSTPAID', 'MONTHLY_ALLOWANCE', 'EMPLOYEE_ALLOCATION')`)
@Check('CHK_CORPORATE_AGREEMENT_STATUS', `"status" IN ('DRAFT', 'ACTIVE', 'SUSPENDED', 'ENDED')`)
@Check('CHK_CORPORATE_AGREEMENT_BASIS', `"billingBasis" IN ('REDEEMED_AMOUNT', 'FACE_VALUE')`)
@Check('CHK_CORPORATE_AGREEMENT_UNUSED', `"unusedValuePolicy" IN ('KEEP_LIABILITY', 'REFUND_COMPANY', 'RELEASE_TO_INCOME')`)
export class CorporateAgreementEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  accountId!: string;

  @ManyToOne(() => CorporateAccountEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'accountId', foreignKeyConstraintName: 'FK_CORPORATE_AGREEMENT_ACCOUNT' })
  account?: CorporateAccountEntity;

  @Column({ type: 'varchar', length: 120 })
  name!: string;

  @Column({ type: 'varchar', length: 20 })
  model!: 'PREPAID' | 'POSTPAID' | 'MONTHLY_ALLOWANCE' | 'EMPLOYEE_ALLOCATION';

  @Column({ type: 'varchar', length: 10, default: 'DRAFT' })
  status!: 'DRAFT' | 'ACTIVE' | 'SUSPENDED' | 'ENDED';

  @Column({ type: 'date', nullable: true })
  startsOn!: string | null;

  @Column({ type: 'date', nullable: true })
  endsOn!: string | null;

  /** Empty: every branch. */
  @Column({ type: 'varchar', length: ID_LENGTH, array: true, default: () => "'{}'" })
  branchIds!: string[];

  /** What the company is billed for: the amount actually used (default) or the vouchers' face value. */
  @Column({ type: 'varchar', length: 16, default: 'REDEEMED_AMOUNT' })
  billingBasis!: 'REDEEMED_AMOUNT' | 'FACE_VALUE';

  @Column({ type: 'int', default: 30 })
  paymentTermsDays!: number;

  /** What happens to prepaid value nobody used by the end: kept as a liability until the restaurant decides (default). */
  @Column({ type: 'varchar', length: 20, default: 'KEEP_LIABILITY' })
  unusedValuePolicy!: 'KEEP_LIABILITY' | 'REFUND_COMPANY' | 'RELEASE_TO_INCOME';

  /** Monthly allowance per employee (MONTHLY_ALLOWANCE). */
  @Column({ type: 'bigint', nullable: true, transformer: moneyTransformer })
  allowanceMinor!: number | null;

  /** Unused allowance moves to next month. Default: no. */
  @Column({ type: 'boolean', default: false })
  allowanceCarryOver!: boolean;

  /** Most a company may owe (POSTPAID). Null: the account's limit, or none. */
  @Column({ type: 'bigint', nullable: true, transformer: moneyTransformer })
  creditLimitMinor!: number | null;

  /** The restaurant's own note on how this agreement is treated for tax and accounts. */
  @Column({ type: 'varchar', length: 1000, nullable: true })
  accountingNote!: string | null;

  /** Who confirmed the money rules, and when. Changing a rule clears it. */
  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  rulesReviewedBy!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  rulesReviewedAt!: Date | null;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  createdBy!: string | null;
}

/** Money between the restaurant and a company outside settlements: prepayments, refunds, adjustments. */
@Entity('corporate_transaction')
@Index('IDX_CORPORATE_TRANSACTION_AGREEMENT', ['tenantId', 'agreementId', 'occurredOn'])
@Check('CHK_CORPORATE_TRANSACTION_TYPE', `"type" IN ('DEPOSIT', 'REFUND', 'PAYMENT', 'ADJUSTMENT', 'RELEASE')`)
export class CorporateTransactionEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  agreementId!: string;

  @ManyToOne(() => CorporateAgreementEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'agreementId', foreignKeyConstraintName: 'FK_CORPORATE_TRANSACTION_AGREEMENT' })
  agreement?: CorporateAgreementEntity;

  /** DEPOSIT: prepaid money received. REFUND: money given back. PAYMENT: a settlement paid. RELEASE: unused prepaid value released by the restaurant. */
  @Column({ type: 'varchar', length: 12 })
  type!: 'DEPOSIT' | 'REFUND' | 'PAYMENT' | 'ADJUSTMENT' | 'RELEASE';

  /** Positive = money in / value released; negative = money out. */
  @Column({ type: 'bigint', transformer: moneyTransformer })
  amountMinor!: number;

  @Column({ type: 'date' })
  occurredOn!: string;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  settlementId!: string | null;

  @Column({ type: 'varchar', length: 80, nullable: true })
  reference!: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  note!: string | null;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  createdBy!: string | null;
}

/** An employee of a company, for allowances and allocations. */
@Entity('corporate_employee')
@Unique('UQ_CORPORATE_EMPLOYEE_REF', ['tenantId', 'accountId', 'employeeRef'])
@Check('CHK_CORPORATE_EMPLOYEE_STATUS', `"status" IN ('ACTIVE', 'INACTIVE')`)
export class CorporateEmployeeEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  accountId!: string;

  @ManyToOne(() => CorporateAccountEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'accountId', foreignKeyConstraintName: 'FK_CORPORATE_EMPLOYEE_ACCOUNT' })
  account?: CorporateAccountEntity;

  /** The company's own employee number. */
  @Column({ type: 'varchar', length: 40 })
  employeeRef!: string;

  @Column({ type: 'varchar', length: 120 })
  name!: string;

  @Column({ type: 'varchar', length: 30, nullable: true })
  phone!: string | null;

  @Column({ type: 'varchar', length: 160, nullable: true })
  email!: string | null;

  @Column({ type: 'varchar', length: 10, default: 'ACTIVE' })
  status!: 'ACTIVE' | 'INACTIVE';

  /** Personal details removed on request; amounts stay. */
  @Column({ type: 'timestamptz', nullable: true })
  erasedAt!: Date | null;
}

/* ---------------------------------- vouchers --------------------------------- */

/**
 * One voucher campaign. Every voucher belongs to one. `kind` decides how a
 * voucher affects the bill: DISCOUNT through the promotion engine (its
 * promotion has unique codes), STORED_VALUE as a VOUCHER payment with a balance.
 */
@Entity('voucher_campaign')
@Index('IDX_VOUCHER_CAMPAIGN_STATUS', ['tenantId', 'status'])
@Check('CHK_VOUCHER_CAMPAIGN_KIND', `"kind" IN ('DISCOUNT', 'STORED_VALUE')`)
@Check('CHK_VOUCHER_CAMPAIGN_PURPOSE', `"purpose" IN ('GENERAL', 'GIFT', 'PROMOTION', 'CORPORATE', 'EMPLOYEE')`)
@Check('CHK_VOUCHER_CAMPAIGN_STATUS', `"status" IN ('DRAFT', 'ACTIVE', 'PAUSED', 'ENDED')`)
@Check('CHK_VOUCHER_CAMPAIGN_FUNDING', `"funding" IN ('FREE', 'PREPAID', 'POSTPAID')`)
@Check('CHK_VOUCHER_CAMPAIGN_OFFLINE', `"offlinePolicy" IN ('ONLINE_ONLY', 'TERMINAL_LOCKED', 'LIMITED', 'TRUST')`)
@Check('CHK_VOUCHER_CAMPAIGN_TAX', `"taxTiming" IN ('REDEMPTION', 'SALE')`)
@Check('CHK_VOUCHER_CAMPAIGN_MONEY', `"minBillMinor" >= 0 AND "offlineLimitMinor" >= 0 AND ("faceValueMinor" IS NULL OR "faceValueMinor" > 0) AND ("maxPerVisitMinor" IS NULL OR "maxPerVisitMinor" > 0) AND ("maxUses" IS NULL OR "maxUses" >= 1)`)
export class VoucherCampaignEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: 120 })
  name!: string;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  description!: string | null;

  @Column({ type: 'varchar', length: 14 })
  kind!: 'DISCOUNT' | 'STORED_VALUE';

  @Column({ type: 'varchar', length: 10, default: 'GENERAL' })
  purpose!: 'GENERAL' | 'GIFT' | 'PROMOTION' | 'CORPORATE' | 'EMPLOYEE';

  @Column({ type: 'varchar', length: 8, default: 'DRAFT' })
  status!: 'DRAFT' | 'ACTIVE' | 'PAUSED' | 'ENDED';

  /** FREE: a cost to the restaurant. PREPAID: paid for in advance (liability). POSTPAID: billed to a company later. */
  @Column({ type: 'varchar', length: 8, default: 'FREE' })
  funding!: 'FREE' | 'PREPAID' | 'POSTPAID';

  /** DISCOUNT campaigns: the promotion (with unique codes) that does the maths. */
  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  promotionId!: string | null;

  @ManyToOne(() => PromotionEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'promotionId', foreignKeyConstraintName: 'FK_VOUCHER_CAMPAIGN_PROMOTION' })
  promotion?: PromotionEntity;

  /** Corporate campaigns: the agreement. */
  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  agreementId!: string | null;

  @ManyToOne(() => CorporateAgreementEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'agreementId', foreignKeyConstraintName: 'FK_VOUCHER_CAMPAIGN_AGREEMENT' })
  agreement?: CorporateAgreementEntity;

  /** STORED_VALUE: value of each voucher unless set when issued. */
  @Column({ type: 'bigint', nullable: true, transformer: moneyTransformer })
  faceValueMinor!: number | null;

  @Column({ type: 'char', length: 3, default: 'LKR' })
  currencyCode!: string;

  /** Empty: every branch. */
  @Column({ type: 'varchar', length: ID_LENGTH, array: true, default: () => "'{}'" })
  branchIds!: string[];

  /** STORED_VALUE: only these items may be paid for. Empty: all. */
  @Column({ type: 'varchar', length: ID_LENGTH, array: true, default: () => "'{}'" })
  productIds!: string[];

  @Column({ type: 'varchar', length: ID_LENGTH, array: true, default: () => "'{}'" })
  categoryIds!: string[];

  @Column({ type: 'bigint', default: 0, transformer: moneyTransformer })
  minBillMinor!: number;

  @Column({ type: 'bigint', nullable: true, transformer: moneyTransformer })
  maxPerVisitMinor!: number | null;

  /** STORED_VALUE: the rest stays on the voucher (true) or is lost after the first use (false). */
  @Column({ type: 'boolean', default: true })
  partialUse!: boolean;

  /** Uses per voucher. Null: until the balance runs out (STORED_VALUE). */
  @Column({ type: 'int', nullable: true })
  maxUses!: number | null;

  @Column({ type: 'date', nullable: true })
  startsOn!: string | null;

  @Column({ type: 'date', nullable: true })
  expiresOn!: string | null;

  @Column({ type: 'varchar', length: 16, default: 'LIMITED' })
  offlinePolicy!: 'ONLINE_ONLY' | 'TERMINAL_LOCKED' | 'LIMITED' | 'TRUST';

  /** LIMITED: most one till may take from a voucher while offline. */
  @Column({ type: 'bigint', default: 0, transformer: moneyTransformer })
  offlineLimitMinor!: number;

  /** STORED_VALUE: when the restaurant treats VAT as due. A setting for the restaurant's adviser, not advice. */
  @Column({ type: 'varchar', length: 10, default: 'REDEMPTION' })
  taxTiming!: 'REDEMPTION' | 'SALE';

  /** A refund gives the amount back to the voucher. */
  @Column({ type: 'boolean', default: true })
  reverseOnRefund!: boolean;

  /** Start of every code in this campaign, e.g. NY27. */
  @Column({ type: 'varchar', length: 8, nullable: true })
  codePrefix!: string | null;

  /** Tills may sell vouchers of this campaign (paid gift vouchers only, online). */
  @Column({ type: 'boolean', default: false })
  tillSale!: boolean;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  createdBy!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  archivedAt!: Date | null;
}

/** One bulk generation run. Big runs are made by a background job. */
@Entity('voucher_batch')
@Index('IDX_VOUCHER_BATCH_CAMPAIGN', ['tenantId', 'campaignId'])
@Check('CHK_VOUCHER_BATCH_STATUS', `"status" IN ('QUEUED', 'RUNNING', 'DONE', 'FAILED')`)
@Check('CHK_VOUCHER_BATCH_COUNT', `"count" >= 1 AND "generated" >= 0 AND "generated" <= "count"`)
export class VoucherBatchEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  campaignId!: string;

  @ManyToOne(() => VoucherCampaignEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'campaignId', foreignKeyConstraintName: 'FK_VOUCHER_BATCH_CAMPAIGN' })
  campaign?: VoucherCampaignEntity;

  @Column({ type: 'int' })
  count!: number;

  @Column({ type: 'int', default: 0 })
  generated!: number;

  @Column({ type: 'varchar', length: 8, default: 'QUEUED' })
  status!: 'QUEUED' | 'RUNNING' | 'DONE' | 'FAILED';

  @Column({ type: 'bigint', nullable: true, transformer: moneyTransformer })
  valueMinor!: number | null;

  @Column({ type: 'date', nullable: true })
  expiresOn!: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  label!: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  error!: string | null;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  requestedBy!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  finishedAt!: Date | null;
}

/** One voucher. A balance changes only through voucher_ledger, with the row locked. */
@Entity('voucher')
@Unique('UQ_VOUCHER_CODE', ['tenantId', 'code'])
@Unique('UQ_VOUCHER_CODE_HASH', ['tenantId', 'codeHash'])
@Index('IDX_VOUCHER_CAMPAIGN', ['tenantId', 'campaignId', 'status'])
@Index('IDX_VOUCHER_CUSTOMER', ['tenantId', 'customerId'])
@Index('IDX_VOUCHER_EMPLOYEE', ['tenantId', 'employeeId'])
@Check('CHK_VOUCHER_CODE', `"code" ~ '^[A-Z0-9-]{13,32}$'`)
@Check('CHK_VOUCHER_STATUS', `"status" IN ('ACTIVE', 'REDEEMED', 'CANCELLED', 'EXPIRED')`)
@Check('CHK_VOUCHER_BALANCE', `"balanceMinor" >= 0 AND "initialMinor" >= 0 AND "balanceMinor" <= "initialMinor" AND "usesCount" >= 0`)
export class VoucherEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  campaignId!: string;

  @ManyToOne(() => VoucherCampaignEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'campaignId', foreignKeyConstraintName: 'FK_VOUCHER_CAMPAIGN' })
  campaign?: VoucherCampaignEntity;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  batchId!: string | null;

  @ManyToOne(() => VoucherBatchEntity, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'batchId', foreignKeyConstraintName: 'FK_VOUCHER_BATCH' })
  batch?: VoucherBatchEntity;

  /** Canonical code (voucher-core), e.g. NY27-K7QM3XRT9PWAC. */
  @Column({ type: 'varchar', length: 32 })
  code!: string;

  /** HMAC-SHA256 of the code: what tills keep in their cache instead of the code. */
  @Column({ type: 'char', length: 64 })
  codeHash!: string;

  @Column({ type: 'varchar', length: 10, default: 'ACTIVE' })
  status!: 'ACTIVE' | 'REDEEMED' | 'CANCELLED' | 'EXPIRED';

  /** STORED_VALUE: value when issued. DISCOUNT: 0. */
  @Column({ type: 'bigint', default: 0, transformer: moneyTransformer })
  initialMinor!: number;

  @Column({ type: 'bigint', default: 0, transformer: moneyTransformer })
  balanceMinor!: number;

  @Column({ type: 'int', default: 0 })
  usesCount!: number;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  customerId!: string | null;

  @ManyToOne(() => CustomerEntity, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'customerId', foreignKeyConstraintName: 'FK_VOUCHER_CUSTOMER' })
  customer?: CustomerEntity;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  employeeId!: string | null;

  @ManyToOne(() => CorporateEmployeeEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'employeeId', foreignKeyConstraintName: 'FK_VOUCHER_EMPLOYEE' })
  employee?: CorporateEmployeeEntity;

  /** TERMINAL_LOCKED: the only till that may take it. */
  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  lockedTerminalId!: string | null;

  /** Overrides the campaign's dates when set. */
  @Column({ type: 'date', nullable: true })
  startsOn!: string | null;

  @Column({ type: 'date', nullable: true })
  expiresOn!: string | null;

  /** Who it was given to (free text, e.g. a gift buyer's name). */
  @Column({ type: 'varchar', length: 120, nullable: true })
  issuedTo!: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  note!: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  cancelReason!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  cancelledAt!: Date | null;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  createdBy!: string | null;
}

/** Every change to a voucher, with the balance after it. `key` makes each change happen once. */
@Entity('voucher_ledger')
@Unique('UQ_VOUCHER_LEDGER_KEY', ['tenantId', 'key'])
@Index('IDX_VOUCHER_LEDGER_VOUCHER', ['tenantId', 'voucherId', 'occurredAt'])
@Check('CHK_VOUCHER_LEDGER_TYPE', `"type" IN ('ISSUE', 'REDEEM', 'REVERSE', 'ADJUST', 'EXPIRE', 'CANCEL', 'FORFEIT', 'CONVERT')`)
export class VoucherLedgerEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  voucherId!: string;

  @ManyToOne(() => VoucherEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'voucherId', foreignKeyConstraintName: 'FK_VOUCHER_LEDGER_VOUCHER' })
  voucher?: VoucherEntity;

  @Column({ type: 'varchar', length: 8 })
  /** CONVERT: balance turned into loyalty points (loyalty v2). */
  type!: 'ISSUE' | 'REDEEM' | 'REVERSE' | 'ADJUST' | 'EXPIRE' | 'CANCEL' | 'FORFEIT' | 'CONVERT';

  /** Signed: + adds to the balance, - takes from it. */
  @Column({ type: 'bigint', transformer: moneyTransformer })
  amountMinor!: number;

  @Column({ type: 'bigint', transformer: moneyTransformer })
  balanceAfterMinor!: number;

  /** e.g. issue:<voucherId>, order:<salesOrderId>:<paymentId>, reverse:<salesOrderId>:<paymentId>. */
  @Column({ type: 'varchar', length: 120 })
  key!: string;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  salesOrderId!: string | null;

  @ManyToOne(() => SalesOrderEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'salesOrderId', foreignKeyConstraintName: 'FK_VOUCHER_LEDGER_ORDER' })
  salesOrder?: SalesOrderEntity;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  branchId!: string | null;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  terminalId!: string | null;

  /** Staff member (back office or till). */
  @Column({ type: 'varchar', length: 40, nullable: true })
  actor!: string | null;

  /** When it really happened (till time for sales). */
  @Column({ type: 'timestamptz' })
  occurredAt!: Date;

  @Column({ type: 'varchar', length: 300, nullable: true })
  reason!: string | null;
}

/** A voucher used on an order. Conflicts between offline tills are flagged here. */
@Entity('voucher_redemption')
@Unique('UQ_VOUCHER_REDEMPTION_PAYMENT', ['tenantId', 'salesOrderId', 'paymentId'])
@Index('IDX_VOUCHER_REDEMPTION_VOUCHER', ['tenantId', 'voucherId', 'redeemedAt'])
@Index('IDX_VOUCHER_REDEMPTION_TIME', ['tenantId', 'redeemedAt'])
@Index('IDX_VOUCHER_REDEMPTION_STATUS', ['tenantId', 'status'])
@Check('CHK_VOUCHER_REDEMPTION_STATUS', `"status" IN ('VALID', 'FLAGGED', 'REVERSED')`)
@Check('CHK_VOUCHER_REDEMPTION_MODE', `"mode" IN ('ONLINE', 'OFFLINE')`)
export class VoucherRedemptionEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  voucherId!: string;

  @ManyToOne(() => VoucherEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'voucherId', foreignKeyConstraintName: 'FK_VOUCHER_REDEMPTION_VOUCHER' })
  voucher?: VoucherEntity;

  /** Denormalised for reports. */
  @Column({ type: 'varchar', length: ID_LENGTH })
  campaignId!: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  salesOrderId!: string;

  @ManyToOne(() => SalesOrderEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'salesOrderId', foreignKeyConstraintName: 'FK_VOUCHER_REDEMPTION_ORDER' })
  salesOrder?: SalesOrderEntity;

  /** The till's payment id (STORED_VALUE) or "discount" (DISCOUNT vouchers). */
  @Column({ type: 'varchar', length: 40 })
  paymentId!: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId!: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  terminalId!: string;

  @Column({ type: 'varchar', length: 40, nullable: true })
  staffMemberId!: string | null;

  /** What the till took. */
  @Column({ type: 'bigint', transformer: moneyTransformer })
  appliedMinor!: number;

  /** Covered by the balance. */
  @Column({ type: 'bigint', default: 0, transformer: moneyTransformer })
  coveredMinor!: number;

  /** Taken offline beyond what the balance allowed. */
  @Column({ type: 'bigint', default: 0, transformer: moneyTransformer })
  overdrawnMinor!: number;

  /** Till time. */
  @Column({ type: 'timestamptz' })
  redeemedAt!: Date;

  @Column({ type: 'varchar', length: 8 })
  mode!: 'ONLINE' | 'OFFLINE';

  @Column({ type: 'varchar', length: 8, default: 'VALID' })
  status!: 'VALID' | 'FLAGGED' | 'REVERSED';

  @Column({ type: 'varchar', length: 40, nullable: true })
  flagReason!: string | null;

  /** A manager who let a restriction be overridden on the till (manager PIN), and why. */
  @Column({ type: 'varchar', length: 40, nullable: true })
  overrideBy!: string | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  overrideReason!: string | null;

  /** How a manager settled a flagged one: ABSORBED, BILL_COMPANY, STAFF_FOLLOW_UP. */
  @Column({ type: 'varchar', length: 20, nullable: true })
  resolution!: string | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  resolutionNote!: string | null;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  resolvedBy!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  resolvedAt!: Date | null;

  /** Billed in this settlement. */
  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  settlementId!: string | null;
}

/** An online hold on a voucher while the cashier finishes the bill. */
@Entity('voucher_reservation')
@Unique('UQ_VOUCHER_RESERVATION_KEY', ['tenantId', 'idempotencyKey'])
@Index('IDX_VOUCHER_RESERVATION_VOUCHER', ['tenantId', 'voucherId', 'status'])
@Check('CHK_VOUCHER_RESERVATION_STATUS', `"status" IN ('HELD', 'CONSUMED', 'RELEASED')`)
export class VoucherReservationEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  voucherId!: string;

  @ManyToOne(() => VoucherEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'voucherId', foreignKeyConstraintName: 'FK_VOUCHER_RESERVATION_VOUCHER' })
  voucher?: VoucherEntity;

  @Column({ type: 'varchar', length: 80 })
  idempotencyKey!: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  terminalId!: string;

  /** The till's order id (uuid). */
  @Column({ type: 'varchar', length: 40 })
  posOrderId!: string;

  @Column({ type: 'bigint', transformer: moneyTransformer })
  amountMinor!: number;

  @Column({ type: 'varchar', length: 8, default: 'HELD' })
  status!: 'HELD' | 'CONSUMED' | 'RELEASED';

  @Column({ type: 'timestamptz' })
  expiresAt!: Date;
}

/**
 * A gift voucher sold on a till. The money taken is owed to the customer
 * (a liability), not a sale; the voucher's ISSUE ledger line has the value.
 * posSaleId is the till's own id, so the till can send a sale again safely.
 */
@Entity('voucher_sale')
@Unique('UQ_VOUCHER_SALE_POS', ['tenantId', 'posSaleId'])
@Index('IDX_VOUCHER_SALE_TIME', ['tenantId', 'soldAt'])
@Check('CHK_VOUCHER_SALE_METHOD', `"method" IN ('CASH', 'CARD')`)
@Check('CHK_VOUCHER_SALE_STATUS', `"status" IN ('VALID', 'VOIDED')`)
export class VoucherSaleEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: 40 })
  posSaleId!: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  campaignId!: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  voucherId!: string;

  @ManyToOne(() => VoucherEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'voucherId', foreignKeyConstraintName: 'FK_VOUCHER_SALE_VOUCHER' })
  voucher?: VoucherEntity;

  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId!: string;

  @Column({ type: 'varchar', length: ID_LENGTH })
  terminalId!: string;

  /** The till's staff id of the cashier. */
  @Column({ type: 'varchar', length: 40, nullable: true })
  staffMemberId!: string | null;

  /** The till's shift id. */
  @Column({ type: 'varchar', length: 40, nullable: true })
  shiftId!: string | null;

  @Column({ type: 'varchar', length: 8 })
  method!: 'CASH' | 'CARD';

  @Column({ type: 'bigint', transformer: moneyTransformer })
  amountMinor!: number;

  /** Till time. */
  @Column({ type: 'timestamptz' })
  soldAt!: Date;

  @Column({ type: 'varchar', length: 8, default: 'VALID' })
  status!: 'VALID' | 'VOIDED';

  @Column({ type: 'timestamptz', nullable: true })
  voidedAt!: Date | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  voidReason!: string | null;
}

/** Monthly allowance or individual allocation for an employee. */
@Entity('corporate_allocation')
@Unique('UQ_CORPORATE_ALLOCATION_PERIOD', ['tenantId', 'agreementId', 'employeeId', 'period'])
@Check('CHK_CORPORATE_ALLOCATION_STATUS', `"status" IN ('ACTIVE', 'CANCELLED')`)
export class CorporateAllocationEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  agreementId!: string;

  @ManyToOne(() => CorporateAgreementEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'agreementId', foreignKeyConstraintName: 'FK_CORPORATE_ALLOCATION_AGREEMENT' })
  agreement?: CorporateAgreementEntity;

  @Column({ type: 'varchar', length: ID_LENGTH })
  employeeId!: string;

  @ManyToOne(() => CorporateEmployeeEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'employeeId', foreignKeyConstraintName: 'FK_CORPORATE_ALLOCATION_EMPLOYEE' })
  employee?: CorporateEmployeeEntity;

  /** YYYY-MM for a monthly allowance; ONCE-<id> for an individual allocation. */
  @Column({ type: 'varchar', length: 20 })
  period!: string;

  @Column({ type: 'bigint', transformer: moneyTransformer })
  amountMinor!: number;

  /** Of which carried over from last month. */
  @Column({ type: 'bigint', default: 0, transformer: moneyTransformer })
  carriedMinor!: number;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  voucherId!: string | null;

  @ManyToOne(() => VoucherEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'voucherId', foreignKeyConstraintName: 'FK_CORPORATE_ALLOCATION_VOUCHER' })
  voucher?: VoucherEntity;

  @Column({ type: 'varchar', length: 10, default: 'ACTIVE' })
  status!: 'ACTIVE' | 'CANCELLED';

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  createdBy!: string | null;
}

/** A statement to a company: postpaid bill, or prepaid draw-down report. Frozen once issued. */
@Entity('corporate_settlement')
@Unique('UQ_CORPORATE_SETTLEMENT_NUMBER', ['tenantId', 'number'])
@Index('IDX_CORPORATE_SETTLEMENT_AGREEMENT', ['tenantId', 'agreementId'])
@Check('CHK_CORPORATE_SETTLEMENT_STATUS', `"status" IN ('DRAFT', 'ISSUED', 'PAID', 'VOID')`)
export class CorporateSettlementEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  agreementId!: string;

  @ManyToOne(() => CorporateAgreementEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'agreementId', foreignKeyConstraintName: 'FK_CORPORATE_SETTLEMENT_AGREEMENT' })
  agreement?: CorporateAgreementEntity;

  /** e.g. CS-2027-0001. */
  @Column({ type: 'varchar', length: 30 })
  number!: string;

  @Column({ type: 'date' })
  periodFrom!: string;

  @Column({ type: 'date' })
  periodTo!: string;

  @Column({ type: 'varchar', length: 8, default: 'DRAFT' })
  status!: 'DRAFT' | 'ISSUED' | 'PAID' | 'VOID';

  @Column({ type: 'int', default: 0 })
  redemptions!: number;

  /** What employees actually used. */
  @Column({ type: 'bigint', default: 0, transformer: moneyTransformer })
  redeemedMinor!: number;

  /** Face value of the vouchers used. */
  @Column({ type: 'bigint', default: 0, transformer: moneyTransformer })
  faceValueMinor!: number;

  /** What the company is billed (by the agreement's billing basis). */
  @Column({ type: 'bigint', default: 0, transformer: moneyTransformer })
  billedMinor!: number;

  /** Taken from prepaid money. */
  @Column({ type: 'bigint', default: 0, transformer: moneyTransformer })
  prepaidAppliedMinor!: number;

  /** Left for the company to pay. */
  @Column({ type: 'bigint', default: 0, transformer: moneyTransformer })
  dueMinor!: number;

  @Column({ type: 'date', nullable: true })
  dueOn!: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  issuedAt!: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  paidAt!: Date | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  note!: string | null;

  @Column({ type: 'varchar', length: ID_LENGTH, nullable: true })
  createdBy!: string | null;
}

/** One redemption billed in a settlement (a frozen copy). */
@Entity('corporate_settlement_line')
@Index('IDX_CORPORATE_SETTLEMENT_LINE', ['tenantId', 'settlementId'])
export class CorporateSettlementLineEntity extends TenantOwnedEntity {
  @Column({ type: 'varchar', length: ID_LENGTH })
  settlementId!: string;

  @ManyToOne(() => CorporateSettlementEntity, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'settlementId', foreignKeyConstraintName: 'FK_CORPORATE_SETTLEMENT_LINE_SETTLEMENT' })
  settlement?: CorporateSettlementEntity;

  @Column({ type: 'varchar', length: ID_LENGTH })
  redemptionId!: string;

  @ManyToOne(() => VoucherRedemptionEntity, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'redemptionId', foreignKeyConstraintName: 'FK_CORPORATE_SETTLEMENT_LINE_REDEMPTION' })
  redemption?: VoucherRedemptionEntity;

  @Column({ type: 'varchar', length: 32 })
  voucherCode!: string;

  @Column({ type: 'varchar', length: 120, nullable: true })
  employeeName!: string | null;

  @Column({ type: 'varchar', length: ID_LENGTH })
  branchId!: string;

  @Column({ type: 'timestamptz' })
  redeemedAt!: Date;

  @Column({ type: 'bigint', transformer: moneyTransformer })
  redeemedMinor!: number;

  @Column({ type: 'bigint', transformer: moneyTransformer })
  faceValueMinor!: number;

  @Column({ type: 'bigint', transformer: moneyTransformer })
  billedMinor!: number;
}

export const VOUCHER_ENTITIES = [
  CorporateAccountEntity,
  CorporateAgreementEntity,
  CorporateTransactionEntity,
  CorporateEmployeeEntity,
  VoucherCampaignEntity,
  VoucherBatchEntity,
  VoucherEntity,
  VoucherLedgerEntity,
  VoucherRedemptionEntity,
  VoucherReservationEntity,
  VoucherSaleEntity,
  CorporateAllocationEntity,
  CorporateSettlementEntity,
  CorporateSettlementLineEntity,
];
