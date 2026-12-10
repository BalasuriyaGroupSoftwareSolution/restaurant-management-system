import { MigrationInterface, QueryRunner } from "typeorm";

export class AddPlatformInvoicesUpdatesBackups1796883248647 implements MigrationInterface {
    name = 'AddPlatformInvoicesUpdatesBackups1796883248647'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "subscription_invoice" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "subscriptionId" character varying(12) NOT NULL, "invoiceNo" character varying(40) NOT NULL, "vendorInvoiceNo" character varying(60), "amountMinor" bigint NOT NULL, "currencyCode" character(3) NOT NULL, "periods" integer NOT NULL DEFAULT '1', "billingPeriod" character varying(8) NOT NULL, "periodStart" TIMESTAMP WITH TIME ZONE NOT NULL, "periodEnd" TIMESTAMP WITH TIME ZONE NOT NULL, "dueDate" date NOT NULL, "issuedAt" TIMESTAMP WITH TIME ZONE NOT NULL, "paidAt" TIMESTAMP WITH TIME ZONE, "status" character varying(12) NOT NULL, "paymentId" character varying(12), "issuedBy" character varying(12), "note" character varying(400), CONSTRAINT "PK_9bdc6c5a044ba2044407cc61130" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_aaaf8a678ac1f7cb76d2f4db0d" ON "subscription_invoice"  ("tenantId") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "UQ_SUBSCRIPTION_INVOICE_NO" ON "subscription_invoice"  ("invoiceNo") `);
        await queryRunner.query(`CREATE TABLE "pos_release" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "version" character varying(32) NOT NULL, "channel" character varying(24) NOT NULL DEFAULT 'stable', "fileName" character varying(160) NOT NULL, "downloadUrl" character varying(500) NOT NULL, "sha512" character varying(128) NOT NULL, "sha256" character varying(64), "sizeBytes" bigint, "releaseNotes" character varying(2000), "mandatory" boolean NOT NULL DEFAULT false, "active" boolean NOT NULL DEFAULT true, "publishedAt" TIMESTAMP WITH TIME ZONE NOT NULL, "publishedByUserId" character varying(12), CONSTRAINT "PK_82571bb55ac6d036bbdef67682e" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE UNIQUE INDEX "UQ_POS_RELEASE_VERSION_CHANNEL" ON "pos_release"  ("version", "channel") `);
        await queryRunner.query(`CREATE TABLE "database_backup" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "status" character varying(16) NOT NULL, "trigger" character varying(16) NOT NULL, "method" character varying(16) NOT NULL DEFAULT 'pg_dump', "databaseKey" character varying(260), "databaseBytes" bigint, "databaseSha256" character varying(64), "documentsKey" character varying(260), "documentsBytes" bigint, "documentsSha256" character varying(64), "taxDocumentCount" integer NOT NULL DEFAULT '0', "durationMs" integer NOT NULL DEFAULT '0', "prunedCount" integer NOT NULL DEFAULT '0', "error" character varying(1000), "triggeredByUserId" character varying(12), CONSTRAINT "PK_011db7ba1daaeb11b585ee17b04" PRIMARY KEY ("id"))`);
        await queryRunner.query(`ALTER TABLE "terminal" ADD "appVersion" character varying(32)`);
        await queryRunner.query(`ALTER TABLE "subscription_payment" ADD "invoiceId" character varying(12)`);
        await queryRunner.query(`ALTER TABLE "subscription_invoice" ADD CONSTRAINT "FK_aaaf8a678ac1f7cb76d2f4db0dc" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "subscription_invoice" DROP CONSTRAINT "FK_aaaf8a678ac1f7cb76d2f4db0dc"`);
        await queryRunner.query(`ALTER TABLE "subscription_payment" DROP COLUMN "invoiceId"`);
        await queryRunner.query(`ALTER TABLE "terminal" DROP COLUMN "appVersion"`);
        await queryRunner.query(`DROP TABLE "database_backup"`);
        await queryRunner.query(`DROP INDEX "public"."UQ_POS_RELEASE_VERSION_CHANNEL"`);
        await queryRunner.query(`DROP TABLE "pos_release"`);
        await queryRunner.query(`DROP INDEX "public"."UQ_SUBSCRIPTION_INVOICE_NO"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_aaaf8a678ac1f7cb76d2f4db0d"`);
        await queryRunner.query(`DROP TABLE "subscription_invoice"`);
    }

}
