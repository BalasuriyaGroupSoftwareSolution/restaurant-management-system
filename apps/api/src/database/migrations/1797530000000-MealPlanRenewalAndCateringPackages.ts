import { MigrationInterface, QueryRunner } from 'typeorm';

/** Meal plans that renew by themselves; catering packages per guest. */
export class MealPlanRenewalAndCateringPackages1797530000000 implements MigrationInterface {
  name = 'MealPlanRenewalAndCateringPackages1797530000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "catering_package" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "name" character varying(80) NOT NULL, "description" character varying(500), "pricePerGuestMinor" bigint NOT NULL, "minGuests" integer NOT NULL DEFAULT '1', "items" jsonb NOT NULL, "active" boolean NOT NULL DEFAULT true, CONSTRAINT "CHK_CATERING_PACKAGE_NUMBERS" CHECK ("pricePerGuestMinor" >= 0 AND "minGuests" > 0), CONSTRAINT "PK_25d5f7030811729d88ba0e09b3e" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_62f7b82cc798f4313dd68fc199" ON "catering_package"  ("tenantId") `);
    await q.query(`CREATE UNIQUE INDEX "UQ_CATERING_PACKAGE_NAME" ON "catering_package"  ("tenantId", "name") `);
    await q.query(`ALTER TABLE "meal_plan_subscription" ADD "autoRenew" boolean NOT NULL DEFAULT false`);
    await q.query(`ALTER TABLE "meal_plan_subscription" ADD "renewalOf" character varying(12)`);
    await q.query(`ALTER TABLE "meal_plan_subscription" ADD "dueMinor" bigint NOT NULL DEFAULT '0'`);
    await q.query(`ALTER TABLE "meal_plan_subscription" DROP CONSTRAINT "CHK_MEAL_SUB_STATUS"`);
    await q.query(`ALTER TABLE "meal_plan_subscription" ALTER COLUMN "status" TYPE character varying(16)`);
    await q.query(`CREATE INDEX "IDX_MEAL_SUB_RENEW" ON "meal_plan_subscription"  ("autoRenew", "status") `);
    await q.query(`CREATE UNIQUE INDEX "UQ_MEAL_SUB_RENEWAL" ON "meal_plan_subscription"  ("renewalOf") WHERE "renewalOf" IS NOT NULL`);
    await q.query(`ALTER TABLE "meal_plan_subscription" ADD CONSTRAINT "CHK_MEAL_SUB_STATUS" CHECK ("status" IN ('ACTIVE', 'AWAITING_PAYMENT', 'CANCELLED'))`);
    await q.query(`ALTER TABLE "catering_package" ADD CONSTRAINT "FK_62f7b82cc798f4313dd68fc1991" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "catering_package" DROP CONSTRAINT "FK_62f7b82cc798f4313dd68fc1991"`);
    await q.query(`ALTER TABLE "meal_plan_subscription" DROP CONSTRAINT "CHK_MEAL_SUB_STATUS"`);
    await q.query(`DROP INDEX "public"."UQ_MEAL_SUB_RENEWAL"`);
    await q.query(`DROP INDEX "public"."IDX_MEAL_SUB_RENEW"`);
    await q.query(`UPDATE "meal_plan_subscription" SET status = 'CANCELLED' WHERE status = 'AWAITING_PAYMENT'`);
    await q.query(`ALTER TABLE "meal_plan_subscription" ALTER COLUMN "status" TYPE character varying(12)`);
    await q.query(`ALTER TABLE "meal_plan_subscription" ADD CONSTRAINT "CHK_MEAL_SUB_STATUS" CHECK (((status)::text = ANY ((ARRAY['ACTIVE'::character varying, 'CANCELLED'::character varying])::text[])))`);
    await q.query(`ALTER TABLE "meal_plan_subscription" DROP COLUMN "dueMinor"`);
    await q.query(`ALTER TABLE "meal_plan_subscription" DROP COLUMN "renewalOf"`);
    await q.query(`ALTER TABLE "meal_plan_subscription" DROP COLUMN "autoRenew"`);
    await q.query(`DROP INDEX "public"."UQ_CATERING_PACKAGE_NAME"`);
    await q.query(`DROP INDEX "public"."IDX_62f7b82cc798f4313dd68fc199"`);
    await q.query(`DROP TABLE "catering_package"`);
  }
}
