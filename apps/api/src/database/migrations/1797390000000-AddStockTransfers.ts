import { MigrationInterface, QueryRunner } from 'typeorm';

/** Phase 3, advanced stock: transfers between branches; transfer movements point at their transfer. */
export class AddStockTransfers1797390000000 implements MigrationInterface {
  name = 'AddStockTransfers1797390000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "stock_transfer" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "number" character varying(16) NOT NULL, "fromBranchId" character varying(12) NOT NULL, "toBranchId" character varying(12) NOT NULL, "lines" jsonb NOT NULL, "note" character varying(300), "by" character varying(12) NOT NULL, "at" TIMESTAMP WITH TIME ZONE NOT NULL, CONSTRAINT "CHK_STOCK_TRANSFER_BRANCHES" CHECK ("fromBranchId" <> "toBranchId"), CONSTRAINT "PK_b6165ea3cc5b8062e7eaa1bd44d" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_76ee7da620e47ffc674d2aadd7" ON "stock_transfer"  ("tenantId") `);
    await q.query(`CREATE INDEX "IDX_STOCK_TRANSFER_AT" ON "stock_transfer"  ("tenantId", "at") `);
    await q.query(`CREATE UNIQUE INDEX "UQ_STOCK_TRANSFER_NUMBER" ON "stock_transfer"  ("tenantId", "number") `);
    await q.query(`ALTER TABLE "stock_movement" ADD "stockTransferId" character varying(12)`);
    await q.query(`ALTER TABLE "stock_transfer" ADD CONSTRAINT "FK_76ee7da620e47ffc674d2aadd77" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "stock_transfer" DROP CONSTRAINT "FK_76ee7da620e47ffc674d2aadd77"`);
    await q.query(`ALTER TABLE "stock_movement" DROP COLUMN "stockTransferId"`);
    await q.query(`DROP INDEX "public"."UQ_STOCK_TRANSFER_NUMBER"`);
    await q.query(`DROP INDEX "public"."IDX_STOCK_TRANSFER_AT"`);
    await q.query(`DROP TABLE "stock_transfer"`);
  }
}
