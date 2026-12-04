import { MigrationInterface, QueryRunner } from "typeorm";

export class AddStock1796418541179 implements MigrationInterface {
    name = 'AddStock1796418541179'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "stock_item" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "name" character varying(120) NOT NULL, "unitCode" character varying(16) NOT NULL, "unitCostMinor" bigint, "reorderLevelMilli" bigint NOT NULL DEFAULT '0', "archivedAt" TIMESTAMP WITH TIME ZONE, CONSTRAINT "PK_0b51047279d22d97442d46dfee8" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_1eb20c5b2c00e071f34caf9e44" ON "stock_item"  ("tenantId") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "UQ_STOCK_ITEM_TENANT_NAME" ON "stock_item"  ("tenantId", "name") `);
        await queryRunner.query(`CREATE TABLE "stock_level" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "branchId" character varying(12) NOT NULL, "stockItemId" character varying(12) NOT NULL, "quantityMilli" bigint NOT NULL DEFAULT '0', CONSTRAINT "PK_88ff7d9dfb57dc9d435e365eb69" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_178dd836522e6e4f23db39e2f3" ON "stock_level"  ("tenantId") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "UQ_STOCK_LEVEL_BRANCH_ITEM" ON "stock_level"  ("tenantId", "branchId", "stockItemId") `);
        await queryRunner.query(`CREATE TABLE "stock_movement" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "branchId" character varying(12) NOT NULL, "stockItemId" character varying(12) NOT NULL, "type" character varying(10) NOT NULL, "quantityMilli" bigint NOT NULL, "unitCostMinor" bigint, "salesOrderId" character varying(12), "stockCountId" character varying(12), "reason" character varying(300), "by" character varying(12) NOT NULL, "at" TIMESTAMP WITH TIME ZONE NOT NULL, CONSTRAINT "PK_9fe1232f916686ae8cf00294749" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_670ac123ae6ca56a0a202b8739" ON "stock_movement"  ("tenantId") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "UQ_STOCK_MOVEMENT_SALE" ON "stock_movement"  ("tenantId", "salesOrderId", "stockItemId") WHERE "type" = 'SALE'`);
        await queryRunner.query(`CREATE INDEX "IDX_STOCK_MOVEMENT_BRANCH_AT" ON "stock_movement"  ("tenantId", "branchId", "at") `);
        await queryRunner.query(`CREATE TABLE "recipe_line" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "productId" character varying(12) NOT NULL, "variantKey" character varying(12) NOT NULL DEFAULT '', "stockItemId" character varying(12) NOT NULL, "quantityMilli" bigint NOT NULL, CONSTRAINT "PK_91cb807e6064c071038150c977b" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_78c2133a4c30b608e3bf6142f3" ON "recipe_line"  ("tenantId") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "UQ_RECIPE_LINE" ON "recipe_line"  ("tenantId", "productId", "variantKey", "stockItemId") `);
        await queryRunner.query(`CREATE TABLE "stock_count" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "branchId" character varying(12) NOT NULL, "countedAt" TIMESTAMP WITH TIME ZONE NOT NULL, "countedBy" character varying(12) NOT NULL, "note" character varying(300), "lines" jsonb NOT NULL, CONSTRAINT "PK_942c8300c7bc6f5d7b17031402e" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_22e575da339a34d1831d5d2097" ON "stock_count"  ("tenantId") `);
        await queryRunner.query(`CREATE INDEX "IDX_STOCK_COUNT_BRANCH" ON "stock_count"  ("tenantId", "branchId", "countedAt") `);
        await queryRunner.query(`ALTER TABLE "stock_item" ADD CONSTRAINT "FK_1eb20c5b2c00e071f34caf9e44f" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "stock_level" ADD CONSTRAINT "FK_178dd836522e6e4f23db39e2f35" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "stock_movement" ADD CONSTRAINT "FK_670ac123ae6ca56a0a202b87398" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "recipe_line" ADD CONSTRAINT "FK_78c2133a4c30b608e3bf6142f36" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
        await queryRunner.query(`ALTER TABLE "stock_count" ADD CONSTRAINT "FK_22e575da339a34d1831d5d2097d" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "stock_count" DROP CONSTRAINT "FK_22e575da339a34d1831d5d2097d"`);
        await queryRunner.query(`ALTER TABLE "recipe_line" DROP CONSTRAINT "FK_78c2133a4c30b608e3bf6142f36"`);
        await queryRunner.query(`ALTER TABLE "stock_movement" DROP CONSTRAINT "FK_670ac123ae6ca56a0a202b87398"`);
        await queryRunner.query(`ALTER TABLE "stock_level" DROP CONSTRAINT "FK_178dd836522e6e4f23db39e2f35"`);
        await queryRunner.query(`ALTER TABLE "stock_item" DROP CONSTRAINT "FK_1eb20c5b2c00e071f34caf9e44f"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_STOCK_COUNT_BRANCH"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_22e575da339a34d1831d5d2097"`);
        await queryRunner.query(`DROP TABLE "stock_count"`);
        await queryRunner.query(`DROP INDEX "public"."UQ_RECIPE_LINE"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_78c2133a4c30b608e3bf6142f3"`);
        await queryRunner.query(`DROP TABLE "recipe_line"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_STOCK_MOVEMENT_BRANCH_AT"`);
        await queryRunner.query(`DROP INDEX "public"."UQ_STOCK_MOVEMENT_SALE"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_670ac123ae6ca56a0a202b8739"`);
        await queryRunner.query(`DROP TABLE "stock_movement"`);
        await queryRunner.query(`DROP INDEX "public"."UQ_STOCK_LEVEL_BRANCH_ITEM"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_178dd836522e6e4f23db39e2f3"`);
        await queryRunner.query(`DROP TABLE "stock_level"`);
        await queryRunner.query(`DROP INDEX "public"."UQ_STOCK_ITEM_TENANT_NAME"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_1eb20c5b2c00e071f34caf9e44"`);
        await queryRunner.query(`DROP TABLE "stock_item"`);
    }

}
