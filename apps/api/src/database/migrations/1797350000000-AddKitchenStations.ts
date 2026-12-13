import { MigrationInterface, QueryRunner } from 'typeorm';

/** Phase 2, KDS: kitchen stations with a target time (names and targets for kitchen screens and the kitchen report). */
export class AddKitchenStations1797350000000 implements MigrationInterface {
  name = 'AddKitchenStations1797350000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "kitchen_station" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "code" character varying(40) NOT NULL, "name" character varying(60) NOT NULL, "targetMinutes" integer NOT NULL DEFAULT '15', "branchIds" character varying(12) array NOT NULL DEFAULT '{}', "sortOrder" integer NOT NULL DEFAULT '0', "archivedAt" TIMESTAMP WITH TIME ZONE, CONSTRAINT "CHK_KITCHEN_STATION_TARGET" CHECK ("targetMinutes" >= 1 AND "targetMinutes" <= 240), CONSTRAINT "PK_b0518e7932300e7d39eb008cb85" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_fa067f77b175ed4f88f450ef09" ON "kitchen_station"  ("tenantId") `);
    await q.query(`CREATE UNIQUE INDEX "UQ_KITCHEN_STATION_CODE" ON "kitchen_station"  ("tenantId", "code") WHERE "archivedAt" IS NULL`);
    await q.query(`ALTER TABLE "kitchen_station" ADD CONSTRAINT "FK_fa067f77b175ed4f88f450ef09d" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "kitchen_station" DROP CONSTRAINT "FK_fa067f77b175ed4f88f450ef09d"`);
    await q.query(`DROP INDEX "public"."UQ_KITCHEN_STATION_CODE"`);
    await q.query(`DROP INDEX "public"."IDX_fa067f77b175ed4f88f450ef09"`);
    await q.query(`DROP TABLE "kitchen_station"`);
  }
}
