import { MigrationInterface, QueryRunner } from "typeorm";

export class AddPlatformSubscriptions1796879354084 implements MigrationInterface {
    name = 'AddPlatformSubscriptions1796879354084'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "platform_admin" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "userId" character varying(12) NOT NULL, "role" character varying(16) NOT NULL, "active" boolean NOT NULL DEFAULT true, "createdBy" character varying(12), CONSTRAINT "PK_29af1cb07abf03cfc9fe63c73bb" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "UQ_PLATFORM_ADMIN_USER" ON "platform_admin"  ("userId") `);
        await queryRunner.query(`CREATE TABLE "plan" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "code" character varying(24) NOT NULL, "name" character varying(60) NOT NULL, "currencyCode" character(3) NOT NULL DEFAULT 'LKR', "monthlyPriceMinor" bigint NOT NULL, "yearlyPriceMinor" bigint NOT NULL, "maxBranches" integer, "maxTerminals" integer, "features" jsonb NOT NULL DEFAULT '[]', "active" boolean NOT NULL DEFAULT true, "sortOrder" integer NOT NULL DEFAULT '0', CONSTRAINT "UQ_e405cbb23fb08931a48ad8c2bdb" UNIQUE ("code"), CONSTRAINT "PK_54a2b686aed3b637654bf7ddbb3" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE TABLE "subscription" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "planId" character varying(12) NOT NULL, "status" character varying(16) NOT NULL, "billingPeriod" character varying(8) NOT NULL DEFAULT 'MONTHLY', "trialEndsAt" TIMESTAMP WITH TIME ZONE, "currentPeriodEnd" TIMESTAMP WITH TIME ZONE, "graceEndsAt" TIMESTAMP WITH TIME ZONE, "reminderSentFor" TIMESTAMP WITH TIME ZONE, "cancelledAt" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_8c3e00ebd02103caa1174cd5d9d" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_c86077795cb9a3ce80d19d670a" ON "subscription"  ("tenantId") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "UQ_SUBSCRIPTION_TENANT" ON "subscription"  ("tenantId") `);
        await queryRunner.query(`CREATE TABLE "subscription_event" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "type" character varying(24) NOT NULL, "fromStatus" character varying(16), "toStatus" character varying(16), "actorUserId" character varying(12), "reason" character varying(400) NOT NULL, "data" jsonb NOT NULL DEFAULT '{}', CONSTRAINT "PK_878b79ef455c948db7f94615990" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_eb737239a5ccbc6eb018335f42" ON "subscription_event"  ("tenantId") `);
        await queryRunner.query(`CREATE INDEX "IDX_SUBSCRIPTION_EVENT_TENANT_TIME" ON "subscription_event"  ("tenantId", "createdAt") `);
        await queryRunner.query(`CREATE TABLE "subscription_payment" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "subscriptionId" character varying(12) NOT NULL, "amountMinor" bigint NOT NULL, "currencyCode" character(3) NOT NULL, "paidOn" date NOT NULL, "method" character varying(16) NOT NULL, "reference" character varying(100), "vendorInvoiceNo" character varying(60), "periodStart" TIMESTAMP WITH TIME ZONE NOT NULL, "periodEnd" TIMESTAMP WITH TIME ZONE NOT NULL, "recordedBy" character varying(12) NOT NULL, "note" character varying(400), CONSTRAINT "PK_25f8afce4159ee83cf8c6da622d" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_be09646cf72a48de3b1fd6c3c0" ON "subscription_payment"  ("tenantId") `);
        await queryRunner.query(`ALTER TABLE "subscription" ADD CONSTRAINT "FK_c86077795cb9a3ce80d19d670a5" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "subscription" ADD CONSTRAINT "FK_6b6d0e4dc88105a4a11103dd2cd" FOREIGN KEY ("planId") REFERENCES "plan"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "subscription_event" ADD CONSTRAINT "FK_eb737239a5ccbc6eb018335f421" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "subscription_payment" ADD CONSTRAINT "FK_be09646cf72a48de3b1fd6c3c0a" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);

        // Stage 13 starting data (written by hand, not generated).
        // 1) Three plans. The PRICES ARE PLACEHOLDERS: change them in Platform > Plans before selling.
        //    Amounts are in minor units (cents): 490000 = LKR 4,900.00.
        await queryRunner.query(`INSERT INTO "plan" ("id", "code", "name", "currencyCode", "monthlyPriceMinor", "yearlyPriceMinor", "maxBranches", "maxTerminals", "features", "active", "sortOrder") VALUES
            ('planstarter0', 'STARTER', 'Starter', 'LKR', 490000, 4900000, 1, 2, '["Orders and kitchen screen","Receipts","1 branch, 2 tills"]', true, 10),
            ('planbusiness', 'BUSINESS', 'Business', 'LKR', 1290000, 12900000, 3, 10, '["Everything in Starter","Stock and reports","Tax invoices","Up to 3 branches, 10 tills"]', true, 20),
            ('planchain000', 'CHAIN', 'Chain', 'LKR', 2990000, 29900000, NULL, NULL, '["Everything in Business","No branch or till limit","Priority support"]', true, 30)`);
        // 2) Every restaurant that already exists gets a subscription, so every tenant has one:
        //    suspended ones stay suspended, the rest get a 14-day Business trial.
        await queryRunner.query(`INSERT INTO "subscription" ("id", "tenantId", "planId", "status", "billingPeriod", "trialEndsAt")
            SELECT substr(md5(random()::text || t.id), 1, 12), t.id, 'planbusiness',
                   CASE WHEN t.status = 'SUSPENDED' THEN 'SUSPENDED' ELSE 'TRIAL' END, 'MONTHLY', now() + interval '14 days'
              FROM "tenant" t`);
        await queryRunner.query(`INSERT INTO "subscription_event" ("id", "tenantId", "type", "toStatus", "actorUserId", "reason", "data")
            SELECT substr(md5(random()::text || s.id), 1, 12), s."tenantId", 'STARTED', s.status, NULL,
                   'Existing restaurant given a subscription when Stage 13 was installed', '{"plan":"BUSINESS"}'
              FROM "subscription" s`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "subscription_payment" DROP CONSTRAINT "FK_be09646cf72a48de3b1fd6c3c0a"`);
        await queryRunner.query(`ALTER TABLE "subscription_event" DROP CONSTRAINT "FK_eb737239a5ccbc6eb018335f421"`);
        await queryRunner.query(`ALTER TABLE "subscription" DROP CONSTRAINT "FK_6b6d0e4dc88105a4a11103dd2cd"`);
        await queryRunner.query(`ALTER TABLE "subscription" DROP CONSTRAINT "FK_c86077795cb9a3ce80d19d670a5"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_be09646cf72a48de3b1fd6c3c0"`);
        await queryRunner.query(`DROP TABLE "subscription_payment"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_SUBSCRIPTION_EVENT_TENANT_TIME"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_eb737239a5ccbc6eb018335f42"`);
        await queryRunner.query(`DROP TABLE "subscription_event"`);
        await queryRunner.query(`DROP INDEX "public"."UQ_SUBSCRIPTION_TENANT"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_c86077795cb9a3ce80d19d670a"`);
        await queryRunner.query(`DROP TABLE "subscription"`);
        await queryRunner.query(`DROP TABLE "plan"`);
        await queryRunner.query(`DROP INDEX "public"."UQ_PLATFORM_ADMIN_USER"`);
        await queryRunner.query(`DROP TABLE "platform_admin"`);
    }

}
