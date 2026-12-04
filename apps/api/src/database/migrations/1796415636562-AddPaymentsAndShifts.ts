import { MigrationInterface, QueryRunner } from "typeorm";

export class AddPaymentsAndShifts1796415636562 implements MigrationInterface {
    name = 'AddPaymentsAndShifts1796415636562'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "till_shift" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "branchId" character varying(12) NOT NULL, "terminalId" character varying(12) NOT NULL, "posShiftId" character varying(36) NOT NULL, "status" character varying(8) NOT NULL, "businessDate" date NOT NULL, "openedAt" TIMESTAMP WITH TIME ZONE NOT NULL, "closedAt" TIMESTAMP WITH TIME ZONE, "openingFloatMinor" bigint NOT NULL, "expectedCashMinor" bigint, "countedCashMinor" bigint, "varianceMinor" bigint, "version" integer NOT NULL, "snapshot" jsonb NOT NULL, CONSTRAINT "PK_dd7fbbb22ec7ceab4971b747c20" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_9df5d329f7d7656cfe0aa0a074" ON "till_shift"  ("tenantId") `);
        await queryRunner.query(`CREATE INDEX "IDX_TILL_SHIFT_BRANCH_DATE" ON "till_shift"  ("tenantId", "branchId", "businessDate") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "UQ_TILL_SHIFT_POS_ID" ON "till_shift"  ("tenantId", "posShiftId") `);
        await queryRunner.query(`ALTER TABLE "sales_order" ADD "paidAt" TIMESTAMP WITH TIME ZONE`);
        await queryRunner.query(`ALTER TABLE "till_shift" ADD CONSTRAINT "FK_9df5d329f7d7656cfe0aa0a074a" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "till_shift" DROP CONSTRAINT "FK_9df5d329f7d7656cfe0aa0a074a"`);
        await queryRunner.query(`ALTER TABLE "sales_order" DROP COLUMN "paidAt"`);
        await queryRunner.query(`DROP INDEX "public"."UQ_TILL_SHIFT_POS_ID"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_TILL_SHIFT_BRANCH_DATE"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_9df5d329f7d7656cfe0aa0a074"`);
        await queryRunner.query(`DROP TABLE "till_shift"`);
    }

}
