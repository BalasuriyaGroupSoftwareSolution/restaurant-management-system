import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCatalog1796412154649 implements MigrationInterface {
  name = 'AddCatalog1796412154649';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "menu_category" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "archivedAt" TIMESTAMP WITH TIME ZONE, "revision" integer NOT NULL, "name" character varying(80) NOT NULL, "sortOrder" integer NOT NULL DEFAULT '0', "color" character varying(7), CONSTRAINT "PK_246dfbfa0f3b0a4e953f7490544" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_61edc88025b2f76916f683b78d" ON "menu_category"  ("tenantId") `,
    );
    await queryRunner.query(
      `CREATE TABLE "product" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "archivedAt" TIMESTAMP WITH TIME ZONE, "revision" integer NOT NULL, "categoryId" character varying(12) NOT NULL, "name" character varying(120) NOT NULL, "description" character varying(200), "sku" character varying(40), "barcode" character varying(40), "taxCategory" character varying(16) NOT NULL, "priceMode" character varying(16) NOT NULL, "unitCode" character varying(16) NOT NULL, "priceMinor" bigint NOT NULL, "sortOrder" integer NOT NULL DEFAULT '0', "kitchenStation" character varying(40), CONSTRAINT "PK_bebc9158e480b949565b4dc7a82" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_08293ca31a601d3cd0228120bc" ON "product"  ("tenantId") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_ff0c0301a95e517153df97f681" ON "product"  ("categoryId") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_PRODUCT_TENANT_SKU" ON "product"  ("tenantId", "sku") WHERE "sku" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE TABLE "product_variant" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "archivedAt" TIMESTAMP WITH TIME ZONE, "revision" integer NOT NULL, "productId" character varying(12) NOT NULL, "name" character varying(60) NOT NULL, "priceMinor" bigint NOT NULL, "sortOrder" integer NOT NULL DEFAULT '0', CONSTRAINT "PK_1ab69c9935c61f7c70791ae0a9f" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_9121e00c4dc3500dc610cf8722" ON "product_variant"  ("tenantId") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_6e420052844edf3a5506d863ce" ON "product_variant"  ("productId") `,
    );
    await queryRunner.query(
      `CREATE TABLE "modifier_group" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "archivedAt" TIMESTAMP WITH TIME ZONE, "revision" integer NOT NULL, "name" character varying(80) NOT NULL, "minSelect" smallint NOT NULL DEFAULT '0', "maxSelect" smallint NOT NULL DEFAULT '1', CONSTRAINT "PK_bda4dae1e8b5e69941a9c26b363" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_9aeb1514b69bb4c452a1ecdf99" ON "modifier_group"  ("tenantId") `,
    );
    await queryRunner.query(
      `CREATE TABLE "modifier" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "archivedAt" TIMESTAMP WITH TIME ZONE, "revision" integer NOT NULL, "groupId" character varying(12) NOT NULL, "name" character varying(80) NOT NULL, "priceMinor" bigint NOT NULL DEFAULT '0', "sortOrder" integer NOT NULL DEFAULT '0', CONSTRAINT "PK_30c20db2bc7a8c2318b4db0dfc0" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_855a1f4d056573504f8ca4eab1" ON "modifier"  ("tenantId") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_338bc81da8132e43685c8a68bb" ON "modifier"  ("groupId") `,
    );
    await queryRunner.query(
      `CREATE TABLE "product_modifier_group" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "productId" character varying(12) NOT NULL, "groupId" character varying(12) NOT NULL, "sortOrder" integer NOT NULL DEFAULT '0', CONSTRAINT "PK_43f5c1bdd188d4c6c3c55a3af06" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_458b63ba8b5d76fce1168949b3" ON "product_modifier_group"  ("tenantId") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_077d3c42033000fdb948144a91" ON "product_modifier_group"  ("productId") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_PRODUCT_MODIFIER_GROUP" ON "product_modifier_group"  ("productId", "groupId") `,
    );
    await queryRunner.query(
      `CREATE TABLE "branch_product" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "branchId" character varying(12) NOT NULL, "productId" character varying(12) NOT NULL, "variantKey" character varying(12) NOT NULL, "priceMinor" bigint, "available" boolean NOT NULL DEFAULT true, "revision" integer NOT NULL, CONSTRAINT "PK_7bf0fd19a8cd966aefd7c8cd9b0" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_fc873732a592db98408361d033" ON "branch_product"  ("tenantId") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_0cef02e8795db6045935e88145" ON "branch_product"  ("branchId") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_BRANCH_PRODUCT" ON "branch_product"  ("branchId", "productId", "variantKey") `,
    );
    await queryRunner.query(
      `CREATE TABLE "price_change" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "productId" character varying(12) NOT NULL, "variantId" character varying(12), "branchId" character varying(12), "oldPriceMinor" bigint, "newPriceMinor" bigint, "changedByStaffId" character varying(12) NOT NULL, CONSTRAINT "PK_bd582fe9e20930d358a85b18d49" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_34c90ca12cd8130d0b4b7b4131" ON "price_change"  ("tenantId") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_PRICE_CHANGE_PRODUCT" ON "price_change"  ("tenantId", "productId", "createdAt") `,
    );
    await queryRunner.query(
      `ALTER TABLE "menu_category" ADD CONSTRAINT "FK_61edc88025b2f76916f683b78dd" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "product" ADD CONSTRAINT "FK_08293ca31a601d3cd0228120bc9" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "product" ADD CONSTRAINT "FK_ff0c0301a95e517153df97f6812" FOREIGN KEY ("categoryId") REFERENCES "menu_category"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "product_variant" ADD CONSTRAINT "FK_9121e00c4dc3500dc610cf8722e" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "product_variant" ADD CONSTRAINT "FK_6e420052844edf3a5506d863ce6" FOREIGN KEY ("productId") REFERENCES "product"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "modifier_group" ADD CONSTRAINT "FK_9aeb1514b69bb4c452a1ecdf995" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "modifier" ADD CONSTRAINT "FK_855a1f4d056573504f8ca4eab11" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "modifier" ADD CONSTRAINT "FK_338bc81da8132e43685c8a68bb6" FOREIGN KEY ("groupId") REFERENCES "modifier_group"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "product_modifier_group" ADD CONSTRAINT "FK_458b63ba8b5d76fce1168949b32" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "branch_product" ADD CONSTRAINT "FK_fc873732a592db98408361d0333" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "price_change" ADD CONSTRAINT "FK_34c90ca12cd8130d0b4b7b41314" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "price_change" DROP CONSTRAINT "FK_34c90ca12cd8130d0b4b7b41314"`,
    );
    await queryRunner.query(
      `ALTER TABLE "branch_product" DROP CONSTRAINT "FK_fc873732a592db98408361d0333"`,
    );
    await queryRunner.query(
      `ALTER TABLE "product_modifier_group" DROP CONSTRAINT "FK_458b63ba8b5d76fce1168949b32"`,
    );
    await queryRunner.query(
      `ALTER TABLE "modifier" DROP CONSTRAINT "FK_338bc81da8132e43685c8a68bb6"`,
    );
    await queryRunner.query(
      `ALTER TABLE "modifier" DROP CONSTRAINT "FK_855a1f4d056573504f8ca4eab11"`,
    );
    await queryRunner.query(
      `ALTER TABLE "modifier_group" DROP CONSTRAINT "FK_9aeb1514b69bb4c452a1ecdf995"`,
    );
    await queryRunner.query(
      `ALTER TABLE "product_variant" DROP CONSTRAINT "FK_6e420052844edf3a5506d863ce6"`,
    );
    await queryRunner.query(
      `ALTER TABLE "product_variant" DROP CONSTRAINT "FK_9121e00c4dc3500dc610cf8722e"`,
    );
    await queryRunner.query(
      `ALTER TABLE "product" DROP CONSTRAINT "FK_ff0c0301a95e517153df97f6812"`,
    );
    await queryRunner.query(
      `ALTER TABLE "product" DROP CONSTRAINT "FK_08293ca31a601d3cd0228120bc9"`,
    );
    await queryRunner.query(
      `ALTER TABLE "menu_category" DROP CONSTRAINT "FK_61edc88025b2f76916f683b78dd"`,
    );
    await queryRunner.query(`DROP INDEX "public"."IDX_PRICE_CHANGE_PRODUCT"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_34c90ca12cd8130d0b4b7b4131"`,
    );
    await queryRunner.query(`DROP TABLE "price_change"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_BRANCH_PRODUCT"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_0cef02e8795db6045935e88145"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_fc873732a592db98408361d033"`,
    );
    await queryRunner.query(`DROP TABLE "branch_product"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_PRODUCT_MODIFIER_GROUP"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_077d3c42033000fdb948144a91"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_458b63ba8b5d76fce1168949b3"`,
    );
    await queryRunner.query(`DROP TABLE "product_modifier_group"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_338bc81da8132e43685c8a68bb"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_855a1f4d056573504f8ca4eab1"`,
    );
    await queryRunner.query(`DROP TABLE "modifier"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_9aeb1514b69bb4c452a1ecdf99"`,
    );
    await queryRunner.query(`DROP TABLE "modifier_group"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_6e420052844edf3a5506d863ce"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_9121e00c4dc3500dc610cf8722"`,
    );
    await queryRunner.query(`DROP TABLE "product_variant"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_PRODUCT_TENANT_SKU"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_ff0c0301a95e517153df97f681"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_08293ca31a601d3cd0228120bc"`,
    );
    await queryRunner.query(`DROP TABLE "product"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_61edc88025b2f76916f683b78d"`,
    );
    await queryRunner.query(`DROP TABLE "menu_category"`);
  }
}
