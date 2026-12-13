import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Gift voucher sales on the till (voucher work, follow-up):
 * - voucher_campaign.tillSale: tills may sell this campaign's vouchers.
 * - voucher_sale: one row per voucher sold on a till (cash or card). The money
 *   is owed to the customer until the voucher is used; it is not a sale.
 * Generated from the entities on a scratch database, so names match.
 */
export class AddVoucherTillSales1797220000000 implements MigrationInterface {
  name = 'AddVoucherTillSales1797220000000';

    public async up(q: QueryRunner): Promise<void> {
        await q.query(`CREATE TABLE "voucher_sale" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "posSaleId" character varying(40) NOT NULL, "campaignId" character varying(12) NOT NULL, "voucherId" character varying(12) NOT NULL, "branchId" character varying(12) NOT NULL, "terminalId" character varying(12) NOT NULL, "staffMemberId" character varying(40), "shiftId" character varying(40), "method" character varying(8) NOT NULL, "amountMinor" bigint NOT NULL, "soldAt" TIMESTAMP WITH TIME ZONE NOT NULL, "status" character varying(8) NOT NULL DEFAULT 'VALID', "voidedAt" TIMESTAMP WITH TIME ZONE, "voidReason" character varying(200), CONSTRAINT "UQ_VOUCHER_SALE_POS" UNIQUE ("tenantId", "posSaleId"), CONSTRAINT "CHK_VOUCHER_SALE_STATUS" CHECK ("status" IN ('VALID', 'VOIDED')), CONSTRAINT "CHK_VOUCHER_SALE_METHOD" CHECK ("method" IN ('CASH', 'CARD')), CONSTRAINT "PK_be3b5f721fd67e80b3aa6480ae7" PRIMARY KEY ("id"))`);
        await q.query(`CREATE INDEX "IDX_6903e8824fb1a60c42dfb44a1e" ON "voucher_sale"  ("tenantId") `);
        await q.query(`CREATE INDEX "IDX_VOUCHER_SALE_TIME" ON "voucher_sale"  ("tenantId", "soldAt") `);
        await q.query(`ALTER TABLE "voucher_campaign" ADD "tillSale" boolean NOT NULL DEFAULT false`);
        await q.query(`ALTER TABLE "voucher_sale" ADD CONSTRAINT "FK_6903e8824fb1a60c42dfb44a1e1" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await q.query(`ALTER TABLE "voucher_sale" ADD CONSTRAINT "FK_VOUCHER_SALE_VOUCHER" FOREIGN KEY ("voucherId") REFERENCES "voucher"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    }

    public async down(q: QueryRunner): Promise<void> {
        await q.query(`ALTER TABLE "voucher_sale" DROP CONSTRAINT "FK_VOUCHER_SALE_VOUCHER"`);
        await q.query(`ALTER TABLE "voucher_sale" DROP CONSTRAINT "FK_6903e8824fb1a60c42dfb44a1e1"`);
        await q.query(`ALTER TABLE "voucher_campaign" DROP COLUMN "tillSale"`);
        await q.query(`DROP INDEX "public"."IDX_VOUCHER_SALE_TIME"`);
        await q.query(`DROP INDEX "public"."IDX_6903e8824fb1a60c42dfb44a1e"`);
        await q.query(`DROP TABLE "voucher_sale"`);
    }
}
