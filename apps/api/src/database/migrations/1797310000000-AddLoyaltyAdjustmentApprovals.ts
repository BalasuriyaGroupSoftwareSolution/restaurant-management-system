import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Loyalty v2, stage 2a: large manual point changes wait for a second person.
 * - loyalty_program.adjustApprovalPoints: the size from which a change needs
 *   approval (null = never, the old behaviour).
 * - loyalty_adjustment: the waiting changes and their answer.
 * Generated from the entities, so the names match.
 */
export class AddLoyaltyAdjustmentApprovals1797310000000 implements MigrationInterface {
  name = 'AddLoyaltyAdjustmentApprovals1797310000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "loyalty_adjustment" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "customerId" character varying(12) NOT NULL, "points" integer NOT NULL, "reasonCode" character varying(20), "reason" character varying(300) NOT NULL, "status" character varying(10) NOT NULL DEFAULT 'PENDING', "requestedBy" character varying(12) NOT NULL, "decidedBy" character varying(12), "decidedAt" TIMESTAMP WITH TIME ZONE, "decisionNote" character varying(300), CONSTRAINT "CHK_LOYALTY_ADJUSTMENT_POINTS" CHECK ("points" <> 0), CONSTRAINT "CHK_LOYALTY_ADJUSTMENT_STATUS" CHECK ("status" IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED')), CONSTRAINT "PK_16b4c9842665516eda4b32a5834" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_c734dfa01a8acbd26cfd11857e" ON "loyalty_adjustment"  ("tenantId") `);
    await q.query(`CREATE INDEX "IDX_LOYALTY_ADJUSTMENT_STATUS" ON "loyalty_adjustment"  ("tenantId", "status", "createdAt") `);
    await q.query(`ALTER TABLE "loyalty_program" ADD "adjustApprovalPoints" integer`);
    await q.query(`ALTER TABLE "loyalty_program" ADD CONSTRAINT "CHK_LOYALTY_PROGRAM_APPROVAL" CHECK ("adjustApprovalPoints" IS NULL OR "adjustApprovalPoints" >= 1)`);
    await q.query(`ALTER TABLE "loyalty_adjustment" ADD CONSTRAINT "FK_c734dfa01a8acbd26cfd11857e1" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "loyalty_adjustment" DROP CONSTRAINT "FK_c734dfa01a8acbd26cfd11857e1"`);
    await q.query(`ALTER TABLE "loyalty_program" DROP CONSTRAINT "CHK_LOYALTY_PROGRAM_APPROVAL"`);
    await q.query(`ALTER TABLE "loyalty_program" DROP COLUMN "adjustApprovalPoints"`);
    await q.query(`DROP INDEX "public"."IDX_LOYALTY_ADJUSTMENT_STATUS"`);
    await q.query(`DROP INDEX "public"."IDX_c734dfa01a8acbd26cfd11857e"`);
    await q.query(`DROP TABLE "loyalty_adjustment"`);
  }
}
