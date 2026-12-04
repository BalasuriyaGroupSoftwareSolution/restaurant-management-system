import { MigrationInterface, QueryRunner } from "typeorm";

export class AddTaxDocuments1796417584165 implements MigrationInterface {
    name = 'AddTaxDocuments1796417584165'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "tax_document" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "branchId" character varying(12) NOT NULL, "type" character varying(20) NOT NULL, "documentNumber" character varying(40) NOT NULL, "seriesCode" character varying(15) NOT NULL, "seq" integer NOT NULL, "salesOrderId" character varying(12) NOT NULL, "receiptNo" character varying(32) NOT NULL, "relatesToId" character varying(12), "relatesToNumber" character varying(40), "reason" character varying(300), "issueDate" date NOT NULL, "supplyDate" date NOT NULL, "issuedAt" TIMESTAMP WITH TIME ZONE NOT NULL, "issuedBy" character varying(12) NOT NULL, "supplier" jsonb NOT NULL, "buyer" jsonb NOT NULL, "lines" jsonb NOT NULL, "otherLines" jsonb NOT NULL, "breakdown" jsonb NOT NULL, "netMinor" bigint NOT NULL, "taxMinor" bigint NOT NULL, "totalMinor" bigint NOT NULL, "currencyCode" character varying(3) NOT NULL, "packVersion" character varying(32) NOT NULL, CONSTRAINT "PK_c3a0dda8a5333fa885f745e7fff" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_7d5791e5125325898c525cfafc" ON "tax_document"  ("tenantId") `);
        await queryRunner.query(`CREATE INDEX "IDX_TAX_DOCUMENT_ORDER" ON "tax_document"  ("tenantId", "salesOrderId") `);
        await queryRunner.query(`CREATE INDEX "IDX_TAX_DOCUMENT_BRANCH_DATE" ON "tax_document"  ("tenantId", "branchId", "issueDate") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "UQ_TAX_DOCUMENT_ONE_CREDIT" ON "tax_document"  ("tenantId", "relatesToId") WHERE "type" = 'CREDIT_NOTE'`);
        await queryRunner.query(`CREATE UNIQUE INDEX "UQ_TAX_DOCUMENT_SERIES_SEQ" ON "tax_document"  ("tenantId", "type", "seriesCode", "seq") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "UQ_TAX_DOCUMENT_NUMBER" ON "tax_document"  ("tenantId", "documentNumber") `);
        await queryRunner.query(`CREATE TABLE "document_counter" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "branchId" character varying(12) NOT NULL, "type" character varying(20) NOT NULL, "seriesCode" character varying(15) NOT NULL, "lastSeq" integer NOT NULL DEFAULT '0', CONSTRAINT "PK_58445d1198d2a87ab35cc1c97c9" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_529d2ffb6bc6d4b0bedcdd6c21" ON "document_counter"  ("tenantId") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "UQ_DOCUMENT_COUNTER_SERIES" ON "document_counter"  ("tenantId", "type", "seriesCode") `);
        await queryRunner.query(`CREATE TABLE "invoice_request" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "branchId" character varying(12) NOT NULL, "salesOrderId" character varying(12) NOT NULL, "receiptNo" character varying(32) NOT NULL, "source" character varying(10) NOT NULL, "kind" character varying(20) NOT NULL, "buyerTin" character varying(20), "buyerName" character varying(200) NOT NULL, "buyerAddress" character varying(400) NOT NULL, "requestedBy" character varying(36) NOT NULL, "requestedAt" TIMESTAMP WITH TIME ZONE NOT NULL, "status" character varying(12) NOT NULL, "problem" character varying(400), "documentId" character varying(12), CONSTRAINT "PK_22cdfda271d93a75b022c2734ce" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_df51713309a6eafe7c6937f9b1" ON "invoice_request"  ("tenantId") `);
        await queryRunner.query(`CREATE INDEX "IDX_INVOICE_REQUEST_OPEN" ON "invoice_request"  ("tenantId", "branchId", "status") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "UQ_INVOICE_REQUEST_TILL" ON "invoice_request"  ("tenantId", "salesOrderId") WHERE "source" = 'TILL'`);
        await queryRunner.query(`CREATE TABLE "ramis_transmission" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "documentId" character varying(12) NOT NULL, "branchId" character varying(12) NOT NULL, "status" character varying(16) NOT NULL, "attempts" integer NOT NULL DEFAULT '0', "nextAttemptAt" TIMESTAMP WITH TIME ZONE, "lastAttemptAt" TIMESTAMP WITH TIME ZONE, "lastError" character varying(400), "reference" character varying(100), "completedAt" TIMESTAMP WITH TIME ZONE, "filedBy" character varying(12), CONSTRAINT "PK_ee39b6ecf35e1a5711078ee1886" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_d1cd15c3a301804d0c352415ac" ON "ramis_transmission"  ("tenantId") `);
        await queryRunner.query(`CREATE INDEX "IDX_RAMIS_TRANSMISSION_DUE" ON "ramis_transmission"  ("status", "nextAttemptAt") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "UQ_RAMIS_TRANSMISSION_DOCUMENT" ON "ramis_transmission"  ("documentId") `);
        await queryRunner.query(`CREATE TABLE "ramis_exception" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "kind" character varying(16) NOT NULL, "startedAt" TIMESTAMP WITH TIME ZONE NOT NULL, "endedAt" TIMESTAMP WITH TIME ZONE, "documentIds" jsonb NOT NULL DEFAULT '[]', "detail" character varying(1000) NOT NULL, "confirmedBy" character varying(12), CONSTRAINT "PK_1e1aa08aba5549e3e22067ea650" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_dcddcc12c16e700bc353b722ea" ON "ramis_exception"  ("tenantId") `);
        await queryRunner.query(`CREATE INDEX "IDX_RAMIS_EXCEPTION_OPEN" ON "ramis_exception"  ("tenantId", "kind", "endedAt") `);
        await queryRunner.query(`ALTER TABLE "tax_document" ADD CONSTRAINT "FK_7d5791e5125325898c525cfafc5" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "document_counter" ADD CONSTRAINT "FK_529d2ffb6bc6d4b0bedcdd6c21d" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "invoice_request" ADD CONSTRAINT "FK_df51713309a6eafe7c6937f9b16" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "ramis_transmission" ADD CONSTRAINT "FK_d1cd15c3a301804d0c352415ac7" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "ramis_exception" ADD CONSTRAINT "FK_dcddcc12c16e700bc353b722ea4" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        // Issued documents are never changed or deleted (VAT Act s.20(4) keeps them for 5 years;
        // a mistake is corrected with a credit note). Enforced here, not only in the code.
        await queryRunner.query(`CREATE OR REPLACE FUNCTION tax_document_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
            BEGIN
                RAISE EXCEPTION 'tax_document % is issued and cannot be changed or deleted; issue a credit note instead', OLD."documentNumber"
                    USING ERRCODE = 'restrict_violation';
            END $$`);
        await queryRunner.query(`CREATE TRIGGER tax_document_no_update BEFORE UPDATE OR DELETE ON "tax_document" FOR EACH ROW EXECUTE FUNCTION tax_document_immutable()`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`DROP TRIGGER tax_document_no_update ON "tax_document"`);
        await queryRunner.query(`DROP FUNCTION IF EXISTS tax_document_immutable()`);
        await queryRunner.query(`ALTER TABLE "ramis_exception" DROP CONSTRAINT "FK_dcddcc12c16e700bc353b722ea4"`);
        await queryRunner.query(`ALTER TABLE "ramis_transmission" DROP CONSTRAINT "FK_d1cd15c3a301804d0c352415ac7"`);
        await queryRunner.query(`ALTER TABLE "invoice_request" DROP CONSTRAINT "FK_df51713309a6eafe7c6937f9b16"`);
        await queryRunner.query(`ALTER TABLE "document_counter" DROP CONSTRAINT "FK_529d2ffb6bc6d4b0bedcdd6c21d"`);
        await queryRunner.query(`ALTER TABLE "tax_document" DROP CONSTRAINT "FK_7d5791e5125325898c525cfafc5"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_RAMIS_EXCEPTION_OPEN"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_dcddcc12c16e700bc353b722ea"`);
        await queryRunner.query(`DROP TABLE "ramis_exception"`);
        await queryRunner.query(`DROP INDEX "public"."UQ_RAMIS_TRANSMISSION_DOCUMENT"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_RAMIS_TRANSMISSION_DUE"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_d1cd15c3a301804d0c352415ac"`);
        await queryRunner.query(`DROP TABLE "ramis_transmission"`);
        await queryRunner.query(`DROP INDEX "public"."UQ_INVOICE_REQUEST_TILL"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_INVOICE_REQUEST_OPEN"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_df51713309a6eafe7c6937f9b1"`);
        await queryRunner.query(`DROP TABLE "invoice_request"`);
        await queryRunner.query(`DROP INDEX "public"."UQ_DOCUMENT_COUNTER_SERIES"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_529d2ffb6bc6d4b0bedcdd6c21"`);
        await queryRunner.query(`DROP TABLE "document_counter"`);
        await queryRunner.query(`DROP INDEX "public"."UQ_TAX_DOCUMENT_NUMBER"`);
        await queryRunner.query(`DROP INDEX "public"."UQ_TAX_DOCUMENT_SERIES_SEQ"`);
        await queryRunner.query(`DROP INDEX "public"."UQ_TAX_DOCUMENT_ONE_CREDIT"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_TAX_DOCUMENT_BRANCH_DATE"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_TAX_DOCUMENT_ORDER"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_7d5791e5125325898c525cfafc"`);
        await queryRunner.query(`DROP TABLE "tax_document"`);
    }

}
