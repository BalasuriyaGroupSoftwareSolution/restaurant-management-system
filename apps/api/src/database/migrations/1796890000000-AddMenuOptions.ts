import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Type and portion options (e.g. Fried Rice: Chicken / Egg / Mix x Normal / Full).
 *
 * Only adds nullable columns, so every existing product and variant keeps
 * working unchanged: null means "no option rows", which is what they had before.
 *  - product.option1Name / option2Name: the row titles the till shows ("Type", "Portion").
 *  - product_variant.option1 / option2: which value of each row this variant is ("Chicken", "Full").
 * A variant is still one sellable combination with its own full price, so
 * pricing, branch overrides, tax and order lines do not change.
 */
export class AddMenuOptions1796890000000 implements MigrationInterface {
    name = 'AddMenuOptions1796890000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "product" ADD "option1Name" character varying(30)`);
        await queryRunner.query(`ALTER TABLE "product" ADD "option2Name" character varying(30)`);
        await queryRunner.query(`ALTER TABLE "product_variant" ADD "option1" character varying(40)`);
        await queryRunner.query(`ALTER TABLE "product_variant" ADD "option2" character varying(40)`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "product_variant" DROP COLUMN "option2"`);
        await queryRunner.query(`ALTER TABLE "product_variant" DROP COLUMN "option1"`);
        await queryRunner.query(`ALTER TABLE "product" DROP COLUMN "option2Name"`);
        await queryRunner.query(`ALTER TABLE "product" DROP COLUMN "option1Name"`);
    }
}
