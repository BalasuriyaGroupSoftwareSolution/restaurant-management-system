import { MigrationInterface, QueryRunner } from 'typeorm';

/** Phase 6: online store settings, kiosk and waiter devices, incoming orders for the tills, delivery zones, drivers and jobs. */
export class AddOrdering1797430000000 implements MigrationInterface {
  name = 'AddOrdering1797430000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "ordering_settings" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "branchId" character varying(12) NOT NULL, "onlineEnabled" boolean NOT NULL DEFAULT false, "pickupEnabled" boolean NOT NULL DEFAULT true, "deliveryEnabled" boolean NOT NULL DEFAULT false, "minOrderMinor" bigint NOT NULL DEFAULT '0', "prepMinutes" integer NOT NULL DEFAULT '20', "customerNote" character varying(300), CONSTRAINT "PK_e83c1773ad49abbba7ce04a52e3" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_f17ddf6d14b531a56409ad29f8" ON "ordering_settings"  ("tenantId") `);
    await q.query(`CREATE UNIQUE INDEX "UQ_ORDERING_SETTINGS_BRANCH" ON "ordering_settings"  ("tenantId", "branchId") `);
    await q.query(`CREATE TABLE "ordering_device" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "branchId" character varying(12) NOT NULL, "kind" character varying(8) NOT NULL, "name" character varying(40) NOT NULL, "tokenHash" character varying(64) NOT NULL, "createdBy" character varying(12) NOT NULL, "lastSeenAt" TIMESTAMP WITH TIME ZONE, "failedPins" integer NOT NULL DEFAULT '0', "lockedUntil" TIMESTAMP WITH TIME ZONE, "revokedAt" TIMESTAMP WITH TIME ZONE, CONSTRAINT "CHK_ORDERING_DEVICE_KIND" CHECK ("kind" IN ('KIOSK', 'WAITER')), CONSTRAINT "PK_530faa414c67f2e8ab6f37d7660" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_69e19873b219982a142deb30b9" ON "ordering_device"  ("tenantId") `);
    await q.query(`CREATE INDEX "IDX_ORDERING_DEVICE_BRANCH" ON "ordering_device"  ("tenantId", "branchId") `);
    await q.query(`CREATE UNIQUE INDEX "UQ_ORDERING_DEVICE_TOKEN" ON "ordering_device"  ("tokenHash") `);
    await q.query(`CREATE TABLE "incoming_order" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "branchId" character varying(12) NOT NULL, "source" character varying(8) NOT NULL, "number" integer NOT NULL, "deviceId" character varying(12), "staffMemberId" character varying(12), "channel" character varying(12) NOT NULL, "tableLabel" character varying(40), "customerName" character varying(120), "customerPhone" character varying(30), "deliveryAddress" character varying(300), "deliveryZoneId" character varying(12), "deliveryFeeMinor" bigint NOT NULL DEFAULT '0', "note" character varying(300), "lines" jsonb NOT NULL, "totalMinor" bigint NOT NULL, "status" character varying(10) NOT NULL DEFAULT 'NEW', "rejectReason" character varying(200), "terminalId" character varying(12), "posOrderId" character varying(36), "receiptNo" character varying(32), "trackingHash" character varying(64), "placedAt" TIMESTAMP WITH TIME ZONE NOT NULL, "decidedAt" TIMESTAMP WITH TIME ZONE, CONSTRAINT "CHK_INCOMING_CHANNEL" CHECK ("channel" IN ('DINE_IN', 'TAKEAWAY', 'DELIVERY')), CONSTRAINT "CHK_INCOMING_STATUS" CHECK ("status" IN ('NEW', 'ACCEPTED', 'REJECTED', 'CANCELLED')), CONSTRAINT "CHK_INCOMING_SOURCE" CHECK ("source" IN ('ONLINE', 'KIOSK', 'WAITER')), CONSTRAINT "PK_ec241fc17e53791cd912f343c73" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_89c83e566379a68d2035cd0dde" ON "incoming_order"  ("tenantId") `);
    await q.query(`CREATE UNIQUE INDEX "UQ_INCOMING_TRACKING" ON "incoming_order"  ("trackingHash") WHERE "trackingHash" IS NOT NULL`);
    await q.query(`CREATE UNIQUE INDEX "UQ_INCOMING_NUMBER" ON "incoming_order"  ("tenantId", "branchId", "number") `);
    await q.query(`CREATE INDEX "IDX_INCOMING_BRANCH_STATUS" ON "incoming_order"  ("tenantId", "branchId", "status", "placedAt") `);
    await q.query(`CREATE TABLE "delivery_zone" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "branchId" character varying(12) NOT NULL, "name" character varying(60) NOT NULL, "areas" character varying(300), "feeMinor" bigint NOT NULL DEFAULT '0', "minOrderMinor" bigint NOT NULL DEFAULT '0', "active" boolean NOT NULL DEFAULT true, CONSTRAINT "PK_8a390f981b91bfca80510b43511" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_e5cb202c33a7820dc47c2078b6" ON "delivery_zone"  ("tenantId") `);
    await q.query(`CREATE INDEX "IDX_DELIVERY_ZONE_BRANCH" ON "delivery_zone"  ("tenantId", "branchId") `);
    await q.query(`CREATE TABLE "delivery_driver" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "branchId" character varying(12), "name" character varying(80) NOT NULL, "phone" character varying(30), "active" boolean NOT NULL DEFAULT true, CONSTRAINT "PK_b72b9639a323dca231316ac3a49" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_90853f7e1d6815b9c0ae1c22c7" ON "delivery_driver"  ("tenantId") `);
    await q.query(`CREATE INDEX "IDX_DRIVER_TENANT" ON "delivery_driver"  ("tenantId") `);
    await q.query(`CREATE TABLE "delivery_job" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "branchId" character varying(12) NOT NULL, "incomingOrderId" character varying(12), "receiptNo" character varying(32), "customerName" character varying(120), "customerPhone" character varying(30), "address" character varying(300) NOT NULL, "zoneId" character varying(12), "feeMinor" bigint NOT NULL DEFAULT '0', "collectMinor" bigint NOT NULL DEFAULT '0', "collectedMinor" bigint, "driverId" character varying(12), "status" character varying(10) NOT NULL DEFAULT 'WAITING', "failReason" character varying(200), "pickedUpAt" TIMESTAMP WITH TIME ZONE, "finishedAt" TIMESTAMP WITH TIME ZONE, CONSTRAINT "CHK_DELIVERY_JOB_MONEY" CHECK ("feeMinor" >= 0 AND "collectMinor" >= 0 AND ("collectedMinor" IS NULL OR "collectedMinor" >= 0)), CONSTRAINT "CHK_DELIVERY_JOB_STATUS" CHECK ("status" IN ('WAITING', 'ASSIGNED', 'PICKED_UP', 'DELIVERED', 'FAILED')), CONSTRAINT "PK_783eb6cb417de97d8823a2a1a9e" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_7050e825464a222dc309c9555b" ON "delivery_job"  ("tenantId") `);
    await q.query(`CREATE UNIQUE INDEX "UQ_DELIVERY_JOB_INCOMING" ON "delivery_job"  ("tenantId", "incomingOrderId") WHERE "incomingOrderId" IS NOT NULL`);
    await q.query(`CREATE INDEX "IDX_DELIVERY_JOB_BRANCH" ON "delivery_job"  ("tenantId", "branchId", "createdAt") `);
    await q.query(`ALTER TABLE "ordering_settings" ADD CONSTRAINT "FK_f17ddf6d14b531a56409ad29f83" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "ordering_device" ADD CONSTRAINT "FK_69e19873b219982a142deb30b90" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "incoming_order" ADD CONSTRAINT "FK_89c83e566379a68d2035cd0ddee" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "delivery_zone" ADD CONSTRAINT "FK_e5cb202c33a7820dc47c2078b64" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "delivery_driver" ADD CONSTRAINT "FK_90853f7e1d6815b9c0ae1c22c7e" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "delivery_job" ADD CONSTRAINT "FK_7050e825464a222dc309c9555b5" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "delivery_job" DROP CONSTRAINT "FK_7050e825464a222dc309c9555b5"`);
    await q.query(`ALTER TABLE "delivery_driver" DROP CONSTRAINT "FK_90853f7e1d6815b9c0ae1c22c7e"`);
    await q.query(`ALTER TABLE "delivery_zone" DROP CONSTRAINT "FK_e5cb202c33a7820dc47c2078b64"`);
    await q.query(`ALTER TABLE "incoming_order" DROP CONSTRAINT "FK_89c83e566379a68d2035cd0ddee"`);
    await q.query(`ALTER TABLE "ordering_device" DROP CONSTRAINT "FK_69e19873b219982a142deb30b90"`);
    await q.query(`ALTER TABLE "ordering_settings" DROP CONSTRAINT "FK_f17ddf6d14b531a56409ad29f83"`);
    await q.query(`DROP INDEX "public"."IDX_DELIVERY_JOB_BRANCH"`);
    await q.query(`DROP INDEX "public"."UQ_DELIVERY_JOB_INCOMING"`);
    await q.query(`DROP TABLE "delivery_job"`);
    await q.query(`DROP INDEX "public"."IDX_DRIVER_TENANT"`);
    await q.query(`DROP TABLE "delivery_driver"`);
    await q.query(`DROP INDEX "public"."IDX_DELIVERY_ZONE_BRANCH"`);
    await q.query(`DROP TABLE "delivery_zone"`);
    await q.query(`DROP INDEX "public"."IDX_INCOMING_BRANCH_STATUS"`);
    await q.query(`DROP INDEX "public"."UQ_INCOMING_NUMBER"`);
    await q.query(`DROP INDEX "public"."UQ_INCOMING_TRACKING"`);
    await q.query(`DROP TABLE "incoming_order"`);
    await q.query(`DROP INDEX "public"."UQ_ORDERING_DEVICE_TOKEN"`);
    await q.query(`DROP INDEX "public"."IDX_ORDERING_DEVICE_BRANCH"`);
    await q.query(`DROP TABLE "ordering_device"`);
    await q.query(`DROP INDEX "public"."UQ_ORDERING_SETTINGS_BRANCH"`);
    await q.query(`DROP TABLE "ordering_settings"`);
  }
}
