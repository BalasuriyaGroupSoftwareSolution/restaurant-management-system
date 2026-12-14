import { MigrationInterface, QueryRunner } from 'typeorm';

/** Phase 5, cash and finance: expense categories, the branch cash book (expenses and petty cash top-ups) and card settlements. */
export class AddFinance1797420000000 implements MigrationInterface {
  name = 'AddFinance1797420000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "expense_category" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "name" character varying(60) NOT NULL, "archivedAt" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_478b68a9314d8787fb3763a2298" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_37504e920ee5ca46a4000b89da" ON "expense_category"  ("tenantId") `);
    await q.query(`CREATE UNIQUE INDEX "UQ_EXPENSE_CATEGORY_NAME" ON "expense_category"  ("tenantId", "name") `);
    await q.query(`CREATE TABLE "expense" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "branchId" character varying(12) NOT NULL, "kind" character varying(8) NOT NULL, "categoryId" character varying(12), "date" date NOT NULL, "amountMinor" bigint NOT NULL, "method" character varying(12) NOT NULL, "payee" character varying(100), "note" character varying(300), "createdBy" character varying(12) NOT NULL, "voidedAt" TIMESTAMP WITH TIME ZONE, "voidReason" character varying(300), CONSTRAINT "CHK_EXPENSE_CATEGORY" CHECK ("kind" = 'TOP_UP' OR "categoryId" IS NOT NULL), CONSTRAINT "CHK_EXPENSE_METHOD" CHECK ("method" IN ('PETTY_CASH', 'BANK', 'CARD')), CONSTRAINT "CHK_EXPENSE_KIND" CHECK ("kind" IN ('EXPENSE', 'TOP_UP')), CONSTRAINT "CHK_EXPENSE_AMOUNT" CHECK ("amountMinor" > 0), CONSTRAINT "PK_edd925b450e13ea36197c9590fc" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_6d171c9d5f81095436b99da5e6" ON "expense"  ("tenantId") `);
    await q.query(`CREATE INDEX "IDX_EXPENSE_BRANCH_DATE" ON "expense"  ("tenantId", "branchId", "date") `);
    await q.query(`CREATE TABLE "payment_settlement" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "branchId" character varying(12) NOT NULL, "salesDate" date NOT NULL, "receivedOn" date NOT NULL, "provider" character varying(60) NOT NULL, "amountMinor" bigint NOT NULL, "feeMinor" bigint NOT NULL DEFAULT '0', "reference" character varying(100), "createdBy" character varying(12) NOT NULL, "voidedAt" TIMESTAMP WITH TIME ZONE, CONSTRAINT "CHK_SETTLEMENT_AMOUNTS" CHECK ("amountMinor" >= 0 AND "feeMinor" >= 0), CONSTRAINT "PK_579889e406233523c14c04ef3ad" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_88b28ac1b638b98ef09c1c519c" ON "payment_settlement"  ("tenantId") `);
    await q.query(`CREATE INDEX "IDX_SETTLEMENT_BRANCH_DATE" ON "payment_settlement"  ("tenantId", "branchId", "salesDate") `);
    await q.query(`ALTER TABLE "expense_category" ADD CONSTRAINT "FK_37504e920ee5ca46a4000b89da5" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "expense" ADD CONSTRAINT "FK_6d171c9d5f81095436b99da5e62" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "payment_settlement" ADD CONSTRAINT "FK_88b28ac1b638b98ef09c1c519c9" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "payment_settlement" DROP CONSTRAINT "FK_88b28ac1b638b98ef09c1c519c9"`);
    await q.query(`ALTER TABLE "expense" DROP CONSTRAINT "FK_6d171c9d5f81095436b99da5e62"`);
    await q.query(`ALTER TABLE "expense_category" DROP CONSTRAINT "FK_37504e920ee5ca46a4000b89da5"`);
    await q.query(`DROP INDEX "public"."IDX_SETTLEMENT_BRANCH_DATE"`);
    await q.query(`DROP TABLE "payment_settlement"`);
    await q.query(`DROP INDEX "public"."IDX_EXPENSE_BRANCH_DATE"`);
    await q.query(`DROP TABLE "expense"`);
    await q.query(`DROP INDEX "public"."UQ_EXPENSE_CATEGORY_NAME"`);
    await q.query(`DROP TABLE "expense_category"`);
  }
}
