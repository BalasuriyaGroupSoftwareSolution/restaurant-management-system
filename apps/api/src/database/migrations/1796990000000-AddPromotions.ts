import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Promotions, stage 5: the promotion table (rules the engine reads), approved
 * versions (promotion_revision), one row per promotion used on an order
 * (promotion_redemption), and the cloud's promotion check on each order.
 */
export class AddPromotions1796990000000 implements MigrationInterface {
  name = 'AddPromotions1796990000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `CREATE TABLE "promotion" (
        "id" character varying(12) NOT NULL,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "tenantId" character varying(12) NOT NULL,
        "name" character varying(120) NOT NULL,
        "description" character varying(1000),
        "type" character varying(24) NOT NULL,
        "status" character varying(20) NOT NULL DEFAULT 'DRAFT',
        "version" integer NOT NULL DEFAULT 1,
        "priority" integer NOT NULL DEFAULT 0,
        "stacking" character varying(20) NOT NULL DEFAULT 'COMBINE',
        "branchIds" character varying(12) array NOT NULL DEFAULT '{}',
        "startsOn" date,
        "endsOn" date,
        "startTime" character varying(5),
        "endTime" character varying(5),
        "days" smallint array NOT NULL DEFAULT '{}',
        "minOrderMinor" bigint,
        "customerIds" character varying(12) array NOT NULL DEFAULT '{}',
        "segments" character varying(40) array NOT NULL DEFAULT '{}',
        "firstPurchaseOnly" boolean NOT NULL DEFAULT false,
        "loyaltyMembersOnly" boolean NOT NULL DEFAULT false,
        "couponCode" character varying(32),
        "maxRedemptions" integer,
        "maxPerCustomer" integer,
        "budgetMinor" bigint,
        "reward" jsonb NOT NULL,
        "createdBy" character varying(12),
        "submittedBy" character varying(12),
        "submittedAt" TIMESTAMP WITH TIME ZONE,
        "approvedBy" character varying(12),
        "approvedAt" TIMESTAMP WITH TIME ZONE,
        "archivedAt" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "PK_PROMOTION" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_PROMOTION_MONEY" CHECK (coalesce("minOrderMinor", 0) >= 0 AND coalesce("budgetMinor", 0) >= 0)
      )`,
    );
    await q.query(`CREATE INDEX "IDX_PROMOTION_TENANT" ON "promotion" ("tenantId")`);
    await q.query(`CREATE INDEX "IDX_PROMOTION_TENANT_STATUS" ON "promotion" ("tenantId", "status")`);
    await q.query(`CREATE UNIQUE INDEX "UQ_PROMOTION_COUPON" ON "promotion" ("tenantId", "couponCode") WHERE "couponCode" IS NOT NULL AND "archivedAt" IS NULL`);
    await q.query(`ALTER TABLE "promotion" ADD CONSTRAINT "FK_PROMOTION_TENANT" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);

    await q.query(
      `CREATE TABLE "promotion_revision" (
        "id" character varying(12) NOT NULL,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "tenantId" character varying(12) NOT NULL,
        "promotionId" character varying(12) NOT NULL,
        "version" integer NOT NULL,
        "definition" jsonb NOT NULL,
        "approvedBy" character varying(12),
        CONSTRAINT "PK_PROMOTION_REVISION" PRIMARY KEY ("id")
      )`,
    );
    await q.query(`CREATE INDEX "IDX_PROMOTION_REVISION_TENANT" ON "promotion_revision" ("tenantId")`);
    await q.query(`CREATE UNIQUE INDEX "UQ_PROMOTION_REVISION" ON "promotion_revision" ("promotionId", "version")`);
    await q.query(`ALTER TABLE "promotion_revision" ADD CONSTRAINT "FK_PROMOTION_REVISION_TENANT" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "promotion_revision" ADD CONSTRAINT "FK_PROMOTION_REVISION_PROMOTION" FOREIGN KEY ("promotionId") REFERENCES "promotion"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);

    await q.query(
      `CREATE TABLE "promotion_redemption" (
        "id" character varying(12) NOT NULL,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "tenantId" character varying(12) NOT NULL,
        "promotionId" character varying(12) NOT NULL,
        "promotionVersion" integer NOT NULL,
        "salesOrderId" character varying(12) NOT NULL,
        "branchId" character varying(12) NOT NULL,
        "customerId" character varying(12),
        "businessDate" date NOT NULL,
        "discountMinor" bigint NOT NULL,
        "freeUnits" integer NOT NULL DEFAULT 0,
        "couponCode" character varying(32),
        "status" character varying(12) NOT NULL DEFAULT 'VALID',
        "note" character varying(300),
        CONSTRAINT "PK_PROMOTION_REDEMPTION" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_PROMOTION_REDEMPTION_MONEY" CHECK ("discountMinor" >= 0)
      )`,
    );
    await q.query(`CREATE INDEX "IDX_PROMOTION_REDEMPTION_TENANT" ON "promotion_redemption" ("tenantId")`);
    await q.query(`CREATE UNIQUE INDEX "UQ_PROMOTION_REDEMPTION_ORDER" ON "promotion_redemption" ("salesOrderId", "promotionId")`);
    await q.query(`CREATE INDEX "IDX_PROMOTION_REDEMPTION_PROMOTION" ON "promotion_redemption" ("tenantId", "promotionId")`);
    await q.query(`CREATE INDEX "IDX_PROMOTION_REDEMPTION_CUSTOMER" ON "promotion_redemption" ("tenantId", "customerId")`);
    await q.query(`CREATE INDEX "IDX_PROMOTION_REDEMPTION_DATE" ON "promotion_redemption" ("tenantId", "businessDate")`);
    await q.query(`ALTER TABLE "promotion_redemption" ADD CONSTRAINT "FK_PROMOTION_REDEMPTION_TENANT" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "promotion_redemption" ADD CONSTRAINT "FK_PROMOTION_REDEMPTION_PROMOTION" FOREIGN KEY ("promotionId") REFERENCES "promotion"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "promotion_redemption" ADD CONSTRAINT "FK_PROMOTION_REDEMPTION_ORDER" FOREIGN KEY ("salesOrderId") REFERENCES "sales_order"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "promotion_redemption" ADD CONSTRAINT "FK_PROMOTION_REDEMPTION_CUSTOMER" FOREIGN KEY ("customerId") REFERENCES "customer"("id") ON DELETE SET NULL ON UPDATE NO ACTION`);

    await q.query(`ALTER TABLE "sales_order" ADD "promoCheck" character varying(16) NOT NULL DEFAULT 'NONE', ADD "promoCheckDetail" jsonb`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "sales_order" DROP COLUMN "promoCheckDetail", DROP COLUMN "promoCheck"`);
    await q.query(`DROP TABLE "promotion_redemption"`);
    await q.query(`DROP TABLE "promotion_revision"`);
    await q.query(`DROP TABLE "promotion"`);
  }
}
