import { MigrationInterface, QueryRunner } from 'typeorm';

/** Kiosk and waiter-phone orders carry their own id, so one sent again after being offline is taken once. */
export class DeviceOrderClientRef1797560000000 implements MigrationInterface {
  name = 'DeviceOrderClientRef1797560000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "incoming_order" ADD "clientRef" character varying(40)`);
    await q.query(`CREATE UNIQUE INDEX "UQ_INCOMING_DEVICE_CLIENT_REF" ON "incoming_order"  ("deviceId", "clientRef") WHERE "clientRef" IS NOT NULL`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`DROP INDEX "public"."UQ_INCOMING_DEVICE_CLIENT_REF"`);
    await q.query(`ALTER TABLE "incoming_order" DROP COLUMN "clientRef"`);
  }
}
