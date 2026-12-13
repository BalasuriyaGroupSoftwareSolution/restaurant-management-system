import { MigrationInterface, QueryRunner } from 'typeorm';

/** Phase 2, reservations: table bookings, the waiting list and per-branch booking rules. */
export class AddReservations1797370000000 implements MigrationInterface {
  name = 'AddReservations1797370000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "reservation" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "branchId" character varying(12) NOT NULL, "reference" character varying(8) NOT NULL, "guestName" character varying(120) NOT NULL, "guestPhone" character varying(30) NOT NULL, "partySize" integer NOT NULL, "startsAt" TIMESTAMP WITH TIME ZONE NOT NULL, "durationMinutes" integer NOT NULL DEFAULT '90', "tableIds" character varying array NOT NULL DEFAULT '{}', "status" character varying(10) NOT NULL DEFAULT 'BOOKED', "source" character varying(8) NOT NULL DEFAULT 'STAFF', "note" character varying(500), "depositMinor" bigint NOT NULL DEFAULT '0', "depositStatus" character varying(10) NOT NULL DEFAULT 'NONE', "seatedAt" TIMESTAMP WITH TIME ZONE, "closedAt" TIMESTAMP WITH TIME ZONE, "cancelReason" character varying(200), CONSTRAINT "CHK_RESERVATION_DEPOSIT" CHECK ("depositMinor" >= 0 AND "depositStatus" IN ('NONE', 'PAID', 'REFUNDED', 'KEPT')), CONSTRAINT "CHK_RESERVATION_DURATION" CHECK ("durationMinutes" >= 15 AND "durationMinutes" <= 720), CONSTRAINT "CHK_RESERVATION_PARTY" CHECK ("partySize" >= 1 AND "partySize" <= 500), CONSTRAINT "CHK_RESERVATION_SOURCE" CHECK ("source" IN ('STAFF', 'ONLINE')), CONSTRAINT "CHK_RESERVATION_STATUS" CHECK ("status" IN ('BOOKED', 'SEATED', 'COMPLETED', 'CANCELLED', 'NO_SHOW')), CONSTRAINT "PK_48b1f9922368359ab88e8bfa525" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_c349e8b52ff38fdc4d5c924ca9" ON "reservation"  ("tenantId") `);
    await q.query(`CREATE UNIQUE INDEX "UQ_RESERVATION_REFERENCE" ON "reservation"  ("tenantId", "reference") `);
    await q.query(`CREATE INDEX "IDX_RESERVATION_BRANCH_TIME" ON "reservation"  ("tenantId", "branchId", "startsAt") `);
    await q.query(`CREATE TABLE "waitlist_entry" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "branchId" character varying(12) NOT NULL, "guestName" character varying(120) NOT NULL, "guestPhone" character varying(30), "partySize" integer NOT NULL, "quotedMinutes" integer, "status" character varying(8) NOT NULL DEFAULT 'WAITING', "note" character varying(200), "closedAt" TIMESTAMP WITH TIME ZONE, CONSTRAINT "CHK_WAITLIST_PARTY" CHECK ("partySize" >= 1 AND "partySize" <= 500), CONSTRAINT "CHK_WAITLIST_STATUS" CHECK ("status" IN ('WAITING', 'SEATED', 'LEFT')), CONSTRAINT "PK_77e5b27d89e0b1795ea07ef32f8" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_60dd248239ecf46edb72c1713a" ON "waitlist_entry"  ("tenantId") `);
    await q.query(`CREATE INDEX "IDX_WAITLIST_BRANCH" ON "waitlist_entry"  ("tenantId", "branchId", "status") `);
    await q.query(`CREATE TABLE "reservation_settings" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "branchId" character varying(12) NOT NULL, "onlineEnabled" boolean NOT NULL DEFAULT false, "slotMinutes" integer NOT NULL DEFAULT '30', "durationMinutes" integer NOT NULL DEFAULT '90', "firstTime" character varying(5) NOT NULL DEFAULT '11:00', "lastTime" character varying(5) NOT NULL DEFAULT '21:00', "maxPartySize" integer NOT NULL DEFAULT '8', "horizonDays" integer NOT NULL DEFAULT '60', "minNoticeMinutes" integer NOT NULL DEFAULT '60', "guestNote" character varying(500), CONSTRAINT "CHK_RESERVATION_SETTINGS" CHECK ("slotMinutes" IN (15, 30, 60) AND "durationMinutes" BETWEEN 15 AND 720 AND "maxPartySize" BETWEEN 1 AND 500 AND "horizonDays" BETWEEN 1 AND 365 AND "minNoticeMinutes" BETWEEN 0 AND 10080), CONSTRAINT "PK_1e850361792d3197228afa1ce66" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_dcbc078f8ec1726e274adb91fd" ON "reservation_settings"  ("tenantId") `);
    await q.query(`CREATE UNIQUE INDEX "UQ_RESERVATION_SETTINGS_BRANCH" ON "reservation_settings"  ("tenantId", "branchId") `);
    await q.query(`ALTER TABLE "reservation" ADD CONSTRAINT "FK_c349e8b52ff38fdc4d5c924ca91" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "waitlist_entry" ADD CONSTRAINT "FK_60dd248239ecf46edb72c1713a4" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "reservation_settings" ADD CONSTRAINT "FK_dcbc078f8ec1726e274adb91fd6" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "reservation_settings" DROP CONSTRAINT "FK_dcbc078f8ec1726e274adb91fd6"`);
    await q.query(`ALTER TABLE "waitlist_entry" DROP CONSTRAINT "FK_60dd248239ecf46edb72c1713a4"`);
    await q.query(`ALTER TABLE "reservation" DROP CONSTRAINT "FK_c349e8b52ff38fdc4d5c924ca91"`);
    await q.query(`DROP INDEX "public"."UQ_RESERVATION_SETTINGS_BRANCH"`);
    await q.query(`DROP INDEX "public"."IDX_dcbc078f8ec1726e274adb91fd"`);
    await q.query(`DROP TABLE "reservation_settings"`);
    await q.query(`DROP INDEX "public"."IDX_WAITLIST_BRANCH"`);
    await q.query(`DROP INDEX "public"."IDX_60dd248239ecf46edb72c1713a"`);
    await q.query(`DROP TABLE "waitlist_entry"`);
    await q.query(`DROP INDEX "public"."IDX_RESERVATION_BRANCH_TIME"`);
    await q.query(`DROP INDEX "public"."UQ_RESERVATION_REFERENCE"`);
    await q.query(`DROP INDEX "public"."IDX_c349e8b52ff38fdc4d5c924ca9"`);
    await q.query(`DROP TABLE "reservation"`);
  }
}
