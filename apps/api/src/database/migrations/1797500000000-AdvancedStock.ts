import { MigrationInterface, QueryRunner } from 'typeorm';

/** Stock batches with expiry, recipe versions and ingredient swaps. */
export class AdvancedStock1797500000000 implements MigrationInterface {
  name = 'AdvancedStock1797500000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "stock_batch" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "branchId" character varying(12) NOT NULL, "stockItemId" character varying(12) NOT NULL, "batchNo" character varying(60) NOT NULL, "expiresOn" date NOT NULL, "receivedMilli" bigint NOT NULL, "receivedAt" TIMESTAMP WITH TIME ZONE NOT NULL, "writtenOffAt" TIMESTAMP WITH TIME ZONE, "writtenOffMilli" bigint NOT NULL DEFAULT '0', "createdBy" character varying(12) NOT NULL, CONSTRAINT "CHK_STOCK_BATCH_QTY" CHECK ("receivedMilli" > 0), CONSTRAINT "PK_8e51dbafea6e2133dfb2ebe3586" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_338dce331237d7f6db479000a8" ON "stock_batch"  ("tenantId") `);
    await q.query(`CREATE INDEX "IDX_STOCK_BATCH_EXPIRY" ON "stock_batch"  ("tenantId", "branchId", "expiresOn") `);
    await q.query(`CREATE UNIQUE INDEX "UQ_STOCK_BATCH_NO" ON "stock_batch"  ("tenantId", "branchId", "stockItemId", "batchNo") `);
    await q.query(`CREATE TABLE "recipe_version" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "productId" character varying(12) NOT NULL, "version" integer NOT NULL, "lines" jsonb NOT NULL, "savedBy" character varying(12) NOT NULL, CONSTRAINT "PK_4dad06ba214a75dc23dfc138488" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_22c97d3b249d7f91fc3575e117" ON "recipe_version"  ("tenantId") `);
    await q.query(`CREATE UNIQUE INDEX "UQ_RECIPE_VERSION" ON "recipe_version"  ("tenantId", "productId", "version") `);
    await q.query(`CREATE TABLE "stock_substitution" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "stockItemId" character varying(12) NOT NULL, "substituteId" character varying(12) NOT NULL, "ratioMilli" integer NOT NULL, "note" character varying(200), "active" boolean NOT NULL DEFAULT true, CONSTRAINT "CHK_STOCK_SUBSTITUTION" CHECK ("ratioMilli" > 0 AND "stockItemId" <> "substituteId"), CONSTRAINT "PK_45b6a493ef7387ab556f9146a7b" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_15585913e1c61d787dc6a7413f" ON "stock_substitution"  ("tenantId") `);
    await q.query(`CREATE UNIQUE INDEX "UQ_STOCK_SUBSTITUTION" ON "stock_substitution"  ("tenantId", "stockItemId") WHERE "active"`);
    await q.query(`ALTER TABLE "stock_batch" ADD CONSTRAINT "FK_338dce331237d7f6db479000a81" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "recipe_version" ADD CONSTRAINT "FK_22c97d3b249d7f91fc3575e117f" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "stock_substitution" ADD CONSTRAINT "FK_15585913e1c61d787dc6a7413f4" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "stock_substitution" DROP CONSTRAINT "FK_15585913e1c61d787dc6a7413f4"`);
    await q.query(`ALTER TABLE "recipe_version" DROP CONSTRAINT "FK_22c97d3b249d7f91fc3575e117f"`);
    await q.query(`ALTER TABLE "stock_batch" DROP CONSTRAINT "FK_338dce331237d7f6db479000a81"`);
    await q.query(`DROP INDEX "public"."UQ_STOCK_SUBSTITUTION"`);
    await q.query(`DROP INDEX "public"."IDX_15585913e1c61d787dc6a7413f"`);
    await q.query(`DROP TABLE "stock_substitution"`);
    await q.query(`DROP INDEX "public"."UQ_RECIPE_VERSION"`);
    await q.query(`DROP INDEX "public"."IDX_22c97d3b249d7f91fc3575e117"`);
    await q.query(`DROP TABLE "recipe_version"`);
    await q.query(`DROP INDEX "public"."UQ_STOCK_BATCH_NO"`);
    await q.query(`DROP INDEX "public"."IDX_STOCK_BATCH_EXPIRY"`);
    await q.query(`DROP INDEX "public"."IDX_338dce331237d7f6db479000a8"`);
    await q.query(`DROP TABLE "stock_batch"`);
  }
}
