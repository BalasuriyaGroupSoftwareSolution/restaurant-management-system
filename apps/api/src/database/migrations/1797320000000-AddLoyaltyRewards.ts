import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Loyalty v2, stage 2b: the rewards catalogue (a free item or an amount off
 * the bill, bought with points on the till). Needs Advanced loyalty.
 * Generated from the entities, so the names match.
 */
export class AddLoyaltyRewards1797320000000 implements MigrationInterface {
  name = 'AddLoyaltyRewards1797320000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "loyalty_reward" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "name" character varying(60) NOT NULL, "description" character varying(200) NOT NULL DEFAULT '', "kind" character varying(12) NOT NULL, "pointsCost" integer NOT NULL, "productId" character varying(12), "amountMinor" bigint, "branchIds" character varying(12) array NOT NULL DEFAULT '{}', "tierKeys" character varying(24) array NOT NULL DEFAULT '{}', "active" boolean NOT NULL DEFAULT true, "sortOrder" integer NOT NULL DEFAULT '0', "archivedAt" TIMESTAMP WITH TIME ZONE, "updatedBy" character varying(40), CONSTRAINT "CHK_LOYALTY_REWARD_SHAPE" CHECK ("pointsCost" >= 1 AND (("kind" = 'FREE_ITEM' AND "productId" IS NOT NULL) OR ("kind" = 'AMOUNT_OFF' AND "amountMinor" > 0))), CONSTRAINT "CHK_LOYALTY_REWARD_KIND" CHECK ("kind" IN ('FREE_ITEM', 'AMOUNT_OFF')), CONSTRAINT "PK_3727fa4ca8388ead184d387ddc7" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_2ca1fe82d4dff5bce888b61d54" ON "loyalty_reward"  ("tenantId") `);
    await q.query(`CREATE INDEX "IDX_LOYALTY_REWARD_TENANT" ON "loyalty_reward"  ("tenantId", "active") `);
    await q.query(`ALTER TABLE "loyalty_reward" ADD CONSTRAINT "FK_2ca1fe82d4dff5bce888b61d548" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "loyalty_reward" DROP CONSTRAINT "FK_2ca1fe82d4dff5bce888b61d548"`);
    await q.query(`DROP INDEX "public"."IDX_LOYALTY_REWARD_TENANT"`);
    await q.query(`DROP INDEX "public"."IDX_2ca1fe82d4dff5bce888b61d54"`);
    await q.query(`DROP TABLE "loyalty_reward"`);
  }
}
