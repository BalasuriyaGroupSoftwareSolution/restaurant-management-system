import { MigrationInterface, QueryRunner } from "typeorm";

export class AddOrderSync1796415035104 implements MigrationInterface {
    name = 'AddOrderSync1796415035104'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "sales_order" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "branchId" character varying(12) NOT NULL, "terminalId" character varying(12) NOT NULL, "posOrderId" character varying(36) NOT NULL, "receiptNo" character varying(32) NOT NULL, "status" character varying(16) NOT NULL, "channel" character varying(16) NOT NULL, "tableLabel" character varying(40), "customerName" character varying(120), "netMinor" bigint NOT NULL, "taxMinor" bigint NOT NULL, "totalMinor" bigint NOT NULL, "discountMinor" bigint NOT NULL, "packVersion" character varying(32) NOT NULL, "businessDate" date NOT NULL, "openedAt" TIMESTAMP WITH TIME ZONE NOT NULL, "version" integer NOT NULL, "snapshot" jsonb NOT NULL, "taxCheck" character varying(16) NOT NULL, "taxCheckDetail" jsonb, CONSTRAINT "PK_1631a193003bfc4297c61ba38ba" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_aae9607d25dddf1de7e41b35cd" ON "sales_order"  ("tenantId") `);
        await queryRunner.query(`CREATE INDEX "IDX_SALES_ORDER_RECEIPT" ON "sales_order"  ("tenantId", "branchId", "receiptNo") `);
        await queryRunner.query(`CREATE INDEX "IDX_SALES_ORDER_BRANCH_DATE" ON "sales_order"  ("tenantId", "branchId", "businessDate") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "UQ_SALES_ORDER_POS_ID" ON "sales_order"  ("tenantId", "posOrderId") `);
        await queryRunner.query(`CREATE TABLE "sync_event" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "branchId" character varying(12) NOT NULL, "terminalId" character varying(12) NOT NULL, "idempotencyKey" character varying(64) NOT NULL, "type" character varying(48) NOT NULL, "aggregateId" character varying(64) NOT NULL, "payload" jsonb NOT NULL, "deviceCreatedAt" TIMESTAMP WITH TIME ZONE NOT NULL, "status" character varying(16) NOT NULL, "error" text, CONSTRAINT "PK_ee793a8fc585a352607159f8d95" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_a2ba1bae3a18245c53414dedcf" ON "sync_event"  ("tenantId") `);
        await queryRunner.query(`CREATE INDEX "IDX_SYNC_EVENT_AGGREGATE" ON "sync_event"  ("tenantId", "aggregateId") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "UQ_SYNC_EVENT_KEY" ON "sync_event"  ("tenantId", "idempotencyKey") `);
        await queryRunner.query(`ALTER TABLE "sales_order" ADD CONSTRAINT "FK_aae9607d25dddf1de7e41b35cd1" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "sync_event" ADD CONSTRAINT "FK_a2ba1bae3a18245c53414dedcf3" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "sync_event" DROP CONSTRAINT "FK_a2ba1bae3a18245c53414dedcf3"`);
        await queryRunner.query(`ALTER TABLE "sales_order" DROP CONSTRAINT "FK_aae9607d25dddf1de7e41b35cd1"`);
        await queryRunner.query(`DROP INDEX "public"."UQ_SYNC_EVENT_KEY"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_SYNC_EVENT_AGGREGATE"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_a2ba1bae3a18245c53414dedcf"`);
        await queryRunner.query(`DROP TABLE "sync_event"`);
        await queryRunner.query(`DROP INDEX "public"."UQ_SALES_ORDER_POS_ID"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_SALES_ORDER_BRANCH_DATE"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_SALES_ORDER_RECEIPT"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_aae9607d25dddf1de7e41b35cd"`);
        await queryRunner.query(`DROP TABLE "sales_order"`);
    }

}
