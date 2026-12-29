import { MigrationInterface, QueryRunner } from 'typeorm';

/** A service charge each branch sets for itself. Existing branches start at 0 (none). */
export class AddServiceCharge1797600000000 implements MigrationInterface {
  name = 'AddServiceCharge1797600000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "branch" ADD "serviceChargeBp" integer NOT NULL DEFAULT 0`);
    await q.query(`ALTER TABLE "branch" ADD "serviceChargeChannels" jsonb NOT NULL DEFAULT '["DINE_IN"]'`);
    await q.query(`ALTER TABLE "incoming_order" ADD "serviceChargeMinor" bigint NOT NULL DEFAULT 0`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "incoming_order" DROP COLUMN "serviceChargeMinor"`);
    await q.query(`ALTER TABLE "branch" DROP COLUMN "serviceChargeChannels"`);
    await q.query(`ALTER TABLE "branch" DROP COLUMN "serviceChargeBp"`);
  }
}
