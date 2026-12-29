import { MigrationInterface, QueryRunner } from 'typeorm';

/** Persistent online PIN lockouts for paired browser cashiers. */
export class TerminalStaffPinLockouts1797580000000 implements MigrationInterface {
  name = 'TerminalStaffPinLockouts1797580000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "terminal_staff_pin_attempt" (
      "tenantId" character varying(12) NOT NULL,
      "staffId" character varying(12) NOT NULL,
      "failedCount" integer NOT NULL DEFAULT 0,
      "lockCount" integer NOT NULL DEFAULT 0,
      "lockedUntil" TIMESTAMP WITH TIME ZONE,
      "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
      CONSTRAINT "PK_TERMINAL_STAFF_PIN_ATTEMPT" PRIMARY KEY ("tenantId", "staffId"),
      CONSTRAINT "CHK_TERMINAL_STAFF_PIN_ATTEMPT" CHECK ("failedCount" >= 0 AND "lockCount" >= 0)
    )`);
    await q.query(`ALTER TABLE "terminal_staff_pin_attempt" ADD CONSTRAINT "FK_TERMINAL_STAFF_PIN_TENANT" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "terminal_staff_pin_attempt" ADD CONSTRAINT "FK_TERMINAL_STAFF_PIN_STAFF" FOREIGN KEY ("staffId") REFERENCES "staff_member"("id") ON DELETE CASCADE ON UPDATE NO ACTION`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "terminal_staff_pin_attempt" DROP CONSTRAINT "FK_TERMINAL_STAFF_PIN_STAFF"`);
    await q.query(`ALTER TABLE "terminal_staff_pin_attempt" DROP CONSTRAINT "FK_TERMINAL_STAFF_PIN_TENANT"`);
    await q.query(`DROP TABLE "terminal_staff_pin_attempt"`);
  }
}
