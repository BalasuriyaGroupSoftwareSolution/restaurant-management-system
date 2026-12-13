import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Loyalty v2, stage 1:
 * - loyalty_program: how the earn amount is counted (tax, voucher-paid part),
 *   how bonus rules combine, a cap per order, and points expiry. The defaults
 *   keep what restaurants have today: points on the full amount paid, no expiry.
 * - loyalty_account.lifetimeExpired: points that expired.
 * - loyalty_transaction.kind: adds EXPIRE and CONVERT (voucher balance to points, later stage).
 * - loyalty_rule: bonus rules (double points, item bonus, birthday, first purchase, event).
 */
export class AddLoyaltyRulesAndExpiry1797030000000 implements MigrationInterface {
  name = 'AddLoyaltyRulesAndExpiry1797030000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "loyalty_program" ADD "includeTax" boolean NOT NULL DEFAULT true`);
    await q.query(`ALTER TABLE "loyalty_program" ADD "excludeVoucherPaid" boolean NOT NULL DEFAULT true`);
    await q.query(`ALTER TABLE "loyalty_program" ADD "combine" character varying(8) NOT NULL DEFAULT 'HIGHEST'`);
    await q.query(`ALTER TABLE "loyalty_program" ADD "maxBonusPerOrder" integer`);
    await q.query(`ALTER TABLE "loyalty_program" ADD "expiryMonths" integer`);
    await q.query(
      `ALTER TABLE "loyalty_program" ADD CONSTRAINT "CHK_LOYALTY_PROGRAM_V2" CHECK ("combine" IN ('HIGHEST', 'ADD') AND ("maxBonusPerOrder" IS NULL OR "maxBonusPerOrder" >= 0) AND ("expiryMonths" IS NULL OR "expiryMonths" BETWEEN 1 AND 120))`,
    );

    await q.query(`ALTER TABLE "loyalty_account" ADD "lifetimeExpired" integer NOT NULL DEFAULT 0`);

    await q.query(`ALTER TABLE "loyalty_transaction" DROP CONSTRAINT "CHK_LOYALTY_TRANSACTION_KIND"`);
    await q.query(
      `ALTER TABLE "loyalty_transaction" ADD CONSTRAINT "CHK_LOYALTY_TRANSACTION_KIND" CHECK ("kind" IN ('EARN', 'REDEEM', 'REVERSE', 'ADJUST', 'EXPIRE', 'CONVERT'))`,
    );

    await q.query(
      `CREATE TABLE "loyalty_rule" (
        "id" character varying(12) NOT NULL,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "tenantId" character varying(12) NOT NULL,
        "name" character varying(60) NOT NULL,
        "kind" character varying(16) NOT NULL,
        "active" boolean NOT NULL DEFAULT true,
        "multiplierBp" integer,
        "bonusPoints" integer,
        "productIds" character varying(12) array NOT NULL DEFAULT '{}',
        "categoryIds" character varying(12) array NOT NULL DEFAULT '{}',
        "branchIds" character varying(12) array NOT NULL DEFAULT '{}',
        "tierKeys" character varying(24) array NOT NULL DEFAULT '{}',
        "startsOn" date,
        "endsOn" date,
        "days" smallint array NOT NULL DEFAULT '{}',
        "windowDays" integer,
        "minSpendMinor" bigint NOT NULL DEFAULT 0,
        "sortOrder" integer NOT NULL DEFAULT 0,
        "archivedAt" TIMESTAMP WITH TIME ZONE,
        "updatedBy" character varying(40),
        CONSTRAINT "PK_LOYALTY_RULE" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_LOYALTY_RULE_KIND" CHECK ("kind" IN ('MULTIPLIER', 'PRODUCT_BONUS', 'BIRTHDAY', 'FIRST_PURCHASE', 'FIXED_BONUS')),
        CONSTRAINT "FK_55c05c4ac10c75d2148484644a8" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT
      )`,
    );
    // Names below are the ones TypeORM gives TenantOwnedEntity's tenantId index and foreign key.
    await q.query(`CREATE INDEX "IDX_55c05c4ac10c75d2148484644a" ON "loyalty_rule" ("tenantId")`);
    await q.query(`CREATE INDEX "IDX_LOYALTY_RULE_TENANT" ON "loyalty_rule" ("tenantId", "active")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "loyalty_rule"`);
    await q.query(`ALTER TABLE "loyalty_transaction" DROP CONSTRAINT "CHK_LOYALTY_TRANSACTION_KIND"`);
    await q.query(`ALTER TABLE "loyalty_transaction" ADD CONSTRAINT "CHK_LOYALTY_TRANSACTION_KIND" CHECK ("kind" IN ('EARN', 'REDEEM', 'REVERSE', 'ADJUST'))`);
    await q.query(`ALTER TABLE "loyalty_account" DROP COLUMN "lifetimeExpired"`);
    await q.query(`ALTER TABLE "loyalty_program" DROP CONSTRAINT "CHK_LOYALTY_PROGRAM_V2"`);
    for (const c of ['expiryMonths', 'maxBonusPerOrder', 'combine', 'excludeVoucherPaid', 'includeTax']) {
      await q.query(`ALTER TABLE "loyalty_program" DROP COLUMN "${c}"`);
    }
  }
}
