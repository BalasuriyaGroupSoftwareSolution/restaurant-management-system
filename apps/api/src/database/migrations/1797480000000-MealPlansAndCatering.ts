import { MigrationInterface, QueryRunner } from 'typeorm';

/** Phase 7: meal plans (plans, customers' plans, uses) and catering orders. */
export class MealPlansAndCatering1797480000000 implements MigrationInterface {
  name = 'MealPlansAndCatering1797480000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "meal_plan" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "name" character varying(80) NOT NULL, "description" character varying(300), "meals" integer NOT NULL, "validDays" integer NOT NULL, "priceMinor" bigint NOT NULL, "active" boolean NOT NULL DEFAULT true, CONSTRAINT "CHK_MEAL_PLAN_NUMBERS" CHECK ("meals" > 0 AND "validDays" > 0 AND "priceMinor" >= 0), CONSTRAINT "PK_b526e5597b340a2c47380a5033d" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_f63beb46795b79a28cf6068b49" ON "meal_plan"  ("tenantId") `);
    await q.query(`CREATE UNIQUE INDEX "UQ_MEAL_PLAN_NAME" ON "meal_plan"  ("tenantId", "name") `);
    await q.query(`CREATE TABLE "meal_plan_subscription" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "number" character varying(12) NOT NULL, "planId" character varying(12) NOT NULL, "planName" character varying(80) NOT NULL, "branchId" character varying(12) NOT NULL, "customerId" character varying(12), "customerName" character varying(120) NOT NULL, "customerPhone" character varying(30) NOT NULL, "mealsTotal" integer NOT NULL, "mealsUsed" integer NOT NULL DEFAULT '0', "paidMinor" bigint NOT NULL, "paymentMethod" character varying(16) NOT NULL, "paymentReference" character varying(60), "startsOn" date NOT NULL, "endsOn" date NOT NULL, "status" character varying(12) NOT NULL DEFAULT 'ACTIVE', "cancelReason" character varying(300), "createdBy" character varying(12), CONSTRAINT "CHK_MEAL_SUB_STATUS" CHECK ("status" IN ('ACTIVE', 'CANCELLED')), CONSTRAINT "PK_7d65458eaac844f48d93e758e53" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_4ea650496707cca6ab877ee463" ON "meal_plan_subscription"  ("tenantId") `);
    await q.query(`CREATE INDEX "IDX_MEAL_SUB_PHONE" ON "meal_plan_subscription"  ("tenantId", "customerPhone") `);
    await q.query(`CREATE UNIQUE INDEX "UQ_MEAL_SUB_NUMBER" ON "meal_plan_subscription"  ("tenantId", "number") `);
    await q.query(`CREATE TABLE "meal_plan_use" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "subscriptionId" character varying(12) NOT NULL, "branchId" character varying(12) NOT NULL, "meals" integer NOT NULL, "reverses" character varying(12), "note" character varying(200), "createdBy" character varying(12), CONSTRAINT "CHK_MEAL_USE_MEALS" CHECK ("meals" <> 0), CONSTRAINT "PK_facaacd5be8a113e5deb08a7c89" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_35f30d5628187b46b2cbfdf5ff" ON "meal_plan_use"  ("tenantId") `);
    await q.query(`CREATE INDEX "IDX_MEAL_USE_SUB" ON "meal_plan_use"  ("tenantId", "subscriptionId", "createdAt") `);
    await q.query(`CREATE TABLE "catering_order" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "number" character varying(12) NOT NULL, "branchId" character varying(12) NOT NULL, "customerName" character varying(120) NOT NULL, "customerPhone" character varying(30) NOT NULL, "customerEmail" character varying(254), "eventDate" date NOT NULL, "eventTime" character varying(5), "guests" integer NOT NULL, "venue" character varying(400), "lines" jsonb NOT NULL, "totalMinor" bigint NOT NULL, "payments" jsonb NOT NULL DEFAULT '[]', "paidMinor" bigint NOT NULL DEFAULT '0', "status" character varying(12) NOT NULL DEFAULT 'QUOTE', "notes" character varying(1000), "cancelReason" character varying(300), "createdBy" character varying(12), CONSTRAINT "CHK_CATERING_GUESTS" CHECK ("guests" > 0), CONSTRAINT "CHK_CATERING_STATUS" CHECK ("status" IN ('QUOTE', 'CONFIRMED', 'PREPARING', 'DELIVERED', 'COMPLETED', 'CANCELLED')), CONSTRAINT "PK_18ed5bb369926eb73b771e55914" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_fe9bbffe27956033a3239d3e81" ON "catering_order"  ("tenantId") `);
    await q.query(`CREATE INDEX "IDX_CATERING_BRANCH_DATE" ON "catering_order"  ("tenantId", "branchId", "eventDate") `);
    await q.query(`CREATE UNIQUE INDEX "UQ_CATERING_NUMBER" ON "catering_order"  ("tenantId", "number") `);
    await q.query(`ALTER TABLE "meal_plan" ADD CONSTRAINT "FK_f63beb46795b79a28cf6068b493" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "meal_plan_subscription" ADD CONSTRAINT "FK_4ea650496707cca6ab877ee4636" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "meal_plan_use" ADD CONSTRAINT "FK_35f30d5628187b46b2cbfdf5ff6" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "catering_order" ADD CONSTRAINT "FK_fe9bbffe27956033a3239d3e81b" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "catering_order" DROP CONSTRAINT "FK_fe9bbffe27956033a3239d3e81b"`);
    await q.query(`ALTER TABLE "meal_plan_use" DROP CONSTRAINT "FK_35f30d5628187b46b2cbfdf5ff6"`);
    await q.query(`ALTER TABLE "meal_plan_subscription" DROP CONSTRAINT "FK_4ea650496707cca6ab877ee4636"`);
    await q.query(`ALTER TABLE "meal_plan" DROP CONSTRAINT "FK_f63beb46795b79a28cf6068b493"`);
    await q.query(`DROP INDEX "public"."UQ_CATERING_NUMBER"`);
    await q.query(`DROP INDEX "public"."IDX_CATERING_BRANCH_DATE"`);
    await q.query(`DROP INDEX "public"."IDX_fe9bbffe27956033a3239d3e81"`);
    await q.query(`DROP TABLE "catering_order"`);
    await q.query(`DROP INDEX "public"."IDX_MEAL_USE_SUB"`);
    await q.query(`DROP INDEX "public"."IDX_35f30d5628187b46b2cbfdf5ff"`);
    await q.query(`DROP TABLE "meal_plan_use"`);
    await q.query(`DROP INDEX "public"."UQ_MEAL_SUB_NUMBER"`);
    await q.query(`DROP INDEX "public"."IDX_MEAL_SUB_PHONE"`);
    await q.query(`DROP INDEX "public"."IDX_4ea650496707cca6ab877ee463"`);
    await q.query(`DROP TABLE "meal_plan_subscription"`);
    await q.query(`DROP INDEX "public"."UQ_MEAL_PLAN_NAME"`);
    await q.query(`DROP INDEX "public"."IDX_f63beb46795b79a28cf6068b49"`);
    await q.query(`DROP TABLE "meal_plan"`);
  }
}
