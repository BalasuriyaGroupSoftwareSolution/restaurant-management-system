import { MigrationInterface, QueryRunner } from 'typeorm';

/** Phase 4, HR: attendance (clock in and out on tills, manager corrections) and weekly rosters. */
export class AddStaffTime1797410000000 implements MigrationInterface {
  name = 'AddStaffTime1797410000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "attendance_entry" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "branchId" character varying(12) NOT NULL, "staffMemberId" character varying(12) NOT NULL, "terminalId" character varying(12), "posEntryId" character varying(36), "source" character varying(8) NOT NULL, "clockInAt" TIMESTAMP WITH TIME ZONE NOT NULL, "clockOutAt" TIMESTAMP WITH TIME ZONE, "version" integer NOT NULL DEFAULT '1', "correctedBy" character varying(12), "correctionReason" character varying(300), "voidedAt" TIMESTAMP WITH TIME ZONE, CONSTRAINT "CHK_ATTENDANCE_SOURCE" CHECK ("source" IN ('TILL', 'MANUAL')), CONSTRAINT "CHK_ATTENDANCE_TIMES" CHECK ("clockOutAt" IS NULL OR "clockOutAt" > "clockInAt"), CONSTRAINT "PK_0d1f1a7ac61fd87beb4d8cf1f62" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_4ab32f20d10dcf6cea0840f352" ON "attendance_entry"  ("tenantId") `);
    await q.query(`CREATE INDEX "IDX_ATTENDANCE_STAFF" ON "attendance_entry"  ("tenantId", "staffMemberId", "clockInAt") `);
    await q.query(`CREATE INDEX "IDX_ATTENDANCE_BRANCH" ON "attendance_entry"  ("tenantId", "branchId", "clockInAt") `);
    await q.query(`CREATE UNIQUE INDEX "UQ_ATTENDANCE_POS_ENTRY" ON "attendance_entry"  ("tenantId", "posEntryId") WHERE "posEntryId" IS NOT NULL`);
    await q.query(`CREATE TABLE "roster_shift" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "branchId" character varying(12) NOT NULL, "staffMemberId" character varying(12) NOT NULL, "date" date NOT NULL, "startTime" character varying(5) NOT NULL, "endTime" character varying(5) NOT NULL, "breakMinutes" integer NOT NULL DEFAULT '0', "note" character varying(120), "publishedAt" TIMESTAMP WITH TIME ZONE, CONSTRAINT "CHK_ROSTER_SHIFT" CHECK ("breakMinutes" >= 0 AND "breakMinutes" <= 600 AND "startTime" <> "endTime"), CONSTRAINT "PK_3572aeedf37ad3d3f2eb35f416d" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_b12818841a1e022e12cf2d689c" ON "roster_shift"  ("tenantId") `);
    await q.query(`CREATE INDEX "IDX_ROSTER_BRANCH_DATE" ON "roster_shift"  ("tenantId", "branchId", "date") `);
    await q.query(`ALTER TABLE "attendance_entry" ADD CONSTRAINT "FK_4ab32f20d10dcf6cea0840f3529" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "roster_shift" ADD CONSTRAINT "FK_b12818841a1e022e12cf2d689c4" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "roster_shift" DROP CONSTRAINT "FK_b12818841a1e022e12cf2d689c4"`);
    await q.query(`ALTER TABLE "attendance_entry" DROP CONSTRAINT "FK_4ab32f20d10dcf6cea0840f3529"`);
    await q.query(`DROP INDEX "public"."IDX_ROSTER_BRANCH_DATE"`);
    await q.query(`DROP TABLE "roster_shift"`);
    await q.query(`DROP INDEX "public"."UQ_ATTENDANCE_POS_ENTRY"`);
    await q.query(`DROP INDEX "public"."IDX_ATTENDANCE_BRANCH"`);
    await q.query(`DROP INDEX "public"."IDX_ATTENDANCE_STAFF"`);
    await q.query(`DROP TABLE "attendance_entry"`);
  }
}
