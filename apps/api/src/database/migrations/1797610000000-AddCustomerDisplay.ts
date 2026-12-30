import { MigrationInterface, QueryRunner } from 'typeorm';

/** A till's customer display on another phone or tablet, through the cloud. */
export class AddCustomerDisplay1797610000000 implements MigrationInterface {
  name = 'AddCustomerDisplay1797610000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "customer_display" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "terminalId" character varying(12) NOT NULL, "tokenHash" character varying(64) NOT NULL, "view" jsonb, "receivedAt" TIMESTAMP WITH TIME ZONE, "lastSeenAt" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_e87fb192c3eb09360f39315d61e" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_0e214924b0ce104afd316e527e" ON "customer_display"  ("tenantId") `);
    await q.query(`CREATE UNIQUE INDEX "UQ_CUSTOMER_DISPLAY_TOKEN" ON "customer_display"  ("tokenHash") `);
    await q.query(`CREATE UNIQUE INDEX "UQ_CUSTOMER_DISPLAY_TERMINAL" ON "customer_display"  ("tenantId", "terminalId") `);
    await q.query(`ALTER TABLE "customer_display" ADD CONSTRAINT "FK_0e214924b0ce104afd316e527e6" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "customer_display" DROP CONSTRAINT "FK_0e214924b0ce104afd316e527e6"`);
    await q.query(`DROP INDEX "public"."UQ_CUSTOMER_DISPLAY_TERMINAL"`);
    await q.query(`DROP INDEX "public"."UQ_CUSTOMER_DISPLAY_TOKEN"`);
    await q.query(`DROP INDEX "public"."IDX_0e214924b0ce104afd316e527e"`);
    await q.query(`DROP TABLE "customer_display"`);
  }
}
