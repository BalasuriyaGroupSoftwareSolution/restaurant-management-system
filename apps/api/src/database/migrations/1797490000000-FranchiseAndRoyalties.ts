import { MigrationInterface, QueryRunner } from 'typeorm';

/** Phase 7: franchise agreements and royalty statements. */
export class FranchiseAndRoyalties1797490000000 implements MigrationInterface {
  name = 'FranchiseAndRoyalties1797490000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "franchise_agreement" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "franchiseeName" character varying(120) NOT NULL, "franchiseeTenantId" character varying(12), "inviteHash" character varying(64), "royaltyBp" integer NOT NULL, "marketingBp" integer NOT NULL DEFAULT '0', "monthlyFeeMinor" bigint NOT NULL DEFAULT '0', "startsOn" date NOT NULL, "status" character varying(10) NOT NULL DEFAULT 'INVITED', "acceptedAt" TIMESTAMP WITH TIME ZONE, "acceptedBy" character varying(12), "endedAt" TIMESTAMP WITH TIME ZONE, CONSTRAINT "CHK_FRANCHISE_RATES" CHECK ("royaltyBp" BETWEEN 0 AND 5000 AND "marketingBp" BETWEEN 0 AND 5000 AND "monthlyFeeMinor" >= 0), CONSTRAINT "CHK_FRANCHISE_STATUS" CHECK ("status" IN ('INVITED', 'ACTIVE', 'ENDED')), CONSTRAINT "PK_8531bd4fcbebcbdf9b073e95a47" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_fec7b35504d233f06a3372d9da" ON "franchise_agreement"  ("tenantId") `);
    await q.query(`CREATE UNIQUE INDEX "UQ_FRANCHISE_ACTIVE_FRANCHISEE" ON "franchise_agreement"  ("franchiseeTenantId") WHERE "status" = 'ACTIVE'`);
    await q.query(`CREATE UNIQUE INDEX "UQ_FRANCHISE_INVITE" ON "franchise_agreement"  ("inviteHash") WHERE "inviteHash" IS NOT NULL`);
    await q.query(`CREATE TABLE "royalty_statement" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "franchiseeTenantId" character varying(12) NOT NULL, "agreementId" character varying(12) NOT NULL, "period" character varying(7) NOT NULL, "orders" integer NOT NULL, "netSalesMinor" bigint NOT NULL, "royaltyBp" integer NOT NULL, "marketingBp" integer NOT NULL, "royaltyMinor" bigint NOT NULL, "marketingMinor" bigint NOT NULL, "monthlyFeeMinor" bigint NOT NULL, "totalMinor" bigint NOT NULL, "status" character varying(8) NOT NULL DEFAULT 'DRAFT', "issuedAt" TIMESTAMP WITH TIME ZONE, "issuedBy" character varying(12), CONSTRAINT "CHK_ROYALTY_STATUS" CHECK ("status" IN ('DRAFT', 'ISSUED')), CONSTRAINT "PK_f7441fac69f7c7fbc30e8bb92fe" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_4fa322480458cbdc7f0bc5c918" ON "royalty_statement"  ("tenantId") `);
    await q.query(`CREATE UNIQUE INDEX "UQ_ROYALTY_PERIOD" ON "royalty_statement"  ("agreementId", "period") `);
    await q.query(`ALTER TABLE "franchise_agreement" ADD CONSTRAINT "FK_fec7b35504d233f06a3372d9da2" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "royalty_statement" ADD CONSTRAINT "FK_4fa322480458cbdc7f0bc5c9183" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "royalty_statement" DROP CONSTRAINT "FK_4fa322480458cbdc7f0bc5c9183"`);
    await q.query(`ALTER TABLE "franchise_agreement" DROP CONSTRAINT "FK_fec7b35504d233f06a3372d9da2"`);
    await q.query(`DROP INDEX "public"."UQ_ROYALTY_PERIOD"`);
    await q.query(`DROP INDEX "public"."IDX_4fa322480458cbdc7f0bc5c918"`);
    await q.query(`DROP TABLE "royalty_statement"`);
    await q.query(`DROP INDEX "public"."UQ_FRANCHISE_INVITE"`);
    await q.query(`DROP INDEX "public"."UQ_FRANCHISE_ACTIVE_FRANCHISEE"`);
    await q.query(`DROP INDEX "public"."IDX_fec7b35504d233f06a3372d9da"`);
    await q.query(`DROP TABLE "franchise_agreement"`);
  }
}
