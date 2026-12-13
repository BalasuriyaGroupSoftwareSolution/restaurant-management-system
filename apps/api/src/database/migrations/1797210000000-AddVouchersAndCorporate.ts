import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Vouchers and corporate benefits (voucher work, stages 3 to 12):
 * - voucher_campaign: one engine for every voucher. DISCOUNT campaigns use a
 *   promotion with unique codes; STORED_VALUE campaigns are paid with a
 *   balance (gift, corporate, employee vouchers).
 * - voucher_batch: bulk generation runs.
 * - voucher: one code, its status, balance and uses. codeHash is what tills cache.
 * - voucher_ledger: every balance change; a unique key makes each one happen once.
 * - voucher_redemption: vouchers used on orders, offline conflicts flagged here.
 * - voucher_reservation: online holds while a cashier finishes a bill.
 * - corporate_account / _agreement / _transaction / _employee / _allocation /
 *   _settlement / _settlement_line: corporate meal benefits and billing.
 * Money rules are settings the restaurant reviews; nothing here is tax advice.
 * The statements were generated from the entities, so names match.
 */
export class AddVouchersAndCorporate1797210000000 implements MigrationInterface {
  name = 'AddVouchersAndCorporate1797210000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "corporate_account" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "name" character varying(160) NOT NULL, "contactName" character varying(120), "email" character varying(160), "phone" character varying(30), "address" character varying(300), "tin" character varying(20), "status" character varying(10) NOT NULL DEFAULT 'ACTIVE', "creditLimitMinor" bigint, "notes" character varying(1000), "createdBy" character varying(12), CONSTRAINT "UQ_CORPORATE_ACCOUNT_NAME" UNIQUE ("tenantId", "name"), CONSTRAINT "CHK_CORPORATE_ACCOUNT_STATUS" CHECK ("status" IN ('ACTIVE', 'INACTIVE')), CONSTRAINT "PK_e611d55301fe41624b59e60d1de" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_be5476cfa85cd8990d527166ec" ON "corporate_account"  ("tenantId") `);
    await q.query(`CREATE TABLE "corporate_agreement" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "accountId" character varying(12) NOT NULL, "name" character varying(120) NOT NULL, "model" character varying(20) NOT NULL, "status" character varying(10) NOT NULL DEFAULT 'DRAFT', "startsOn" date, "endsOn" date, "branchIds" character varying(12) array NOT NULL DEFAULT '{}', "billingBasis" character varying(16) NOT NULL DEFAULT 'REDEEMED_AMOUNT', "paymentTermsDays" integer NOT NULL DEFAULT '30', "unusedValuePolicy" character varying(20) NOT NULL DEFAULT 'KEEP_LIABILITY', "allowanceMinor" bigint, "allowanceCarryOver" boolean NOT NULL DEFAULT false, "creditLimitMinor" bigint, "accountingNote" character varying(1000), "rulesReviewedBy" character varying(12), "rulesReviewedAt" TIMESTAMP WITH TIME ZONE, "createdBy" character varying(12), CONSTRAINT "CHK_CORPORATE_AGREEMENT_UNUSED" CHECK ("unusedValuePolicy" IN ('KEEP_LIABILITY', 'REFUND_COMPANY', 'RELEASE_TO_INCOME')), CONSTRAINT "CHK_CORPORATE_AGREEMENT_BASIS" CHECK ("billingBasis" IN ('REDEEMED_AMOUNT', 'FACE_VALUE')), CONSTRAINT "CHK_CORPORATE_AGREEMENT_STATUS" CHECK ("status" IN ('DRAFT', 'ACTIVE', 'SUSPENDED', 'ENDED')), CONSTRAINT "CHK_CORPORATE_AGREEMENT_MODEL" CHECK ("model" IN ('PREPAID', 'POSTPAID', 'MONTHLY_ALLOWANCE', 'EMPLOYEE_ALLOCATION')), CONSTRAINT "PK_0344c4e98fb13677e20a81d411e" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_51d83290525f6006203fa00e66" ON "corporate_agreement"  ("tenantId") `);
    await q.query(`CREATE INDEX "IDX_CORPORATE_AGREEMENT_ACCOUNT" ON "corporate_agreement"  ("tenantId", "accountId") `);
    await q.query(`CREATE TABLE "corporate_transaction" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "agreementId" character varying(12) NOT NULL, "type" character varying(12) NOT NULL, "amountMinor" bigint NOT NULL, "occurredOn" date NOT NULL, "settlementId" character varying(12), "reference" character varying(80), "note" character varying(300), "createdBy" character varying(12), CONSTRAINT "CHK_CORPORATE_TRANSACTION_TYPE" CHECK ("type" IN ('DEPOSIT', 'REFUND', 'PAYMENT', 'ADJUSTMENT', 'RELEASE')), CONSTRAINT "PK_5e970c592ab8ef12d3b401655dd" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_f9098677051a1ba1fa3cb4461a" ON "corporate_transaction"  ("tenantId") `);
    await q.query(`CREATE INDEX "IDX_CORPORATE_TRANSACTION_AGREEMENT" ON "corporate_transaction"  ("tenantId", "agreementId", "occurredOn") `);
    await q.query(`CREATE TABLE "corporate_employee" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "accountId" character varying(12) NOT NULL, "employeeRef" character varying(40) NOT NULL, "name" character varying(120) NOT NULL, "phone" character varying(30), "email" character varying(160), "status" character varying(10) NOT NULL DEFAULT 'ACTIVE', "erasedAt" TIMESTAMP WITH TIME ZONE, CONSTRAINT "UQ_CORPORATE_EMPLOYEE_REF" UNIQUE ("tenantId", "accountId", "employeeRef"), CONSTRAINT "CHK_CORPORATE_EMPLOYEE_STATUS" CHECK ("status" IN ('ACTIVE', 'INACTIVE')), CONSTRAINT "PK_b50df7b645adf03b25e360c65b8" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_3c59c10fcc1aad094096cb15f5" ON "corporate_employee"  ("tenantId") `);
    await q.query(`CREATE TABLE "voucher_campaign" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "name" character varying(120) NOT NULL, "description" character varying(1000), "kind" character varying(14) NOT NULL, "purpose" character varying(10) NOT NULL DEFAULT 'GENERAL', "status" character varying(8) NOT NULL DEFAULT 'DRAFT', "funding" character varying(8) NOT NULL DEFAULT 'FREE', "promotionId" character varying(12), "agreementId" character varying(12), "faceValueMinor" bigint, "currencyCode" character(3) NOT NULL DEFAULT 'LKR', "branchIds" character varying(12) array NOT NULL DEFAULT '{}', "productIds" character varying(12) array NOT NULL DEFAULT '{}', "categoryIds" character varying(12) array NOT NULL DEFAULT '{}', "minBillMinor" bigint NOT NULL DEFAULT '0', "maxPerVisitMinor" bigint, "partialUse" boolean NOT NULL DEFAULT true, "maxUses" integer, "startsOn" date, "expiresOn" date, "offlinePolicy" character varying(16) NOT NULL DEFAULT 'LIMITED', "offlineLimitMinor" bigint NOT NULL DEFAULT '0', "taxTiming" character varying(10) NOT NULL DEFAULT 'REDEMPTION', "reverseOnRefund" boolean NOT NULL DEFAULT true, "codePrefix" character varying(8), "createdBy" character varying(12), "archivedAt" TIMESTAMP WITH TIME ZONE, CONSTRAINT "CHK_VOUCHER_CAMPAIGN_MONEY" CHECK ("minBillMinor" >= 0 AND "offlineLimitMinor" >= 0 AND ("faceValueMinor" IS NULL OR "faceValueMinor" > 0) AND ("maxPerVisitMinor" IS NULL OR "maxPerVisitMinor" > 0) AND ("maxUses" IS NULL OR "maxUses" >= 1)), CONSTRAINT "CHK_VOUCHER_CAMPAIGN_TAX" CHECK ("taxTiming" IN ('REDEMPTION', 'SALE')), CONSTRAINT "CHK_VOUCHER_CAMPAIGN_OFFLINE" CHECK ("offlinePolicy" IN ('ONLINE_ONLY', 'TERMINAL_LOCKED', 'LIMITED', 'TRUST')), CONSTRAINT "CHK_VOUCHER_CAMPAIGN_FUNDING" CHECK ("funding" IN ('FREE', 'PREPAID', 'POSTPAID')), CONSTRAINT "CHK_VOUCHER_CAMPAIGN_STATUS" CHECK ("status" IN ('DRAFT', 'ACTIVE', 'PAUSED', 'ENDED')), CONSTRAINT "CHK_VOUCHER_CAMPAIGN_PURPOSE" CHECK ("purpose" IN ('GENERAL', 'GIFT', 'PROMOTION', 'CORPORATE', 'EMPLOYEE')), CONSTRAINT "CHK_VOUCHER_CAMPAIGN_KIND" CHECK ("kind" IN ('DISCOUNT', 'STORED_VALUE')), CONSTRAINT "PK_b4c325de50d3424c99e7c769d8c" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_4174bbe72c662d5def55a5e1ed" ON "voucher_campaign"  ("tenantId") `);
    await q.query(`CREATE INDEX "IDX_VOUCHER_CAMPAIGN_STATUS" ON "voucher_campaign"  ("tenantId", "status") `);
    await q.query(`CREATE TABLE "voucher_batch" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "campaignId" character varying(12) NOT NULL, "count" integer NOT NULL, "generated" integer NOT NULL DEFAULT '0', "status" character varying(8) NOT NULL DEFAULT 'QUEUED', "valueMinor" bigint, "expiresOn" date, "label" character varying(300), "error" character varying(500), "requestedBy" character varying(12), "finishedAt" TIMESTAMP WITH TIME ZONE, CONSTRAINT "CHK_VOUCHER_BATCH_COUNT" CHECK ("count" >= 1 AND "generated" >= 0 AND "generated" <= "count"), CONSTRAINT "CHK_VOUCHER_BATCH_STATUS" CHECK ("status" IN ('QUEUED', 'RUNNING', 'DONE', 'FAILED')), CONSTRAINT "PK_64f1f84010fa5b987ebd1ad6509" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_9a40bbbf78201c7c8c81a5aebe" ON "voucher_batch"  ("tenantId") `);
    await q.query(`CREATE INDEX "IDX_VOUCHER_BATCH_CAMPAIGN" ON "voucher_batch"  ("tenantId", "campaignId") `);
    await q.query(`CREATE TABLE "voucher" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "campaignId" character varying(12) NOT NULL, "batchId" character varying(12), "code" character varying(32) NOT NULL, "codeHash" character(64) NOT NULL, "status" character varying(10) NOT NULL DEFAULT 'ACTIVE', "initialMinor" bigint NOT NULL DEFAULT '0', "balanceMinor" bigint NOT NULL DEFAULT '0', "usesCount" integer NOT NULL DEFAULT '0', "customerId" character varying(12), "employeeId" character varying(12), "lockedTerminalId" character varying(12), "startsOn" date, "expiresOn" date, "issuedTo" character varying(120), "note" character varying(300), "cancelReason" character varying(300), "cancelledAt" TIMESTAMP WITH TIME ZONE, "createdBy" character varying(12), CONSTRAINT "UQ_VOUCHER_CODE_HASH" UNIQUE ("tenantId", "codeHash"), CONSTRAINT "UQ_VOUCHER_CODE" UNIQUE ("tenantId", "code"), CONSTRAINT "CHK_VOUCHER_BALANCE" CHECK ("balanceMinor" >= 0 AND "initialMinor" >= 0 AND "balanceMinor" <= "initialMinor" AND "usesCount" >= 0), CONSTRAINT "CHK_VOUCHER_STATUS" CHECK ("status" IN ('ACTIVE', 'REDEEMED', 'CANCELLED', 'EXPIRED')), CONSTRAINT "CHK_VOUCHER_CODE" CHECK ("code" ~ '^[A-Z0-9-]{13,32}$'), CONSTRAINT "PK_677ae75f380e81c2f103a57ffaf" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_f82ec69b3a3c364f684efffde9" ON "voucher"  ("tenantId") `);
    await q.query(`CREATE INDEX "IDX_VOUCHER_EMPLOYEE" ON "voucher"  ("tenantId", "employeeId") `);
    await q.query(`CREATE INDEX "IDX_VOUCHER_CUSTOMER" ON "voucher"  ("tenantId", "customerId") `);
    await q.query(`CREATE INDEX "IDX_VOUCHER_CAMPAIGN" ON "voucher"  ("tenantId", "campaignId", "status") `);
    await q.query(`CREATE TABLE "voucher_ledger" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "voucherId" character varying(12) NOT NULL, "type" character varying(8) NOT NULL, "amountMinor" bigint NOT NULL, "balanceAfterMinor" bigint NOT NULL, "key" character varying(120) NOT NULL, "salesOrderId" character varying(12), "branchId" character varying(12), "terminalId" character varying(12), "actor" character varying(40), "occurredAt" TIMESTAMP WITH TIME ZONE NOT NULL, "reason" character varying(300), CONSTRAINT "UQ_VOUCHER_LEDGER_KEY" UNIQUE ("tenantId", "key"), CONSTRAINT "CHK_VOUCHER_LEDGER_TYPE" CHECK ("type" IN ('ISSUE', 'REDEEM', 'REVERSE', 'ADJUST', 'EXPIRE', 'CANCEL', 'FORFEIT')), CONSTRAINT "PK_f014d6c9e9dd5b68b5afb7e3e2f" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_2435a2599d85b2078f4fe0cb95" ON "voucher_ledger"  ("tenantId") `);
    await q.query(`CREATE INDEX "IDX_VOUCHER_LEDGER_VOUCHER" ON "voucher_ledger"  ("tenantId", "voucherId", "occurredAt") `);
    await q.query(`CREATE TABLE "voucher_redemption" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "voucherId" character varying(12) NOT NULL, "campaignId" character varying(12) NOT NULL, "salesOrderId" character varying(12) NOT NULL, "paymentId" character varying(40) NOT NULL, "branchId" character varying(12) NOT NULL, "terminalId" character varying(12) NOT NULL, "staffMemberId" character varying(40), "appliedMinor" bigint NOT NULL, "coveredMinor" bigint NOT NULL DEFAULT '0', "overdrawnMinor" bigint NOT NULL DEFAULT '0', "redeemedAt" TIMESTAMP WITH TIME ZONE NOT NULL, "mode" character varying(8) NOT NULL, "status" character varying(8) NOT NULL DEFAULT 'VALID', "flagReason" character varying(40), "overrideBy" character varying(40), "overrideReason" character varying(200), "resolution" character varying(20), "resolutionNote" character varying(300), "resolvedBy" character varying(12), "resolvedAt" TIMESTAMP WITH TIME ZONE, "settlementId" character varying(12), CONSTRAINT "UQ_VOUCHER_REDEMPTION_PAYMENT" UNIQUE ("tenantId", "salesOrderId", "paymentId"), CONSTRAINT "CHK_VOUCHER_REDEMPTION_MODE" CHECK ("mode" IN ('ONLINE', 'OFFLINE')), CONSTRAINT "CHK_VOUCHER_REDEMPTION_STATUS" CHECK ("status" IN ('VALID', 'FLAGGED', 'REVERSED')), CONSTRAINT "PK_60ee24fbe3eb76042aeeac9928b" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_4a2c52e0fe364759c2588e26a7" ON "voucher_redemption"  ("tenantId") `);
    await q.query(`CREATE INDEX "IDX_VOUCHER_REDEMPTION_STATUS" ON "voucher_redemption"  ("tenantId", "status") `);
    await q.query(`CREATE INDEX "IDX_VOUCHER_REDEMPTION_TIME" ON "voucher_redemption"  ("tenantId", "redeemedAt") `);
    await q.query(`CREATE INDEX "IDX_VOUCHER_REDEMPTION_VOUCHER" ON "voucher_redemption"  ("tenantId", "voucherId", "redeemedAt") `);
    await q.query(`CREATE TABLE "voucher_reservation" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "voucherId" character varying(12) NOT NULL, "idempotencyKey" character varying(80) NOT NULL, "terminalId" character varying(12) NOT NULL, "posOrderId" character varying(40) NOT NULL, "amountMinor" bigint NOT NULL, "status" character varying(8) NOT NULL DEFAULT 'HELD', "expiresAt" TIMESTAMP WITH TIME ZONE NOT NULL, CONSTRAINT "UQ_VOUCHER_RESERVATION_KEY" UNIQUE ("tenantId", "idempotencyKey"), CONSTRAINT "CHK_VOUCHER_RESERVATION_STATUS" CHECK ("status" IN ('HELD', 'CONSUMED', 'RELEASED')), CONSTRAINT "PK_eeba33c7b4b6e555e3b748f910c" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_ff3e14c2187ad9e458026a3d8d" ON "voucher_reservation"  ("tenantId") `);
    await q.query(`CREATE INDEX "IDX_VOUCHER_RESERVATION_VOUCHER" ON "voucher_reservation"  ("tenantId", "voucherId", "status") `);
    await q.query(`CREATE TABLE "corporate_allocation" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "agreementId" character varying(12) NOT NULL, "employeeId" character varying(12) NOT NULL, "period" character varying(20) NOT NULL, "amountMinor" bigint NOT NULL, "carriedMinor" bigint NOT NULL DEFAULT '0', "voucherId" character varying(12), "status" character varying(10) NOT NULL DEFAULT 'ACTIVE', "createdBy" character varying(12), CONSTRAINT "UQ_CORPORATE_ALLOCATION_PERIOD" UNIQUE ("tenantId", "agreementId", "employeeId", "period"), CONSTRAINT "CHK_CORPORATE_ALLOCATION_STATUS" CHECK ("status" IN ('ACTIVE', 'CANCELLED')), CONSTRAINT "PK_4fa69a28cc1c37523f4f90e38f7" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_96b0dfff9b79ab7c9ba9fea54f" ON "corporate_allocation"  ("tenantId") `);
    await q.query(`CREATE TABLE "corporate_settlement" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "agreementId" character varying(12) NOT NULL, "number" character varying(30) NOT NULL, "periodFrom" date NOT NULL, "periodTo" date NOT NULL, "status" character varying(8) NOT NULL DEFAULT 'DRAFT', "redemptions" integer NOT NULL DEFAULT '0', "redeemedMinor" bigint NOT NULL DEFAULT '0', "faceValueMinor" bigint NOT NULL DEFAULT '0', "billedMinor" bigint NOT NULL DEFAULT '0', "prepaidAppliedMinor" bigint NOT NULL DEFAULT '0', "dueMinor" bigint NOT NULL DEFAULT '0', "dueOn" date, "issuedAt" TIMESTAMP WITH TIME ZONE, "paidAt" TIMESTAMP WITH TIME ZONE, "note" character varying(300), "createdBy" character varying(12), CONSTRAINT "UQ_CORPORATE_SETTLEMENT_NUMBER" UNIQUE ("tenantId", "number"), CONSTRAINT "CHK_CORPORATE_SETTLEMENT_STATUS" CHECK ("status" IN ('DRAFT', 'ISSUED', 'PAID', 'VOID')), CONSTRAINT "PK_435a4ac80117facd43e9e6a7be4" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_230e7f8739358b7e1ae8f5ece7" ON "corporate_settlement"  ("tenantId") `);
    await q.query(`CREATE INDEX "IDX_CORPORATE_SETTLEMENT_AGREEMENT" ON "corporate_settlement"  ("tenantId", "agreementId") `);
    await q.query(`CREATE TABLE "corporate_settlement_line" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "settlementId" character varying(12) NOT NULL, "redemptionId" character varying(12) NOT NULL, "voucherCode" character varying(32) NOT NULL, "employeeName" character varying(120), "branchId" character varying(12) NOT NULL, "redeemedAt" TIMESTAMP WITH TIME ZONE NOT NULL, "redeemedMinor" bigint NOT NULL, "faceValueMinor" bigint NOT NULL, "billedMinor" bigint NOT NULL, CONSTRAINT "PK_56d4c790a4edecb7b9b47786d06" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_4b7cee063580730991ff9f6b2d" ON "corporate_settlement_line"  ("tenantId") `);
    await q.query(`CREATE INDEX "IDX_CORPORATE_SETTLEMENT_LINE" ON "corporate_settlement_line"  ("tenantId", "settlementId") `);
    await q.query(`ALTER TABLE "corporate_account" ADD CONSTRAINT "FK_be5476cfa85cd8990d527166ec4" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "corporate_agreement" ADD CONSTRAINT "FK_51d83290525f6006203fa00e669" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "corporate_agreement" ADD CONSTRAINT "FK_CORPORATE_AGREEMENT_ACCOUNT" FOREIGN KEY ("accountId") REFERENCES "corporate_account"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "corporate_transaction" ADD CONSTRAINT "FK_f9098677051a1ba1fa3cb4461a1" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "corporate_transaction" ADD CONSTRAINT "FK_CORPORATE_TRANSACTION_AGREEMENT" FOREIGN KEY ("agreementId") REFERENCES "corporate_agreement"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "corporate_employee" ADD CONSTRAINT "FK_3c59c10fcc1aad094096cb15f54" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "corporate_employee" ADD CONSTRAINT "FK_CORPORATE_EMPLOYEE_ACCOUNT" FOREIGN KEY ("accountId") REFERENCES "corporate_account"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "voucher_campaign" ADD CONSTRAINT "FK_4174bbe72c662d5def55a5e1ed4" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "voucher_campaign" ADD CONSTRAINT "FK_VOUCHER_CAMPAIGN_PROMOTION" FOREIGN KEY ("promotionId") REFERENCES "promotion"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "voucher_campaign" ADD CONSTRAINT "FK_VOUCHER_CAMPAIGN_AGREEMENT" FOREIGN KEY ("agreementId") REFERENCES "corporate_agreement"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "voucher_batch" ADD CONSTRAINT "FK_9a40bbbf78201c7c8c81a5aebe2" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "voucher_batch" ADD CONSTRAINT "FK_VOUCHER_BATCH_CAMPAIGN" FOREIGN KEY ("campaignId") REFERENCES "voucher_campaign"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "voucher" ADD CONSTRAINT "FK_f82ec69b3a3c364f684efffde90" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "voucher" ADD CONSTRAINT "FK_VOUCHER_CAMPAIGN" FOREIGN KEY ("campaignId") REFERENCES "voucher_campaign"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "voucher" ADD CONSTRAINT "FK_VOUCHER_BATCH" FOREIGN KEY ("batchId") REFERENCES "voucher_batch"("id") ON DELETE SET NULL ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "voucher" ADD CONSTRAINT "FK_VOUCHER_CUSTOMER" FOREIGN KEY ("customerId") REFERENCES "customer"("id") ON DELETE SET NULL ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "voucher" ADD CONSTRAINT "FK_VOUCHER_EMPLOYEE" FOREIGN KEY ("employeeId") REFERENCES "corporate_employee"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "voucher_ledger" ADD CONSTRAINT "FK_2435a2599d85b2078f4fe0cb952" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "voucher_ledger" ADD CONSTRAINT "FK_VOUCHER_LEDGER_VOUCHER" FOREIGN KEY ("voucherId") REFERENCES "voucher"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "voucher_ledger" ADD CONSTRAINT "FK_VOUCHER_LEDGER_ORDER" FOREIGN KEY ("salesOrderId") REFERENCES "sales_order"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "voucher_redemption" ADD CONSTRAINT "FK_4a2c52e0fe364759c2588e26a79" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "voucher_redemption" ADD CONSTRAINT "FK_VOUCHER_REDEMPTION_VOUCHER" FOREIGN KEY ("voucherId") REFERENCES "voucher"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "voucher_redemption" ADD CONSTRAINT "FK_VOUCHER_REDEMPTION_ORDER" FOREIGN KEY ("salesOrderId") REFERENCES "sales_order"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "voucher_reservation" ADD CONSTRAINT "FK_ff3e14c2187ad9e458026a3d8d0" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "voucher_reservation" ADD CONSTRAINT "FK_VOUCHER_RESERVATION_VOUCHER" FOREIGN KEY ("voucherId") REFERENCES "voucher"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "corporate_allocation" ADD CONSTRAINT "FK_96b0dfff9b79ab7c9ba9fea54f8" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "corporate_allocation" ADD CONSTRAINT "FK_CORPORATE_ALLOCATION_AGREEMENT" FOREIGN KEY ("agreementId") REFERENCES "corporate_agreement"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "corporate_allocation" ADD CONSTRAINT "FK_CORPORATE_ALLOCATION_EMPLOYEE" FOREIGN KEY ("employeeId") REFERENCES "corporate_employee"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "corporate_allocation" ADD CONSTRAINT "FK_CORPORATE_ALLOCATION_VOUCHER" FOREIGN KEY ("voucherId") REFERENCES "voucher"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "corporate_settlement" ADD CONSTRAINT "FK_230e7f8739358b7e1ae8f5ece7d" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "corporate_settlement" ADD CONSTRAINT "FK_CORPORATE_SETTLEMENT_AGREEMENT" FOREIGN KEY ("agreementId") REFERENCES "corporate_agreement"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "corporate_settlement_line" ADD CONSTRAINT "FK_4b7cee063580730991ff9f6b2d0" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "corporate_settlement_line" ADD CONSTRAINT "FK_CORPORATE_SETTLEMENT_LINE_SETTLEMENT" FOREIGN KEY ("settlementId") REFERENCES "corporate_settlement"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "corporate_settlement_line" ADD CONSTRAINT "FK_CORPORATE_SETTLEMENT_LINE_REDEMPTION" FOREIGN KEY ("redemptionId") REFERENCES "voucher_redemption"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);

  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "corporate_settlement_line" DROP CONSTRAINT "FK_CORPORATE_SETTLEMENT_LINE_REDEMPTION"`);
    await q.query(`ALTER TABLE "corporate_settlement_line" DROP CONSTRAINT "FK_CORPORATE_SETTLEMENT_LINE_SETTLEMENT"`);
    await q.query(`ALTER TABLE "corporate_settlement_line" DROP CONSTRAINT "FK_4b7cee063580730991ff9f6b2d0"`);
    await q.query(`ALTER TABLE "corporate_settlement" DROP CONSTRAINT "FK_CORPORATE_SETTLEMENT_AGREEMENT"`);
    await q.query(`ALTER TABLE "corporate_settlement" DROP CONSTRAINT "FK_230e7f8739358b7e1ae8f5ece7d"`);
    await q.query(`ALTER TABLE "corporate_allocation" DROP CONSTRAINT "FK_CORPORATE_ALLOCATION_VOUCHER"`);
    await q.query(`ALTER TABLE "corporate_allocation" DROP CONSTRAINT "FK_CORPORATE_ALLOCATION_EMPLOYEE"`);
    await q.query(`ALTER TABLE "corporate_allocation" DROP CONSTRAINT "FK_CORPORATE_ALLOCATION_AGREEMENT"`);
    await q.query(`ALTER TABLE "corporate_allocation" DROP CONSTRAINT "FK_96b0dfff9b79ab7c9ba9fea54f8"`);
    await q.query(`ALTER TABLE "voucher_reservation" DROP CONSTRAINT "FK_VOUCHER_RESERVATION_VOUCHER"`);
    await q.query(`ALTER TABLE "voucher_reservation" DROP CONSTRAINT "FK_ff3e14c2187ad9e458026a3d8d0"`);
    await q.query(`ALTER TABLE "voucher_redemption" DROP CONSTRAINT "FK_VOUCHER_REDEMPTION_ORDER"`);
    await q.query(`ALTER TABLE "voucher_redemption" DROP CONSTRAINT "FK_VOUCHER_REDEMPTION_VOUCHER"`);
    await q.query(`ALTER TABLE "voucher_redemption" DROP CONSTRAINT "FK_4a2c52e0fe364759c2588e26a79"`);
    await q.query(`ALTER TABLE "voucher_ledger" DROP CONSTRAINT "FK_VOUCHER_LEDGER_ORDER"`);
    await q.query(`ALTER TABLE "voucher_ledger" DROP CONSTRAINT "FK_VOUCHER_LEDGER_VOUCHER"`);
    await q.query(`ALTER TABLE "voucher_ledger" DROP CONSTRAINT "FK_2435a2599d85b2078f4fe0cb952"`);
    await q.query(`ALTER TABLE "voucher" DROP CONSTRAINT "FK_VOUCHER_EMPLOYEE"`);
    await q.query(`ALTER TABLE "voucher" DROP CONSTRAINT "FK_VOUCHER_CUSTOMER"`);
    await q.query(`ALTER TABLE "voucher" DROP CONSTRAINT "FK_VOUCHER_BATCH"`);
    await q.query(`ALTER TABLE "voucher" DROP CONSTRAINT "FK_VOUCHER_CAMPAIGN"`);
    await q.query(`ALTER TABLE "voucher" DROP CONSTRAINT "FK_f82ec69b3a3c364f684efffde90"`);
    await q.query(`ALTER TABLE "voucher_batch" DROP CONSTRAINT "FK_VOUCHER_BATCH_CAMPAIGN"`);
    await q.query(`ALTER TABLE "voucher_batch" DROP CONSTRAINT "FK_9a40bbbf78201c7c8c81a5aebe2"`);
    await q.query(`ALTER TABLE "voucher_campaign" DROP CONSTRAINT "FK_VOUCHER_CAMPAIGN_AGREEMENT"`);
    await q.query(`ALTER TABLE "voucher_campaign" DROP CONSTRAINT "FK_VOUCHER_CAMPAIGN_PROMOTION"`);
    await q.query(`ALTER TABLE "voucher_campaign" DROP CONSTRAINT "FK_4174bbe72c662d5def55a5e1ed4"`);
    await q.query(`ALTER TABLE "corporate_employee" DROP CONSTRAINT "FK_CORPORATE_EMPLOYEE_ACCOUNT"`);
    await q.query(`ALTER TABLE "corporate_employee" DROP CONSTRAINT "FK_3c59c10fcc1aad094096cb15f54"`);
    await q.query(`ALTER TABLE "corporate_transaction" DROP CONSTRAINT "FK_CORPORATE_TRANSACTION_AGREEMENT"`);
    await q.query(`ALTER TABLE "corporate_transaction" DROP CONSTRAINT "FK_f9098677051a1ba1fa3cb4461a1"`);
    await q.query(`ALTER TABLE "corporate_agreement" DROP CONSTRAINT "FK_CORPORATE_AGREEMENT_ACCOUNT"`);
    await q.query(`ALTER TABLE "corporate_agreement" DROP CONSTRAINT "FK_51d83290525f6006203fa00e669"`);
    await q.query(`ALTER TABLE "corporate_account" DROP CONSTRAINT "FK_be5476cfa85cd8990d527166ec4"`);
    await q.query(`DROP INDEX "public"."IDX_CORPORATE_SETTLEMENT_LINE"`);
    await q.query(`DROP INDEX "public"."IDX_4b7cee063580730991ff9f6b2d"`);
    await q.query(`DROP TABLE "corporate_settlement_line"`);
    await q.query(`DROP INDEX "public"."IDX_CORPORATE_SETTLEMENT_AGREEMENT"`);
    await q.query(`DROP INDEX "public"."IDX_230e7f8739358b7e1ae8f5ece7"`);
    await q.query(`DROP TABLE "corporate_settlement"`);
    await q.query(`DROP INDEX "public"."IDX_96b0dfff9b79ab7c9ba9fea54f"`);
    await q.query(`DROP TABLE "corporate_allocation"`);
    await q.query(`DROP INDEX "public"."IDX_VOUCHER_RESERVATION_VOUCHER"`);
    await q.query(`DROP INDEX "public"."IDX_ff3e14c2187ad9e458026a3d8d"`);
    await q.query(`DROP TABLE "voucher_reservation"`);
    await q.query(`DROP INDEX "public"."IDX_VOUCHER_REDEMPTION_VOUCHER"`);
    await q.query(`DROP INDEX "public"."IDX_VOUCHER_REDEMPTION_TIME"`);
    await q.query(`DROP INDEX "public"."IDX_VOUCHER_REDEMPTION_STATUS"`);
    await q.query(`DROP INDEX "public"."IDX_4a2c52e0fe364759c2588e26a7"`);
    await q.query(`DROP TABLE "voucher_redemption"`);
    await q.query(`DROP INDEX "public"."IDX_VOUCHER_LEDGER_VOUCHER"`);
    await q.query(`DROP INDEX "public"."IDX_2435a2599d85b2078f4fe0cb95"`);
    await q.query(`DROP TABLE "voucher_ledger"`);
    await q.query(`DROP INDEX "public"."IDX_VOUCHER_CAMPAIGN"`);
    await q.query(`DROP INDEX "public"."IDX_VOUCHER_CUSTOMER"`);
    await q.query(`DROP INDEX "public"."IDX_VOUCHER_EMPLOYEE"`);
    await q.query(`DROP INDEX "public"."IDX_f82ec69b3a3c364f684efffde9"`);
    await q.query(`DROP TABLE "voucher"`);
    await q.query(`DROP INDEX "public"."IDX_VOUCHER_BATCH_CAMPAIGN"`);
    await q.query(`DROP INDEX "public"."IDX_9a40bbbf78201c7c8c81a5aebe"`);
    await q.query(`DROP TABLE "voucher_batch"`);
    await q.query(`DROP INDEX "public"."IDX_VOUCHER_CAMPAIGN_STATUS"`);
    await q.query(`DROP INDEX "public"."IDX_4174bbe72c662d5def55a5e1ed"`);
    await q.query(`DROP TABLE "voucher_campaign"`);
    await q.query(`DROP INDEX "public"."IDX_3c59c10fcc1aad094096cb15f5"`);
    await q.query(`DROP TABLE "corporate_employee"`);
    await q.query(`DROP INDEX "public"."IDX_CORPORATE_TRANSACTION_AGREEMENT"`);
    await q.query(`DROP INDEX "public"."IDX_f9098677051a1ba1fa3cb4461a"`);
    await q.query(`DROP TABLE "corporate_transaction"`);
    await q.query(`DROP INDEX "public"."IDX_CORPORATE_AGREEMENT_ACCOUNT"`);
    await q.query(`DROP INDEX "public"."IDX_51d83290525f6006203fa00e66"`);
    await q.query(`DROP TABLE "corporate_agreement"`);
    await q.query(`DROP INDEX "public"."IDX_be5476cfa85cd8990d527166ec"`);
    await q.query(`DROP TABLE "corporate_account"`);
  }
}
