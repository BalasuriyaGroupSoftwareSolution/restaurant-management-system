import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Feature entitlements (voucher work, stage 2):
 * - feature: what Balasuriya Group can put in a plan or sell as an add-on.
 * - plan_feature: which plan gives which feature, with limits.
 * - tenant_feature: a restaurant's own add-on, trial or grant, and its state.
 * - feature_request: an owner's ask for an add-on (a request is not an activation).
 * - feature_usage: monthly counters for limits such as vouchers generated.
 * - entitlement_event: history of every change.
 * Seeds the voucher features and the package mapping the owner agreed on
 * 13 Dec 2026: Starter = Basic (no vouchers), Business = Professional,
 * Chain = Enterprise. Promotions, coupons and loyalty are not gated.
 * The table statements were generated from the entities, so names match.
 */
export class AddFeatureEntitlements1797200000000 implements MigrationInterface {
  name = 'AddFeatureEntitlements1797200000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "feature" ("key" character varying(60) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "name" character varying(80) NOT NULL, "description" character varying(500) NOT NULL DEFAULT '', "category" character varying(40) NOT NULL DEFAULT 'General', "addonAvailable" boolean NOT NULL DEFAULT false, "addonMonthlyMinor" bigint, "trialDays" integer NOT NULL DEFAULT '0', "limitKeys" jsonb NOT NULL DEFAULT '[]', "active" boolean NOT NULL DEFAULT true, "sortOrder" integer NOT NULL DEFAULT '0', CONSTRAINT "CHK_FEATURE_KEY" CHECK ("key" ~ '^[a-z][a-z0-9_]*(\\.[a-z][a-z0-9_]*)+$'), CONSTRAINT "PK_FEATURE" PRIMARY KEY ("key"))`);
    await q.query(`CREATE TABLE "plan_feature" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "planId" character varying(12) NOT NULL, "featureKey" character varying(60) NOT NULL, "limits" jsonb NOT NULL DEFAULT '{}', CONSTRAINT "UQ_PLAN_FEATURE" UNIQUE ("planId", "featureKey"), CONSTRAINT "PK_c9f5c79b8a1c181c5d4db0e066e" PRIMARY KEY ("id"))`);
    await q.query(`CREATE TABLE "tenant_feature" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "featureKey" character varying(60) NOT NULL, "status" character varying(20) NOT NULL, "source" character varying(10) NOT NULL DEFAULT 'ADDON', "startsAt" TIMESTAMP WITH TIME ZONE, "endsAt" TIMESTAMP WITH TIME ZONE, "priceMinor" bigint, "limits" jsonb NOT NULL DEFAULT '{}', "note" character varying(400), CONSTRAINT "UQ_TENANT_FEATURE" UNIQUE ("tenantId", "featureKey"), CONSTRAINT "CHK_TENANT_FEATURE_SOURCE" CHECK ("source" IN ('ADDON', 'TRIAL', 'GRANT')), CONSTRAINT "CHK_TENANT_FEATURE_STATUS" CHECK ("status" IN ('REQUESTED', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'ACTIVE', 'SUSPENDED', 'CANCELLED', 'EXPIRED')), CONSTRAINT "PK_ff0cf49a0a823dcf2454317e501" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_64fd2f576ab40da5547bcb151e" ON "tenant_feature"  ("tenantId") `);
    await q.query(`CREATE TABLE "feature_request" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "featureKey" character varying(60) NOT NULL, "status" character varying(12) NOT NULL DEFAULT 'PENDING', "requestedBy" character varying(12) NOT NULL, "note" character varying(500), "decidedBy" character varying(12), "decidedAt" TIMESTAMP WITH TIME ZONE, "decisionNote" character varying(500), CONSTRAINT "CHK_FEATURE_REQUEST_STATUS" CHECK ("status" IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED')), CONSTRAINT "PK_d313485f815a54d7bcef84748c0" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_cd8aaeeeec3b5189cf622a8ae8" ON "feature_request"  ("tenantId") `);
    await q.query(`CREATE INDEX "IDX_FEATURE_REQUEST_STATUS" ON "feature_request"  ("status", "createdAt") `);
    await q.query(`CREATE TABLE "feature_usage" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "featureKey" character varying(60) NOT NULL, "metric" character varying(40) NOT NULL, "period" character(7) NOT NULL, "amount" bigint NOT NULL DEFAULT '0', CONSTRAINT "UQ_FEATURE_USAGE" UNIQUE ("tenantId", "featureKey", "metric", "period"), CONSTRAINT "PK_f5b7116f8fafba341ccaf86919c" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_867011fa1cdfc3ea286c76b4f6" ON "feature_usage"  ("tenantId") `);
    await q.query(`CREATE TABLE "entitlement_event" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12), "featureKey" character varying(60), "planId" character varying(12), "action" character varying(40) NOT NULL, "actorUserId" character varying(12), "detail" jsonb NOT NULL DEFAULT '{}', CONSTRAINT "PK_7c3aba400df2e9e472d18113d5d" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_ENTITLEMENT_EVENT_TENANT" ON "entitlement_event"  ("tenantId", "createdAt") `);
    await q.query(`ALTER TABLE "plan_feature" ADD CONSTRAINT "FK_PLAN_FEATURE_PLAN" FOREIGN KEY ("planId") REFERENCES "plan"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "plan_feature" ADD CONSTRAINT "FK_PLAN_FEATURE_FEATURE" FOREIGN KEY ("featureKey") REFERENCES "feature"("key") ON DELETE CASCADE ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "tenant_feature" ADD CONSTRAINT "FK_64fd2f576ab40da5547bcb151e5" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "tenant_feature" ADD CONSTRAINT "FK_TENANT_FEATURE_FEATURE" FOREIGN KEY ("featureKey") REFERENCES "feature"("key") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "feature_request" ADD CONSTRAINT "FK_cd8aaeeeec3b5189cf622a8ae87" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "feature_request" ADD CONSTRAINT "FK_FEATURE_REQUEST_FEATURE" FOREIGN KEY ("featureKey") REFERENCES "feature"("key") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "feature_usage" ADD CONSTRAINT "FK_867011fa1cdfc3ea286c76b4f60" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    // Add-on prices are left empty (price on request): set them in Platform > Features.
    await q.query(`INSERT INTO "feature" ("key", "name", "description", "category", "addonAvailable", "trialDays", "limitKeys", "sortOrder") VALUES
      ('voucher.basic', 'Vouchers', 'Create and issue single vouchers, redeem them on the till by QR code or typed code, basic voucher report.', 'Vouchers', true, 14, '["maxActiveCampaigns"]', 100),
      ('voucher.discount', 'Discount vouchers', 'Percentage, fixed-amount, free item and buy X get Y vouchers through the promotion engine.', 'Vouchers', true, 14, '[]', 110),
      ('voucher.gift_card', 'Gift vouchers', 'Stored-value vouchers with a balance, partial use and full history.', 'Vouchers', true, 14, '[]', 120),
      ('voucher.export', 'Voucher export and printing', 'Download voucher lists as CSV (opens in Excel) and print voucher sheets with QR codes.', 'Vouchers', true, 0, '[]', 130),
      ('voucher.bulk_generation', 'Bulk voucher generation', 'Generate hundreds or thousands of unique voucher codes in one campaign.', 'Vouchers', true, 14, '["maxBatchSize","monthlyVouchers"]', 140),
      ('voucher.corporate', 'Corporate vouchers', 'Corporate accounts, agreements (prepaid, postpaid, allowance, allocation) and settlements.', 'Vouchers', true, 14, '["maxCorporateAccounts"]', 150),
      ('voucher.employee_allocation', 'Employee meal benefits', 'Employee lists, monthly allowances and individual voucher allocations for companies.', 'Vouchers', true, 14, '[]', 160),
      ('voucher.advanced_analytics', 'Voucher analytics', 'Campaign performance, branch-wise and voucher-type reports.', 'Vouchers', true, 14, '[]', 170),
      ('voucher.multi_branch', 'Multi-branch voucher campaigns', 'Campaigns limited to chosen branches across a chain.', 'Vouchers', true, 14, '["maxBranches"]', 180)`);
    await q.query(`INSERT INTO "plan_feature" ("id", "planId", "featureKey", "limits")
      SELECT substr(md5(random()::text || p.id || f.key), 1, 12), p.id, f.key, f.limits::jsonb
        FROM "plan" p
        JOIN (VALUES
          ('BUSINESS', 'voucher.basic', '{"maxActiveCampaigns": 10}'),
          ('BUSINESS', 'voucher.discount', '{}'),
          ('BUSINESS', 'voucher.gift_card', '{}'),
          ('BUSINESS', 'voucher.export', '{}'),
          ('CHAIN', 'voucher.basic', '{"maxActiveCampaigns": null}'),
          ('CHAIN', 'voucher.discount', '{}'),
          ('CHAIN', 'voucher.gift_card', '{}'),
          ('CHAIN', 'voucher.export', '{}'),
          ('CHAIN', 'voucher.bulk_generation', '{"maxBatchSize": 5000, "monthlyVouchers": 20000}'),
          ('CHAIN', 'voucher.corporate', '{"maxCorporateAccounts": null}'),
          ('CHAIN', 'voucher.employee_allocation', '{}'),
          ('CHAIN', 'voucher.advanced_analytics', '{}'),
          ('CHAIN', 'voucher.multi_branch', '{}')
        ) AS f(code, key, limits) ON f.code = p.code`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "feature_usage" DROP CONSTRAINT "FK_867011fa1cdfc3ea286c76b4f60"`);
    await q.query(`ALTER TABLE "feature_request" DROP CONSTRAINT "FK_FEATURE_REQUEST_FEATURE"`);
    await q.query(`ALTER TABLE "feature_request" DROP CONSTRAINT "FK_cd8aaeeeec3b5189cf622a8ae87"`);
    await q.query(`ALTER TABLE "tenant_feature" DROP CONSTRAINT "FK_TENANT_FEATURE_FEATURE"`);
    await q.query(`ALTER TABLE "tenant_feature" DROP CONSTRAINT "FK_64fd2f576ab40da5547bcb151e5"`);
    await q.query(`ALTER TABLE "plan_feature" DROP CONSTRAINT "FK_PLAN_FEATURE_FEATURE"`);
    await q.query(`ALTER TABLE "plan_feature" DROP CONSTRAINT "FK_PLAN_FEATURE_PLAN"`);
    await q.query(`DROP INDEX "public"."IDX_ENTITLEMENT_EVENT_TENANT"`);
    await q.query(`DROP TABLE "entitlement_event"`);
    await q.query(`DROP INDEX "public"."IDX_867011fa1cdfc3ea286c76b4f6"`);
    await q.query(`DROP TABLE "feature_usage"`);
    await q.query(`DROP INDEX "public"."IDX_FEATURE_REQUEST_STATUS"`);
    await q.query(`DROP INDEX "public"."IDX_cd8aaeeeec3b5189cf622a8ae8"`);
    await q.query(`DROP TABLE "feature_request"`);
    await q.query(`DROP INDEX "public"."IDX_64fd2f576ab40da5547bcb151e"`);
    await q.query(`DROP TABLE "tenant_feature"`);
    await q.query(`DROP TABLE "plan_feature"`);
    await q.query(`DROP TABLE "feature"`);
  }
}
