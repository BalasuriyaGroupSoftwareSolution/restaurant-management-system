import { MigrationInterface, QueryRunner } from 'typeorm';

/** Phase 6: regions of branches, and guest feedback and complaints. */
export class RegionsAndFeedback1797450000000 implements MigrationInterface {
  name = 'RegionsAndFeedback1797450000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "region" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "name" character varying(60) NOT NULL, CONSTRAINT "PK_5f48ffc3af96bc486f5f3f3a6da" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_aaf7ebdc7470c865314f414b24" ON "region"  ("tenantId") `);
    await q.query(`CREATE UNIQUE INDEX "UQ_REGION_NAME" ON "region"  ("tenantId", "name") `);
    await q.query(`CREATE TABLE "branch_region" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "branchId" character varying(12) NOT NULL, "regionId" character varying(12) NOT NULL, CONSTRAINT "PK_3b64ff9b9109b8c896e97d41254" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_f0b43b7802f91a239eed9a9b34" ON "branch_region"  ("tenantId") `);
    await q.query(`CREATE INDEX "IDX_BRANCH_REGION_REGION" ON "branch_region"  ("tenantId", "regionId") `);
    await q.query(`CREATE UNIQUE INDEX "UQ_BRANCH_REGION_BRANCH" ON "branch_region"  ("tenantId", "branchId") `);
    await q.query(`CREATE TABLE "feedback" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "branchId" character varying(12) NOT NULL, "rating" integer NOT NULL, "topic" character varying(12), "comment" character varying(1000), "guestName" character varying(120), "guestPhone" character varying(30), "mayContact" boolean NOT NULL DEFAULT false, "receiptNo" character varying(32), "status" character varying(12) NOT NULL DEFAULT 'NEW', "followUp" character varying(500), "resolvedBy" character varying(12), "resolvedAt" TIMESTAMP WITH TIME ZONE, CONSTRAINT "CHK_FEEDBACK_STATUS" CHECK ("status" IN ('NEW', 'IN_PROGRESS', 'RESOLVED')), CONSTRAINT "CHK_FEEDBACK_RATING" CHECK ("rating" BETWEEN 1 AND 5), CONSTRAINT "PK_8389f9e087a57689cd5be8b2b13" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_1b8d0642e09df4550b01185a8b" ON "feedback"  ("tenantId") `);
    await q.query(`CREATE UNIQUE INDEX "UQ_FEEDBACK_RECEIPT" ON "feedback"  ("tenantId", "branchId", "receiptNo") WHERE "receiptNo" IS NOT NULL`);
    await q.query(`CREATE INDEX "IDX_FEEDBACK_BRANCH" ON "feedback"  ("tenantId", "branchId", "createdAt") `);
    await q.query(`ALTER TABLE "region" ADD CONSTRAINT "FK_aaf7ebdc7470c865314f414b241" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "branch_region" ADD CONSTRAINT "FK_f0b43b7802f91a239eed9a9b349" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "feedback" ADD CONSTRAINT "FK_1b8d0642e09df4550b01185a8ba" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "feedback" DROP CONSTRAINT "FK_1b8d0642e09df4550b01185a8ba"`);
    await q.query(`ALTER TABLE "branch_region" DROP CONSTRAINT "FK_f0b43b7802f91a239eed9a9b349"`);
    await q.query(`ALTER TABLE "region" DROP CONSTRAINT "FK_aaf7ebdc7470c865314f414b241"`);
    await q.query(`DROP INDEX "public"."IDX_FEEDBACK_BRANCH"`);
    await q.query(`DROP INDEX "public"."UQ_FEEDBACK_RECEIPT"`);
    await q.query(`DROP INDEX "public"."IDX_1b8d0642e09df4550b01185a8b"`);
    await q.query(`DROP TABLE "feedback"`);
    await q.query(`DROP INDEX "public"."UQ_BRANCH_REGION_BRANCH"`);
    await q.query(`DROP INDEX "public"."IDX_BRANCH_REGION_REGION"`);
    await q.query(`DROP INDEX "public"."IDX_f0b43b7802f91a239eed9a9b34"`);
    await q.query(`DROP TABLE "branch_region"`);
    await q.query(`DROP INDEX "public"."UQ_REGION_NAME"`);
    await q.query(`DROP INDEX "public"."IDX_aaf7ebdc7470c865314f414b24"`);
    await q.query(`DROP TABLE "region"`);
  }
}
