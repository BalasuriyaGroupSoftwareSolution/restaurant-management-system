import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Menu item photos. product.imageKey is where the photo is kept in file
 * storage (null = no photo, which is what every existing item has).
 * The till gets the photo's address with the menu and keeps a copy offline.
 */
export class AddProductImage1796960000000 implements MigrationInterface {
    name = 'AddProductImage1796960000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "product" ADD "imageKey" character varying(300)`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "product" DROP COLUMN "imageKey"`);
    }
}
