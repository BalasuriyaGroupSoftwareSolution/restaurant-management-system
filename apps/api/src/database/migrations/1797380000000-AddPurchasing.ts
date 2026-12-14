import { MigrationInterface, QueryRunner } from 'typeorm';

/** Phase 3, purchasing: suppliers, purchase orders with goods received, supplier payments; deliveries point at their order. */
export class AddPurchasing1797380000000 implements MigrationInterface {
  name = 'AddPurchasing1797380000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "supplier" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "name" character varying(120) NOT NULL, "contactName" character varying(120), "phone" character varying(30), "email" character varying(254), "address" character varying(300), "taxNumber" character varying(40), "paymentTermsDays" integer NOT NULL DEFAULT '30', "note" character varying(500), "archivedAt" TIMESTAMP WITH TIME ZONE, CONSTRAINT "CHK_SUPPLIER_TERMS" CHECK ("paymentTermsDays" >= 0 AND "paymentTermsDays" <= 365), CONSTRAINT "PK_2bc0d2cab6276144d2ff98a2828" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_7a3ee35d9a6632b7fa22c50240" ON "supplier"  ("tenantId") `);
    await q.query(`CREATE UNIQUE INDEX "UQ_SUPPLIER_NAME" ON "supplier"  ("tenantId", "name") WHERE "archivedAt" IS NULL`);
    await q.query(`CREATE TABLE "purchase_order" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "branchId" character varying(12) NOT NULL, "supplierId" character varying(12) NOT NULL, "number" character varying(16) NOT NULL, "status" character varying(16) NOT NULL DEFAULT 'DRAFT', "expectedOn" date, "note" character varying(500), "createdBy" character varying(12) NOT NULL, "sentAt" TIMESTAMP WITH TIME ZONE, "closedAt" TIMESTAMP WITH TIME ZONE, CONSTRAINT "CHK_PURCHASE_ORDER_STATUS" CHECK ("status" IN ('DRAFT', 'SENT', 'PARTLY_RECEIVED', 'RECEIVED', 'CANCELLED')), CONSTRAINT "PK_ad3e1c7b862f4043b103a6c8c60" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_520ac6cb57f3511b832666ab0a" ON "purchase_order"  ("tenantId") `);
    await q.query(`CREATE INDEX "IDX_PURCHASE_ORDER_BRANCH" ON "purchase_order"  ("tenantId", "branchId", "status") `);
    await q.query(`CREATE UNIQUE INDEX "UQ_PURCHASE_ORDER_NUMBER" ON "purchase_order"  ("tenantId", "number") `);
    await q.query(`CREATE TABLE "purchase_order_line" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "purchaseOrderId" character varying(12) NOT NULL, "stockItemId" character varying(12) NOT NULL, "quantityMilli" bigint NOT NULL, "unitCostMinor" bigint NOT NULL, "receivedMilli" bigint NOT NULL DEFAULT '0', "receivedValueMinor" bigint NOT NULL DEFAULT '0', "sortOrder" integer NOT NULL DEFAULT '0', CONSTRAINT "CHK_PURCHASE_ORDER_LINE" CHECK ("quantityMilli" > 0 AND "receivedMilli" >= 0 AND "unitCostMinor" >= 0), CONSTRAINT "PK_6077a6da2cd5d311c17e6ac7cb3" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_8d1caa6d248f05a720d94fc472" ON "purchase_order_line"  ("tenantId") `);
    await q.query(`CREATE INDEX "IDX_PURCHASE_ORDER_LINE_ORDER" ON "purchase_order_line"  ("tenantId", "purchaseOrderId") `);
    await q.query(`CREATE TABLE "supplier_payment" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "supplierId" character varying(12) NOT NULL, "amountMinor" bigint NOT NULL, "paidOn" date NOT NULL, "method" character varying(8) NOT NULL, "reference" character varying(80), "recordedBy" character varying(12) NOT NULL, CONSTRAINT "CHK_SUPPLIER_PAYMENT" CHECK ("amountMinor" <> 0 AND "method" IN ('CASH', 'BANK', 'CARD', 'CHEQUE', 'OTHER')), CONSTRAINT "PK_69c70222c0d92f391ecc1efd5f9" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_92b4a96c01fa783ca11374f14e" ON "supplier_payment"  ("tenantId") `);
    await q.query(`CREATE INDEX "IDX_SUPPLIER_PAYMENT" ON "supplier_payment"  ("tenantId", "supplierId", "paidOn") `);
    await q.query(`ALTER TABLE "stock_movement" ADD "purchaseOrderId" character varying(12)`);
    await q.query(`ALTER TABLE "supplier" ADD CONSTRAINT "FK_7a3ee35d9a6632b7fa22c502403" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "purchase_order" ADD CONSTRAINT "FK_520ac6cb57f3511b832666ab0a9" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "purchase_order_line" ADD CONSTRAINT "FK_8d1caa6d248f05a720d94fc472b" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "supplier_payment" ADD CONSTRAINT "FK_92b4a96c01fa783ca11374f14ee" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "supplier_payment" DROP CONSTRAINT "FK_92b4a96c01fa783ca11374f14ee"`);
    await q.query(`ALTER TABLE "purchase_order_line" DROP CONSTRAINT "FK_8d1caa6d248f05a720d94fc472b"`);
    await q.query(`ALTER TABLE "purchase_order" DROP CONSTRAINT "FK_520ac6cb57f3511b832666ab0a9"`);
    await q.query(`ALTER TABLE "supplier" DROP CONSTRAINT "FK_7a3ee35d9a6632b7fa22c502403"`);
    await q.query(`ALTER TABLE "stock_movement" DROP COLUMN "purchaseOrderId"`);
    await q.query(`DROP INDEX "public"."IDX_SUPPLIER_PAYMENT"`);
    await q.query(`DROP TABLE "supplier_payment"`);
    await q.query(`DROP INDEX "public"."IDX_PURCHASE_ORDER_LINE_ORDER"`);
    await q.query(`DROP TABLE "purchase_order_line"`);
    await q.query(`DROP INDEX "public"."UQ_PURCHASE_ORDER_NUMBER"`);
    await q.query(`DROP INDEX "public"."IDX_PURCHASE_ORDER_BRANCH"`);
    await q.query(`DROP TABLE "purchase_order"`);
    await q.query(`DROP INDEX "public"."UQ_SUPPLIER_NAME"`);
    await q.query(`DROP TABLE "supplier"`);
  }
}
