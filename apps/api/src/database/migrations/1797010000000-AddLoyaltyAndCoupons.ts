import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Loyalty and coupons, stage 10:
 * - promotion.uniqueCoupons: the promotion needs one of its own issued codes.
 * - coupon: issued codes, each with its own use limit, expiry and (optional)
 *   customer. Uses are counted from promotion_redemption.couponCode.
 * - loyalty_program: one per restaurant, off until a manager switches it on.
 * - loyalty_account: a customer's points balance and tier.
 * - loyalty_transaction: every change to a balance. The unique key (e.g.
 *   order:<id>:earn) makes processing the same order twice impossible.
 */
export class AddLoyaltyAndCoupons1797010000000 implements MigrationInterface {
  name = 'AddLoyaltyAndCoupons1797010000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "promotion" ADD "uniqueCoupons" boolean NOT NULL DEFAULT false`);

    await q.query(
      `CREATE TABLE "coupon" (
        "id" character varying(12) NOT NULL,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "tenantId" character varying(12) NOT NULL,
        "promotionId" character varying(12) NOT NULL,
        "code" character varying(32) NOT NULL,
        "customerId" character varying(12),
        "maxUses" integer NOT NULL DEFAULT 1,
        "expiresOn" date,
        "status" character varying(12) NOT NULL DEFAULT 'ACTIVE',
        "note" character varying(300),
        "createdBy" character varying(40),
        "voidedAt" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "PK_COUPON" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_COUPON_CODE" UNIQUE ("tenantId", "code"),
        CONSTRAINT "CHK_COUPON_CODE" CHECK ("code" ~ '^[A-Z0-9-]{3,32}$'),
        CONSTRAINT "CHK_COUPON_USES" CHECK ("maxUses" >= 1),
        CONSTRAINT "CHK_COUPON_STATUS" CHECK ("status" IN ('ACTIVE', 'VOID')),
        CONSTRAINT "FK_COUPON_TENANT" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_COUPON_PROMOTION" FOREIGN KEY ("promotionId") REFERENCES "promotion"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_COUPON_CUSTOMER" FOREIGN KEY ("customerId") REFERENCES "customer"("id") ON DELETE SET NULL
      )`,
    );
    await q.query(`CREATE INDEX "IDX_COUPON_PROMOTION" ON "coupon" ("tenantId", "promotionId")`);
    await q.query(`CREATE INDEX "IDX_COUPON_CUSTOMER" ON "coupon" ("tenantId", "customerId")`);
    await q.query(`CREATE INDEX "IDX_PROMOTION_REDEMPTION_COUPON" ON "promotion_redemption" ("tenantId", "couponCode") WHERE "couponCode" IS NOT NULL`);

    await q.query(
      `CREATE TABLE "loyalty_program" (
        "id" character varying(12) NOT NULL,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "tenantId" character varying(12) NOT NULL,
        "enabled" boolean NOT NULL DEFAULT false,
        "spendPerPointMinor" bigint NOT NULL DEFAULT 10000,
        "pointValueMinor" bigint NOT NULL DEFAULT 100,
        "minRedeemPoints" integer NOT NULL DEFAULT 100,
        "maxRedeemBp" integer NOT NULL DEFAULT 5000,
        "tiers" jsonb NOT NULL DEFAULT '[]',
        "updatedBy" character varying(40),
        CONSTRAINT "PK_LOYALTY_PROGRAM" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_LOYALTY_PROGRAM_TENANT" UNIQUE ("tenantId"),
        CONSTRAINT "CHK_LOYALTY_PROGRAM_RATES" CHECK ("spendPerPointMinor" > 0 AND "pointValueMinor" > 0 AND "minRedeemPoints" >= 1 AND "maxRedeemBp" BETWEEN 1 AND 10000),
        CONSTRAINT "FK_LOYALTY_PROGRAM_TENANT" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT
      )`,
    );

    await q.query(
      `CREATE TABLE "loyalty_account" (
        "id" character varying(12) NOT NULL,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "tenantId" character varying(12) NOT NULL,
        "customerId" character varying(12) NOT NULL,
        "points" integer NOT NULL DEFAULT 0,
        "lifetimeEarned" integer NOT NULL DEFAULT 0,
        "lifetimeRedeemed" integer NOT NULL DEFAULT 0,
        "tier" character varying(24),
        CONSTRAINT "PK_LOYALTY_ACCOUNT" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_LOYALTY_ACCOUNT_CUSTOMER" UNIQUE ("customerId"),
        CONSTRAINT "FK_LOYALTY_ACCOUNT_TENANT" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_LOYALTY_ACCOUNT_CUSTOMER" FOREIGN KEY ("customerId") REFERENCES "customer"("id") ON DELETE CASCADE
      )`,
    );
    await q.query(`CREATE INDEX "IDX_LOYALTY_ACCOUNT_TENANT" ON "loyalty_account" ("tenantId")`);

    await q.query(
      `CREATE TABLE "loyalty_transaction" (
        "id" character varying(12) NOT NULL,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "tenantId" character varying(12) NOT NULL,
        "customerId" character varying(12) NOT NULL,
        "kind" character varying(12) NOT NULL,
        "points" integer NOT NULL,
        "balanceAfter" integer NOT NULL,
        "salesOrderId" character varying(12),
        "key" character varying(80) NOT NULL,
        "note" character varying(300),
        "createdBy" character varying(40),
        CONSTRAINT "PK_LOYALTY_TRANSACTION" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_LOYALTY_TRANSACTION_KEY" UNIQUE ("tenantId", "key"),
        CONSTRAINT "CHK_LOYALTY_TRANSACTION_KIND" CHECK ("kind" IN ('EARN', 'REDEEM', 'REVERSE', 'ADJUST')),
        CONSTRAINT "FK_LOYALTY_TRANSACTION_TENANT" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_LOYALTY_TRANSACTION_CUSTOMER" FOREIGN KEY ("customerId") REFERENCES "customer"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_LOYALTY_TRANSACTION_ORDER" FOREIGN KEY ("salesOrderId") REFERENCES "sales_order"("id") ON DELETE SET NULL
      )`,
    );
    await q.query(`CREATE INDEX "IDX_LOYALTY_TRANSACTION_CUSTOMER" ON "loyalty_transaction" ("tenantId", "customerId", "createdAt")`);
    await q.query(`CREATE INDEX "IDX_LOYALTY_TRANSACTION_ORDER" ON "loyalty_transaction" ("salesOrderId")`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "loyalty_transaction"`);
    await q.query(`DROP TABLE "loyalty_account"`);
    await q.query(`DROP TABLE "loyalty_program"`);
    await q.query(`DROP INDEX "IDX_PROMOTION_REDEMPTION_COUPON"`);
    await q.query(`DROP TABLE "coupon"`);
    await q.query(`ALTER TABLE "promotion" DROP COLUMN "uniqueCoupons"`);
  }
}
