import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Customer intelligence, stages 8 and 9:
 * - customer_stats: one row per customer with purchase figures worked out
 *   from paid orders (refreshed when an order syncs and every night), and the
 *   customer groups (segments) they are in now.
 * - customer_segment: the groups and their rules. Membership is always worked
 *   out from the rule, never set by hand.
 * - customer_recommendation: a suggested offer for one customer, with its
 *   reason. A manager approves it (which creates a customer promotion) or
 *   rejects it.
 */
export class AddCustomerIntelligence1797000000000 implements MigrationInterface {
  name = 'AddCustomerIntelligence1797000000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(
      `CREATE TABLE "customer_stats" (
        "id" character varying(12) NOT NULL,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "tenantId" character varying(12) NOT NULL,
        "customerId" character varying(12) NOT NULL,
        "orders" integer NOT NULL DEFAULT 0,
        "totalSpendMinor" bigint NOT NULL DEFAULT 0,
        "averageOrderMinor" bigint NOT NULL DEFAULT 0,
        "discountMinor" bigint NOT NULL DEFAULT 0,
        "discountedOrders" integer NOT NULL DEFAULT 0,
        "refundedOrders" integer NOT NULL DEFAULT 0,
        "refundedMinor" bigint NOT NULL DEFAULT 0,
        "firstPurchaseAt" TIMESTAMP WITH TIME ZONE,
        "lastPurchaseAt" TIMESTAMP WITH TIME ZONE,
        "visitDays" integer NOT NULL DEFAULT 0,
        "averageDaysBetweenVisits" double precision,
        "orders30" integer NOT NULL DEFAULT 0,
        "orders90" integer NOT NULL DEFAULT 0,
        "orders365" integer NOT NULL DEFAULT 0,
        "spend30Minor" bigint NOT NULL DEFAULT 0,
        "spend90Minor" bigint NOT NULL DEFAULT 0,
        "spend365Minor" bigint NOT NULL DEFAULT 0,
        "favouriteProducts" jsonb NOT NULL DEFAULT '[]',
        "favouriteCategories" jsonb NOT NULL DEFAULT '[]',
        "usualHour" smallint,
        "usualWeekday" smallint,
        "segments" character varying(24) array NOT NULL DEFAULT '{}',
        "computedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_CUSTOMER_STATS" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_CUSTOMER_STATS_CUSTOMER" UNIQUE ("customerId"),
        CONSTRAINT "FK_CUSTOMER_STATS_TENANT" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_CUSTOMER_STATS_CUSTOMER" FOREIGN KEY ("customerId") REFERENCES "customer"("id") ON DELETE CASCADE
      )`,
    );
    await q.query(`CREATE INDEX "IDX_CUSTOMER_STATS_TENANT" ON "customer_stats" ("tenantId")`);
    await q.query(`CREATE INDEX "IDX_CUSTOMER_STATS_SEGMENTS" ON "customer_stats" USING GIN ("segments")`);

    await q.query(
      `CREATE TABLE "customer_segment" (
        "id" character varying(12) NOT NULL,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "tenantId" character varying(12) NOT NULL,
        "key" character varying(24) NOT NULL,
        "name" character varying(60) NOT NULL,
        "description" character varying(300),
        "rule" jsonb NOT NULL,
        "builtIn" boolean NOT NULL DEFAULT false,
        "active" boolean NOT NULL DEFAULT true,
        "archivedAt" TIMESTAMP WITH TIME ZONE,
        CONSTRAINT "PK_CUSTOMER_SEGMENT" PRIMARY KEY ("id"),
        CONSTRAINT "UQ_CUSTOMER_SEGMENT_KEY" UNIQUE ("tenantId", "key"),
        CONSTRAINT "CHK_CUSTOMER_SEGMENT_KEY" CHECK ("key" ~ '^[A-Z][A-Z0-9_]{1,23}$'),
        CONSTRAINT "FK_CUSTOMER_SEGMENT_TENANT" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT
      )`,
    );

    await q.query(
      `CREATE TABLE "customer_recommendation" (
        "id" character varying(12) NOT NULL,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "tenantId" character varying(12) NOT NULL,
        "customerId" character varying(12) NOT NULL,
        "kind" character varying(24) NOT NULL,
        "status" character varying(12) NOT NULL DEFAULT 'PENDING',
        "reason" character varying(300) NOT NULL,
        "proposal" jsonb NOT NULL,
        "basis" jsonb NOT NULL DEFAULT '{}',
        "estimatedCostMinor" bigint NOT NULL DEFAULT 0,
        "promotionId" character varying(12),
        "decidedBy" character varying(40),
        "decidedAt" TIMESTAMP WITH TIME ZONE,
        "decisionNote" character varying(300),
        CONSTRAINT "PK_CUSTOMER_RECOMMENDATION" PRIMARY KEY ("id"),
        CONSTRAINT "CHK_CUSTOMER_RECOMMENDATION_STATUS" CHECK ("status" IN ('PENDING', 'APPROVED', 'REJECTED', 'EXPIRED')),
        CONSTRAINT "FK_CUSTOMER_RECOMMENDATION_TENANT" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_CUSTOMER_RECOMMENDATION_CUSTOMER" FOREIGN KEY ("customerId") REFERENCES "customer"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_CUSTOMER_RECOMMENDATION_PROMOTION" FOREIGN KEY ("promotionId") REFERENCES "promotion"("id") ON DELETE SET NULL
      )`,
    );
    await q.query(`CREATE INDEX "IDX_CUSTOMER_RECOMMENDATION_TENANT_STATUS" ON "customer_recommendation" ("tenantId", "status")`);
    // At most one open suggestion of each kind per customer.
    await q.query(`CREATE UNIQUE INDEX "UQ_CUSTOMER_RECOMMENDATION_PENDING" ON "customer_recommendation" ("customerId", "kind") WHERE "status" = 'PENDING'`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP TABLE "customer_recommendation"`);
    await q.query(`DROP TABLE "customer_segment"`);
    await q.query(`DROP TABLE "customer_stats"`);
  }
}
