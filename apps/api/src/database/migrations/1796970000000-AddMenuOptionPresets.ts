import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * The restaurant's standard lists of types and portions (menu_option_preset),
 * picked from when an item gets types and portions in the back office.
 * Each restaurant gets the standard list the first time it opens it.
 */
export class AddMenuOptionPresets1796970000000 implements MigrationInterface {
    name = 'AddMenuOptionPresets1796970000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`CREATE TABLE "menu_option_preset" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "kind" character varying(10) NOT NULL, "name" character varying(30) NOT NULL, "sortOrder" integer NOT NULL DEFAULT '0', CONSTRAINT "PK_28fac2dc9aff4afd9c1f4ec8aa3" PRIMARY KEY ("id"))`);
        await queryRunner.query(`CREATE INDEX "IDX_267cdd8722e966c7e5ff1aa80c" ON "menu_option_preset" ("tenantId") `);
        await queryRunner.query(`CREATE UNIQUE INDEX "UQ_MENU_OPTION_PRESET_NAME" ON "menu_option_preset" ("tenantId", "kind", "name") `);
        await queryRunner.query(`ALTER TABLE "menu_option_preset" ADD CONSTRAINT "FK_267cdd8722e966c7e5ff1aa80c7" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "menu_option_preset" DROP CONSTRAINT "FK_267cdd8722e966c7e5ff1aa80c7"`);
        await queryRunner.query(`DROP INDEX "public"."UQ_MENU_OPTION_PRESET_NAME"`);
        await queryRunner.query(`DROP INDEX "public"."IDX_267cdd8722e966c7e5ff1aa80c"`);
        await queryRunner.query(`DROP TABLE "menu_option_preset"`);
    }
}
