import { MigrationInterface, QueryRunner } from 'typeorm';

/** Scheduled and background campaign sending; birthday and win-back automations. */
export class CampaignSchedulingAndAutomations1797520000000 implements MigrationInterface {
  name = 'CampaignSchedulingAndAutomations1797520000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "campaign_automation" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "kind" character varying(12) NOT NULL, "active" boolean NOT NULL DEFAULT false, "subject" character varying(150) NOT NULL, "body" character varying(4000) NOT NULL, "inactiveDays" integer NOT NULL DEFAULT '60', "lastRunOn" date, "updatedBy" character varying(12), CONSTRAINT "CHK_CAMPAIGN_AUTOMATION_KIND" CHECK ("kind" IN ('BIRTHDAY', 'WIN_BACK')), CONSTRAINT "PK_9ec4fdc576fb22d0c817a170d07" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_b29a86bdc4ac7733b1becf233a" ON "campaign_automation"  ("tenantId") `);
    await q.query(`CREATE UNIQUE INDEX "UQ_CAMPAIGN_AUTOMATION" ON "campaign_automation"  ("tenantId", "kind") `);
    await q.query(`ALTER TABLE "campaign" ADD "scheduledAt" TIMESTAMP WITH TIME ZONE`);
    await q.query(`ALTER TABLE "campaign" ADD "automationId" character varying(12)`);
    await q.query(`ALTER TABLE "campaign" DROP CONSTRAINT "CHK_CAMPAIGN_STATUS"`);
    await q.query(`ALTER TABLE "campaign" ADD CONSTRAINT "CHK_CAMPAIGN_STATUS" CHECK ("status" IN ('DRAFT', 'SCHEDULED', 'SENDING', 'SENT', 'CANCELLED'))`);
    await q.query(`CREATE INDEX "IDX_CAMPAIGN_DUE" ON "campaign"  ("status", "scheduledAt") `);
    await q.query(`ALTER TABLE "campaign_automation" ADD CONSTRAINT "FK_b29a86bdc4ac7733b1becf233a8" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "campaign_automation" DROP CONSTRAINT "FK_b29a86bdc4ac7733b1becf233a8"`);
    await q.query(`DROP INDEX "public"."IDX_CAMPAIGN_DUE"`);
    await q.query(`UPDATE "campaign" SET status = 'DRAFT' WHERE status IN ('SCHEDULED', 'SENDING')`);
    await q.query(`ALTER TABLE "campaign" DROP CONSTRAINT "CHK_CAMPAIGN_STATUS"`);
    await q.query(`ALTER TABLE "campaign" ADD CONSTRAINT "CHK_CAMPAIGN_STATUS" CHECK ("status" IN ('DRAFT', 'SENT', 'CANCELLED'))`);
    await q.query(`ALTER TABLE "campaign" DROP COLUMN "automationId"`);
    await q.query(`ALTER TABLE "campaign" DROP COLUMN "scheduledAt"`);
    await q.query(`DROP INDEX "public"."UQ_CAMPAIGN_AUTOMATION"`);
    await q.query(`DROP INDEX "public"."IDX_b29a86bdc4ac7733b1becf233a"`);
    await q.query(`DROP TABLE "campaign_automation"`);
  }
}
