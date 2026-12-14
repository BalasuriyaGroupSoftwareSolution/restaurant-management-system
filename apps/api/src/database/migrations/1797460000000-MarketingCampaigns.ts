import { MigrationInterface, QueryRunner } from 'typeorm';

/** Phase 7: marketing campaigns and their messages (unsubscribe tokens). */
export class MarketingCampaigns1797460000000 implements MigrationInterface {
  name = 'MarketingCampaigns1797460000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "campaign" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "name" character varying(80) NOT NULL, "channel" character varying(10) NOT NULL, "segmentKey" character varying(24), "subject" character varying(150), "body" character varying(4000) NOT NULL, "status" character varying(10) NOT NULL DEFAULT 'DRAFT', "createdBy" character varying(12), "sentBy" character varying(12), "sentAt" TIMESTAMP WITH TIME ZONE, "recipientCount" integer NOT NULL DEFAULT '0', "failedCount" integer NOT NULL DEFAULT '0', CONSTRAINT "CHK_CAMPAIGN_STATUS" CHECK ("status" IN ('DRAFT', 'SENT', 'CANCELLED')), CONSTRAINT "CHK_CAMPAIGN_CHANNEL" CHECK ("channel" IN ('EMAIL', 'SMS', 'WHATSAPP')), CONSTRAINT "PK_0ce34d26e7f2eb316a3a592cdc4" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_e13b5da1e55792804d58b199bd" ON "campaign"  ("tenantId") `);
    await q.query(`CREATE INDEX "IDX_CAMPAIGN_TENANT_CREATED" ON "campaign"  ("tenantId", "createdAt") `);
    await q.query(`CREATE TABLE "campaign_message" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "campaignId" character varying(12) NOT NULL, "customerId" character varying(12) NOT NULL, "address" character varying(254) NOT NULL, "status" character varying(10) NOT NULL, "error" character varying(300), "token" character varying(48) NOT NULL, "unsubscribedAt" TIMESTAMP WITH TIME ZONE, CONSTRAINT "CHK_CAMPAIGN_MESSAGE_STATUS" CHECK ("status" IN ('SENT', 'FAILED')), CONSTRAINT "PK_e3142a140a5372c8fb2cf961bf4" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_346a50e707d5ba627744f99668" ON "campaign_message"  ("tenantId") `);
    await q.query(`CREATE UNIQUE INDEX "UQ_CAMPAIGN_MESSAGE_CUSTOMER" ON "campaign_message"  ("campaignId", "customerId") `);
    await q.query(`CREATE UNIQUE INDEX "UQ_CAMPAIGN_MESSAGE_TOKEN" ON "campaign_message"  ("token") `);
    await q.query(`CREATE INDEX "IDX_CAMPAIGN_MESSAGE_CAMPAIGN" ON "campaign_message"  ("tenantId", "campaignId") `);
    await q.query(`ALTER TABLE "campaign" ADD CONSTRAINT "FK_e13b5da1e55792804d58b199bd1" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "campaign_message" ADD CONSTRAINT "FK_346a50e707d5ba627744f996682" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "campaign_message" DROP CONSTRAINT "FK_346a50e707d5ba627744f996682"`);
    await q.query(`ALTER TABLE "campaign" DROP CONSTRAINT "FK_e13b5da1e55792804d58b199bd1"`);
    await q.query(`DROP INDEX "public"."IDX_CAMPAIGN_MESSAGE_CAMPAIGN"`);
    await q.query(`DROP INDEX "public"."UQ_CAMPAIGN_MESSAGE_TOKEN"`);
    await q.query(`DROP INDEX "public"."UQ_CAMPAIGN_MESSAGE_CUSTOMER"`);
    await q.query(`DROP INDEX "public"."IDX_346a50e707d5ba627744f99668"`);
    await q.query(`DROP TABLE "campaign_message"`);
    await q.query(`DROP INDEX "public"."IDX_CAMPAIGN_TENANT_CREATED"`);
    await q.query(`DROP INDEX "public"."IDX_e13b5da1e55792804d58b199bd"`);
    await q.query(`DROP TABLE "campaign"`);
  }
}
