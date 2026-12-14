import { MigrationInterface, QueryRunner } from 'typeorm';

/** Phase 4: staff leave requests (approve, reject, cancel with a reason). */
export class LeaveRequests1797440000000 implements MigrationInterface {
  name = 'LeaveRequests1797440000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "leave_request" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "branchId" character varying(12) NOT NULL, "staffMemberId" character varying(12) NOT NULL, "kind" character varying(8) NOT NULL, "fromDate" date NOT NULL, "toDate" date NOT NULL, "days" numeric(5,1) NOT NULL, "reason" character varying(300), "status" character varying(10) NOT NULL DEFAULT 'PENDING', "requestedBy" character varying(12), "decidedBy" character varying(12), "decidedAt" TIMESTAMP WITH TIME ZONE, "decisionNote" character varying(300), CONSTRAINT "CHK_LEAVE_STATUS" CHECK ("status" IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED')), CONSTRAINT "CHK_LEAVE_KIND" CHECK ("kind" IN ('ANNUAL', 'CASUAL', 'SICK', 'UNPAID', 'OTHER')), CONSTRAINT "CHK_LEAVE_DAYS" CHECK ("days" > 0 AND "days" <= 366), CONSTRAINT "CHK_LEAVE_DATES" CHECK ("toDate" >= "fromDate"), CONSTRAINT "PK_6f6ed3822203a4e10a5753368db" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_453c90c35978a3ddbea4f5cc9f" ON "leave_request"  ("tenantId") `);
    await q.query(`CREATE INDEX "IDX_LEAVE_STAFF" ON "leave_request"  ("tenantId", "staffMemberId", "fromDate") `);
    await q.query(`CREATE INDEX "IDX_LEAVE_BRANCH_DATE" ON "leave_request"  ("tenantId", "branchId", "fromDate") `);
    await q.query(`ALTER TABLE "leave_request" ADD CONSTRAINT "FK_453c90c35978a3ddbea4f5cc9f0" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "leave_request" DROP CONSTRAINT "FK_453c90c35978a3ddbea4f5cc9f0"`);
    await q.query(`DROP INDEX "public"."IDX_LEAVE_BRANCH_DATE"`);
    await q.query(`DROP INDEX "public"."IDX_LEAVE_STAFF"`);
    await q.query(`DROP TABLE "leave_request"`);
  }
}
