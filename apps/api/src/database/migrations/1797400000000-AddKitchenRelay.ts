import { MigrationInterface, QueryRunner } from 'typeorm';

/** Branch hub cloud fallback: kitchen screens paired in the portal, and tills' open kitchen tickets relayed through the cloud. */
export class AddKitchenRelay1797400000000 implements MigrationInterface {
  name = 'AddKitchenRelay1797400000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "kitchen_screen" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "branchId" character varying(12) NOT NULL, "name" character varying(40) NOT NULL, "tokenHash" character varying(64) NOT NULL, "createdBy" character varying(12) NOT NULL, "lastSeenAt" TIMESTAMP WITH TIME ZONE, "revokedAt" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_9fa34f761c18998041ae784ab26" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_56e08f72dd0b31b42d0bc16611" ON "kitchen_screen"  ("tenantId") `);
    await q.query(`CREATE INDEX "IDX_KITCHEN_SCREEN_BRANCH" ON "kitchen_screen"  ("tenantId", "branchId") `);
    await q.query(`CREATE UNIQUE INDEX "UQ_KITCHEN_SCREEN_TOKEN" ON "kitchen_screen"  ("tokenHash") `);
    await q.query(`CREATE TABLE "kitchen_relay" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "branchId" character varying(12) NOT NULL, "terminalId" character varying(12) NOT NULL, "tickets" jsonb NOT NULL DEFAULT '[]', "pending" jsonb NOT NULL DEFAULT '{}', "receivedAt" TIMESTAMP WITH TIME ZONE NOT NULL, CONSTRAINT "PK_1a34d8165f3f60f140daf575984" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_538234967e008e51049d91a518" ON "kitchen_relay"  ("tenantId") `);
    await q.query(`CREATE INDEX "IDX_KITCHEN_RELAY_BRANCH" ON "kitchen_relay"  ("tenantId", "branchId", "receivedAt") `);
    await q.query(`CREATE UNIQUE INDEX "UQ_KITCHEN_RELAY_TERMINAL" ON "kitchen_relay"  ("tenantId", "terminalId") `);
    await q.query(`ALTER TABLE "kitchen_screen" ADD CONSTRAINT "FK_56e08f72dd0b31b42d0bc166116" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "kitchen_relay" ADD CONSTRAINT "FK_538234967e008e51049d91a5186" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "kitchen_relay" DROP CONSTRAINT "FK_538234967e008e51049d91a5186"`);
    await q.query(`ALTER TABLE "kitchen_screen" DROP CONSTRAINT "FK_56e08f72dd0b31b42d0bc166116"`);
    await q.query(`DROP INDEX "public"."UQ_KITCHEN_RELAY_TERMINAL"`);
    await q.query(`DROP INDEX "public"."IDX_KITCHEN_RELAY_BRANCH"`);
    await q.query(`DROP TABLE "kitchen_relay"`);
    await q.query(`DROP INDEX "public"."UQ_KITCHEN_SCREEN_TOKEN"`);
    await q.query(`DROP INDEX "public"."IDX_KITCHEN_SCREEN_BRANCH"`);
    await q.query(`DROP TABLE "kitchen_screen"`);
  }
}
