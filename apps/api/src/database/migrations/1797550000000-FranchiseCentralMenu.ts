import { MigrationInterface, QueryRunner } from 'typeorm';

/** Head-office menu versions sent to franchisees, and the links that keep their copies up to date. */
export class FranchiseCentralMenu1797550000000 implements MigrationInterface {
  name = 'FranchiseCentralMenu1797550000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "franchise_menu_release" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "version" integer NOT NULL, "note" character varying(300), "menu" jsonb NOT NULL, "productCount" integer NOT NULL, "publishedBy" character varying(12) NOT NULL, CONSTRAINT "PK_919dfc9a52af93c9e30dcfe6c2d" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_7975ca6b5be954e3bf0eb6f09e" ON "franchise_menu_release"  ("tenantId") `);
    await q.query(`CREATE UNIQUE INDEX "UQ_FRANCHISE_MENU_VERSION" ON "franchise_menu_release"  ("tenantId", "version") `);
    await q.query(`CREATE TABLE "franchise_menu_link" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "kind" character varying(10) NOT NULL, "sourceRef" character varying(12) NOT NULL, "localId" character varying(12) NOT NULL, CONSTRAINT "CHK_FRANCHISE_MENU_LINK_KIND" CHECK ("kind" IN ('CATEGORY', 'GROUP', 'MODIFIER', 'PRODUCT', 'VARIANT')), CONSTRAINT "PK_1b62620b023e6907d80a697968a" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_c2997cf1a73755500ebeced8d4" ON "franchise_menu_link"  ("tenantId") `);
    await q.query(`CREATE UNIQUE INDEX "UQ_FRANCHISE_MENU_LINK" ON "franchise_menu_link"  ("tenantId", "kind", "sourceRef") `);
    await q.query(`ALTER TABLE "franchise_agreement" ADD "menuVersion" integer`);
    await q.query(`ALTER TABLE "franchise_agreement" ADD "menuAppliedAt" TIMESTAMP WITH TIME ZONE`);
    await q.query(`ALTER TABLE "franchise_menu_release" ADD CONSTRAINT "FK_7975ca6b5be954e3bf0eb6f09e1" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    await q.query(`ALTER TABLE "franchise_menu_link" ADD CONSTRAINT "FK_c2997cf1a73755500ebeced8d4d" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "franchise_menu_link" DROP CONSTRAINT "FK_c2997cf1a73755500ebeced8d4d"`);
    await q.query(`ALTER TABLE "franchise_menu_release" DROP CONSTRAINT "FK_7975ca6b5be954e3bf0eb6f09e1"`);
    await q.query(`ALTER TABLE "franchise_agreement" DROP COLUMN "menuAppliedAt"`);
    await q.query(`ALTER TABLE "franchise_agreement" DROP COLUMN "menuVersion"`);
    await q.query(`DROP INDEX "public"."UQ_FRANCHISE_MENU_LINK"`);
    await q.query(`DROP INDEX "public"."IDX_c2997cf1a73755500ebeced8d4"`);
    await q.query(`DROP TABLE "franchise_menu_link"`);
    await q.query(`DROP INDEX "public"."UQ_FRANCHISE_MENU_VERSION"`);
    await q.query(`DROP INDEX "public"."IDX_7975ca6b5be954e3bf0eb6f09e"`);
    await q.query(`DROP TABLE "franchise_menu_release"`);
  }
}
