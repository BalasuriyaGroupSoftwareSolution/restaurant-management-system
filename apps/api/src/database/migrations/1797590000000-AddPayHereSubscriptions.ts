import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPayHereSubscriptions1797590000000 implements MigrationInterface {
  name = 'AddPayHereSubscriptions1797590000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "subscription"
      ADD "payhereSubscriptionId" character varying(80),
      ADD "payhereSubscriptionState" character varying(16),
      ADD "payhereAmountMinor" bigint,
      ADD "payhereCurrencyCode" character(3),
      ADD "payherePeriods" integer`);
    await q.query(`CREATE UNIQUE INDEX "UQ_SUBSCRIPTION_PAYHERE_ID"
      ON "subscription" ("payhereSubscriptionId")
      WHERE "payhereSubscriptionId" IS NOT NULL`);
    await q.query(`ALTER TABLE "subscription_payment"
      ADD "status" character varying(16) NOT NULL DEFAULT 'RECEIVED',
      ADD "providerSubscriptionId" character varying(80)`);
    await q.query(`CREATE UNIQUE INDEX "UQ_SUBSCRIPTION_PAYHERE_PAYMENT"
      ON "subscription_payment" ("reference")
      WHERE "method" = 'PAYHERE' AND "reference" IS NOT NULL`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX "UQ_SUBSCRIPTION_PAYHERE_PAYMENT"`);
    await q.query(`ALTER TABLE "subscription_payment"
      DROP COLUMN "providerSubscriptionId",
      DROP COLUMN "status"`);
    await q.query(`DROP INDEX "UQ_SUBSCRIPTION_PAYHERE_ID"`);
    await q.query(`ALTER TABLE "subscription"
      DROP COLUMN "payherePeriods",
      DROP COLUMN "payhereCurrencyCode",
      DROP COLUMN "payhereAmountMinor",
      DROP COLUMN "payhereSubscriptionState",
      DROP COLUMN "payhereSubscriptionId"`);
  }
}
