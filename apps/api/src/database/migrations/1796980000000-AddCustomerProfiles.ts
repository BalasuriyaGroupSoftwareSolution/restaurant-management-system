import { MigrationInterface, QueryRunner } from 'typeorm';

const NEW_PERMISSIONS = ['customer.view', 'customer.manage', 'promotion.manage', 'promotion.approve', 'loyalty.manage'];

/**
 * Customer intelligence, stage 2: full customer profile, customer number,
 * consent, status; orders linked to customers; a back office audit log; and
 * the new customer/promotion permissions for ADMIN and MANAGER roles that a
 * tenant has already customised (roles still on the defaults get them anyway).
 */
export class AddCustomerProfiles1796980000000 implements MigrationInterface {
  name = 'AddCustomerProfiles1796980000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "customer" ADD "seq" integer`);
    await q.query(
      `UPDATE "customer" c SET "seq" = x.rn
         FROM (SELECT id, row_number() OVER (PARTITION BY "tenantId" ORDER BY "createdAt", id) AS rn FROM "customer") x
        WHERE c.id = x.id`,
    );
    await q.query(`ALTER TABLE "customer" ALTER COLUMN "seq" SET NOT NULL`);
    await q.query(`CREATE UNIQUE INDEX "UQ_CUSTOMER_TENANT_SEQ" ON "customer" ("tenantId", "seq")`);
    await q.query(`ALTER TABLE "customer"
      ADD "altPhone" character varying(30),
      ADD "email" character varying(254),
      ADD "dateOfBirth" date,
      ADD "notes" character varying(1000),
      ADD "status" character varying(16) NOT NULL DEFAULT 'ACTIVE',
      ADD "marketingConsent" boolean NOT NULL DEFAULT false,
      ADD "consentChangedAt" TIMESTAMP WITH TIME ZONE,
      ADD "consentChangedBy" character varying(40),
      ADD "preferredChannel" character varying(16),
      ADD "source" character varying(16) NOT NULL DEFAULT 'POS',
      ADD "erasedAt" TIMESTAMP WITH TIME ZONE`);
    await q.query(`CREATE INDEX "IDX_CUSTOMER_TENANT_STATUS" ON "customer" ("tenantId", "status")`);
    await q.query(`CREATE INDEX "IDX_CUSTOMER_TENANT_NAME" ON "customer" ("tenantId", lower("name"))`);

    await q.query(`ALTER TABLE "sales_order" ADD "customerId" character varying(12)`);
    await q.query(`CREATE INDEX "IDX_SALES_ORDER_CUSTOMER" ON "sales_order" ("tenantId", "customerId")`);
    await q.query(
      `ALTER TABLE "sales_order" ADD CONSTRAINT "FK_SALES_ORDER_CUSTOMER" FOREIGN KEY ("customerId") REFERENCES "customer"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );

    await q.query(
      `CREATE TABLE "audit_log" (
        "id" character varying(12) NOT NULL,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "tenantId" character varying(12) NOT NULL,
        "action" character varying(60) NOT NULL,
        "entityType" character varying(40) NOT NULL,
        "entityId" character varying(40) NOT NULL,
        "staffMemberId" character varying(12),
        "terminalId" character varying(12),
        "detail" jsonb,
        CONSTRAINT "PK_AUDIT_LOG" PRIMARY KEY ("id")
      )`,
    );
    await q.query(`CREATE INDEX "IDX_AUDIT_LOG_TENANT" ON "audit_log" ("tenantId")`);
    await q.query(`CREATE INDEX "IDX_AUDIT_LOG_ENTITY" ON "audit_log" ("tenantId", "entityType", "entityId")`);
    await q.query(`CREATE INDEX "IDX_AUDIT_LOG_TIME" ON "audit_log" ("tenantId", "createdAt")`);
    await q.query(
      `ALTER TABLE "audit_log" ADD CONSTRAINT "FK_AUDIT_LOG_TENANT" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );

    for (const p of NEW_PERMISSIONS) {
      await q.query(
        `UPDATE "role_permissions" SET "permissions" = array_append("permissions", $1), "version" = "version" + 1
          WHERE "role" IN ('ADMIN', 'MANAGER') AND NOT ($1 = ANY("permissions"))`,
        [p],
      );
    }
  }

  public async down(q: QueryRunner): Promise<void> {
    for (const p of NEW_PERMISSIONS) {
      await q.query(`UPDATE "role_permissions" SET "permissions" = array_remove("permissions", $1), "version" = "version" + 1 WHERE $1 = ANY("permissions")`, [p]);
    }
    await q.query(`DROP TABLE "audit_log"`);
    await q.query(`ALTER TABLE "sales_order" DROP CONSTRAINT "FK_SALES_ORDER_CUSTOMER"`);
    await q.query(`DROP INDEX "public"."IDX_SALES_ORDER_CUSTOMER"`);
    await q.query(`ALTER TABLE "sales_order" DROP COLUMN "customerId"`);
    await q.query(`DROP INDEX "public"."IDX_CUSTOMER_TENANT_NAME"`);
    await q.query(`DROP INDEX "public"."IDX_CUSTOMER_TENANT_STATUS"`);
    await q.query(`ALTER TABLE "customer"
      DROP COLUMN "erasedAt", DROP COLUMN "source", DROP COLUMN "preferredChannel", DROP COLUMN "consentChangedBy",
      DROP COLUMN "consentChangedAt", DROP COLUMN "marketingConsent", DROP COLUMN "status", DROP COLUMN "notes",
      DROP COLUMN "dateOfBirth", DROP COLUMN "email", DROP COLUMN "altPhone"`);
    await q.query(`DROP INDEX "public"."UQ_CUSTOMER_TENANT_SEQ"`);
    await q.query(`ALTER TABLE "customer" DROP COLUMN "seq"`);
  }
}
