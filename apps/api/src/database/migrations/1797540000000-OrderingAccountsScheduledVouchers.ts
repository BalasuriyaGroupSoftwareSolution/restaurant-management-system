import { MigrationInterface, QueryRunner } from 'typeorm';

/** Online customer accounts, orders for later, vouchers and points on incoming orders. */
export class OrderingAccountsScheduledVouchers1797540000000 implements MigrationInterface {
  name = 'OrderingAccountsScheduledVouchers1797540000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "customer_login_code" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "email" character varying(254) NOT NULL, "codeHash" character varying(64) NOT NULL, "expiresAt" TIMESTAMP WITH TIME ZONE NOT NULL, "tries" integer NOT NULL DEFAULT '0', "usedAt" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_eb658b3d7c0b197ddea40aef26c" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_6f845f07772ed2c6bd3f29bb20" ON "customer_login_code"  ("tenantId") `);
    await q.query(`CREATE INDEX "IDX_CUSTOMER_LOGIN_EMAIL" ON "customer_login_code"  ("tenantId", "email", "createdAt") `);
    await q.query(`CREATE TABLE "customer_session" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "customerId" character varying(12) NOT NULL, "tokenHash" character varying(64) NOT NULL, "expiresAt" TIMESTAMP WITH TIME ZONE NOT NULL, "revokedAt" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_06c827204eb1151a0e88c25988a" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_a09e4900fce80615c377376f93" ON "customer_session"  ("tenantId") `);
    await q.query(`CREATE UNIQUE INDEX "UQ_CUSTOMER_SESSION_TOKEN" ON "customer_session"  ("tokenHash") `);
    await q.query(`ALTER TABLE "ordering_settings" ADD "scheduledEnabled" boolean NOT NULL DEFAULT false`);
    await q.query(`ALTER TABLE "ordering_settings" ADD "maxDaysAhead" integer NOT NULL DEFAULT '7'`);
    await q.query(`ALTER TABLE "incoming_order" ADD "scheduledFor" TIMESTAMP WITH TIME ZONE`);
    await q.query(`ALTER TABLE "incoming_order" ADD "customerId" character varying(12)`);
    await q.query(`ALTER TABLE "incoming_order" ADD "voucherCode" character varying(40)`);
    await q.query(`ALTER TABLE "incoming_order" ADD "pointsToRedeem" integer NOT NULL DEFAULT '0'`);
    await q.query(`ALTER TABLE "incoming_order" ADD "pointsValueMinor" bigint NOT NULL DEFAULT '0'`);
    await q.query(`CREATE INDEX "IDX_INCOMING_CUSTOMER" ON "incoming_order"  ("tenantId", "customerId") `);
    await q.query(`ALTER TABLE "customer_login_code" ADD CONSTRAINT "FK_6f845f07772ed2c6bd3f29bb20c" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "customer_session" ADD CONSTRAINT "FK_a09e4900fce80615c377376f93a" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "customer_session" DROP CONSTRAINT "FK_a09e4900fce80615c377376f93a"`);
    await q.query(`ALTER TABLE "customer_login_code" DROP CONSTRAINT "FK_6f845f07772ed2c6bd3f29bb20c"`);
    await q.query(`DROP INDEX "public"."IDX_INCOMING_CUSTOMER"`);
    await q.query(`ALTER TABLE "incoming_order" DROP COLUMN "pointsValueMinor"`);
    await q.query(`ALTER TABLE "incoming_order" DROP COLUMN "pointsToRedeem"`);
    await q.query(`ALTER TABLE "incoming_order" DROP COLUMN "voucherCode"`);
    await q.query(`ALTER TABLE "incoming_order" DROP COLUMN "customerId"`);
    await q.query(`ALTER TABLE "incoming_order" DROP COLUMN "scheduledFor"`);
    await q.query(`ALTER TABLE "ordering_settings" DROP COLUMN "maxDaysAhead"`);
    await q.query(`ALTER TABLE "ordering_settings" DROP COLUMN "scheduledEnabled"`);
    await q.query(`DROP INDEX "public"."UQ_CUSTOMER_SESSION_TOKEN"`);
    await q.query(`DROP INDEX "public"."IDX_a09e4900fce80615c377376f93"`);
    await q.query(`DROP TABLE "customer_session"`);
    await q.query(`DROP INDEX "public"."IDX_CUSTOMER_LOGIN_EMAIL"`);
    await q.query(`DROP INDEX "public"."IDX_6f845f07772ed2c6bd3f29bb20"`);
    await q.query(`DROP TABLE "customer_login_code"`);
  }
}
