import { MigrationInterface, QueryRunner } from 'typeorm';

/** Phase 2, tables: floor plans (areas of a branch) and the tables on them. */
export class AddFloorPlansAndTables1797360000000 implements MigrationInterface {
  name = 'AddFloorPlansAndTables1797360000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "floor_plan" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "branchId" character varying(12) NOT NULL, "name" character varying(60) NOT NULL, "width" integer NOT NULL DEFAULT '12', "height" integer NOT NULL DEFAULT '8', "sortOrder" integer NOT NULL DEFAULT '0', "archivedAt" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_d16cdd3e52f897258d1587ef65c" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_adeddfe44553ef93947872d3b0" ON "floor_plan"  ("tenantId") `);
    await q.query(`CREATE INDEX "IDX_FLOOR_PLAN_BRANCH" ON "floor_plan"  ("tenantId", "branchId") `);
    await q.query(`CREATE TABLE "dining_table" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "branchId" character varying(12) NOT NULL, "floorPlanId" character varying(12) NOT NULL, "label" character varying(20) NOT NULL, "seats" integer NOT NULL DEFAULT '4', "shape" character varying(8) NOT NULL DEFAULT 'SQUARE', "x" integer NOT NULL DEFAULT '0', "y" integer NOT NULL DEFAULT '0', "w" integer NOT NULL DEFAULT '1', "h" integer NOT NULL DEFAULT '1', "archivedAt" TIMESTAMP WITH TIME ZONE, CONSTRAINT "CHK_DINING_TABLE_SHAPE" CHECK ("shape" IN ('SQUARE', 'ROUND', 'LONG')), CONSTRAINT "CHK_DINING_TABLE_SEATS" CHECK ("seats" >= 1 AND "seats" <= 100), CONSTRAINT "PK_9cda64d0a87f52f72a2fd760002" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_535a2a21318480d3873f4adbd7" ON "dining_table"  ("tenantId") `);
    await q.query(`CREATE UNIQUE INDEX "UQ_DINING_TABLE_LABEL" ON "dining_table"  ("tenantId", "branchId", "label") WHERE "archivedAt" IS NULL`);
    await q.query(`ALTER TABLE "floor_plan" ADD CONSTRAINT "FK_adeddfe44553ef93947872d3b05" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "dining_table" ADD CONSTRAINT "FK_535a2a21318480d3873f4adbd7f" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "dining_table" DROP CONSTRAINT "FK_535a2a21318480d3873f4adbd7f"`);
    await q.query(`ALTER TABLE "floor_plan" DROP CONSTRAINT "FK_adeddfe44553ef93947872d3b05"`);
    await q.query(`DROP INDEX "public"."UQ_DINING_TABLE_LABEL"`);
    await q.query(`DROP INDEX "public"."IDX_535a2a21318480d3873f4adbd7"`);
    await q.query(`DROP TABLE "dining_table"`);
    await q.query(`DROP INDEX "public"."IDX_FLOOR_PLAN_BRANCH"`);
    await q.query(`DROP INDEX "public"."IDX_adeddfe44553ef93947872d3b0"`);
    await q.query(`DROP TABLE "floor_plan"`);
  }
}
