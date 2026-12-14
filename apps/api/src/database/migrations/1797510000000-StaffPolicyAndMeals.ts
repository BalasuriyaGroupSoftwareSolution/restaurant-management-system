import { MigrationInterface, QueryRunner } from 'typeorm';

/** Overtime rules, meal allowance and the staff meal ledger. */
export class StaffPolicyAndMeals1797510000000 implements MigrationInterface {
  name = 'StaffPolicyAndMeals1797510000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "staff_policy" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "dailyOvertimeAfterMinutes" integer, "weeklyOvertimeAfterMinutes" integer, "mealAllowancePerDayMinor" bigint NOT NULL DEFAULT '0', CONSTRAINT "PK_d3a5c3c069543f2cd134f753123" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_ec61e7de6f4cca30b59d235c86" ON "staff_policy"  ("tenantId") `);
    await q.query(`CREATE UNIQUE INDEX "UQ_STAFF_POLICY" ON "staff_policy"  ("tenantId") `);
    await q.query(`CREATE TABLE "staff_meal" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "branchId" character varying(12) NOT NULL, "staffMemberId" character varying(12) NOT NULL, "date" date NOT NULL, "valueMinor" bigint NOT NULL, "note" character varying(200), "reversalOf" character varying(12), "recordedBy" character varying(12) NOT NULL, CONSTRAINT "PK_5b52005f2752d13e8cf1213b42a" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_d19ed89269fc13d60d178d62e1" ON "staff_meal"  ("tenantId") `);
    await q.query(`CREATE UNIQUE INDEX "UQ_STAFF_MEAL_REVERSAL" ON "staff_meal"  ("tenantId", "reversalOf") WHERE "reversalOf" IS NOT NULL`);
    await q.query(`CREATE INDEX "IDX_STAFF_MEAL_DATE" ON "staff_meal"  ("tenantId", "branchId", "date") `);
    await q.query(`ALTER TABLE "staff_policy" ADD CONSTRAINT "FK_ec61e7de6f4cca30b59d235c86b" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "staff_meal" ADD CONSTRAINT "FK_d19ed89269fc13d60d178d62e14" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "staff_meal" DROP CONSTRAINT "FK_d19ed89269fc13d60d178d62e14"`);
    await q.query(`ALTER TABLE "staff_policy" DROP CONSTRAINT "FK_ec61e7de6f4cca30b59d235c86b"`);
    await q.query(`DROP INDEX "public"."IDX_STAFF_MEAL_DATE"`);
    await q.query(`DROP INDEX "public"."UQ_STAFF_MEAL_REVERSAL"`);
    await q.query(`DROP INDEX "public"."IDX_d19ed89269fc13d60d178d62e1"`);
    await q.query(`DROP TABLE "staff_meal"`);
    await q.query(`DROP INDEX "public"."UQ_STAFF_POLICY"`);
    await q.query(`DROP INDEX "public"."IDX_ec61e7de6f4cca30b59d235c86"`);
    await q.query(`DROP TABLE "staff_policy"`);
  }
}
