import { MigrationInterface, QueryRunner } from 'typeorm';

/** E8 market insights: other restaurants' public prices the owner enters, compared with the menu; the module becomes available as an add-on. */
export class MarketInsights1797570000000 implements MigrationInterface {
  name = 'MarketInsights1797570000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "market_competitor" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "name" character varying(120) NOT NULL, "area" character varying(120), "cuisine" character varying(80), "notes" character varying(300), "active" boolean NOT NULL DEFAULT true, CONSTRAINT "PK_f9c29103bf553c4431d0d1c3a98" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_8dc5d5debcdb8cd53c426def2e" ON "market_competitor"  ("tenantId") `);
    await q.query(`CREATE UNIQUE INDEX "UQ_MARKET_COMPETITOR_NAME" ON "market_competitor"  ("tenantId", "name") `);
    await q.query(`CREATE TABLE "market_price" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "competitorId" character varying(12) NOT NULL, "itemName" character varying(120) NOT NULL, "productId" character varying(12), "priceMinor" bigint NOT NULL, "observedOn" date NOT NULL, "source" character varying(16) NOT NULL, "sourceNote" character varying(300), "enteredBy" character varying(12) NOT NULL, CONSTRAINT "CHK_MARKET_PRICE_AMOUNT" CHECK ("priceMinor" > 0), CONSTRAINT "CHK_MARKET_PRICE_SOURCE" CHECK ("source" IN ('MENU', 'WEBSITE', 'DELIVERY_APP', 'VISIT', 'ADVERT', 'OTHER')), CONSTRAINT "PK_2d0e67fad606926d3f44a79bab5" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_669028fb20742fb6a10142c3b0" ON "market_price"  ("tenantId") `);
    await q.query(`CREATE INDEX "IDX_MARKET_PRICE_COMPETITOR" ON "market_price"  ("tenantId", "competitorId", "observedOn") `);
    await q.query(`CREATE INDEX "IDX_MARKET_PRICE_PRODUCT" ON "market_price"  ("tenantId", "productId", "observedOn") `);
    await q.query(`ALTER TABLE "market_competitor" ADD CONSTRAINT "FK_8dc5d5debcdb8cd53c426def2e3" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "market_price" ADD CONSTRAINT "FK_669028fb20742fb6a10142c3b0d" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`UPDATE "feature" SET "addonAvailable" = true, "description" = 'Compare your menu prices with other restaurants'' public prices that you record.' WHERE "key" = 'market_insights.basic'`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`UPDATE "feature" SET "addonAvailable" = false, "description" = 'How your area and cuisine are doing (not offered yet).' WHERE "key" = 'market_insights.basic'`);
    await q.query(`ALTER TABLE "market_price" DROP CONSTRAINT "FK_669028fb20742fb6a10142c3b0d"`);
    await q.query(`ALTER TABLE "market_competitor" DROP CONSTRAINT "FK_8dc5d5debcdb8cd53c426def2e3"`);
    await q.query(`DROP INDEX "public"."IDX_MARKET_PRICE_PRODUCT"`);
    await q.query(`DROP INDEX "public"."IDX_MARKET_PRICE_COMPETITOR"`);
    await q.query(`DROP INDEX "public"."IDX_669028fb20742fb6a10142c3b0"`);
    await q.query(`DROP TABLE "market_price"`);
    await q.query(`DROP INDEX "public"."UQ_MARKET_COMPETITOR_NAME"`);
    await q.query(`DROP INDEX "public"."IDX_8dc5d5debcdb8cd53c426def2e"`);
    await q.query(`DROP TABLE "market_competitor"`);
  }
}
