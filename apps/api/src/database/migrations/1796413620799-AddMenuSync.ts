import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddMenuSync1796413620799 implements MigrationInterface {
  name = 'AddMenuSync1796413620799';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "menu_category" ADD "syncTxid" bigint NOT NULL DEFAULT '0'`,
    );
    await queryRunner.query(
      `ALTER TABLE "product" ADD "syncTxid" bigint NOT NULL DEFAULT '0'`,
    );
    await queryRunner.query(
      `ALTER TABLE "product_variant" ADD "syncTxid" bigint NOT NULL DEFAULT '0'`,
    );
    await queryRunner.query(
      `ALTER TABLE "modifier_group" ADD "syncTxid" bigint NOT NULL DEFAULT '0'`,
    );
    await queryRunner.query(
      `ALTER TABLE "modifier" ADD "syncTxid" bigint NOT NULL DEFAULT '0'`,
    );
    await queryRunner.query(
      `ALTER TABLE "branch_product" ADD "syncTxid" bigint NOT NULL DEFAULT '0'`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_676a427c6bdfe3c1716c764370" ON "menu_category"  ("syncTxid") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_c2d6b77153697a1d6da97e004d" ON "product"  ("syncTxid") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_aee6b67413431d86d234a3cbc8" ON "product_variant"  ("syncTxid") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_e9d49e32f517f00d1223b621fa" ON "modifier_group"  ("syncTxid") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_4dbe395a32f5e699a0cec2a088" ON "modifier"  ("syncTxid") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_175b1f16564966848b7bafa702" ON "branch_product"  ("syncTxid") `,
    );

    // Every insert and update records the writing transaction's id (see SyncTxidColumn).
    await queryRunner.query(`CREATE OR REPLACE FUNCTION dineflow_set_sync_txid() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW."syncTxid" := pg_current_xact_id()::text::bigint;
  RETURN NEW;
END $$`);
    await queryRunner.query(
      `CREATE TRIGGER "TRG_menu_category_sync_txid" BEFORE INSERT OR UPDATE ON "menu_category" FOR EACH ROW EXECUTE FUNCTION dineflow_set_sync_txid()`,
    );
    await queryRunner.query(
      `CREATE TRIGGER "TRG_product_sync_txid" BEFORE INSERT OR UPDATE ON "product" FOR EACH ROW EXECUTE FUNCTION dineflow_set_sync_txid()`,
    );
    await queryRunner.query(
      `CREATE TRIGGER "TRG_product_variant_sync_txid" BEFORE INSERT OR UPDATE ON "product_variant" FOR EACH ROW EXECUTE FUNCTION dineflow_set_sync_txid()`,
    );
    await queryRunner.query(
      `CREATE TRIGGER "TRG_modifier_group_sync_txid" BEFORE INSERT OR UPDATE ON "modifier_group" FOR EACH ROW EXECUTE FUNCTION dineflow_set_sync_txid()`,
    );
    await queryRunner.query(
      `CREATE TRIGGER "TRG_modifier_sync_txid" BEFORE INSERT OR UPDATE ON "modifier" FOR EACH ROW EXECUTE FUNCTION dineflow_set_sync_txid()`,
    );
    await queryRunner.query(
      `CREATE TRIGGER "TRG_branch_product_sync_txid" BEFORE INSERT OR UPDATE ON "branch_product" FOR EACH ROW EXECUTE FUNCTION dineflow_set_sync_txid()`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP TRIGGER "TRG_menu_category_sync_txid" ON "menu_category"`,
    );
    await queryRunner.query(
      `DROP TRIGGER "TRG_product_sync_txid" ON "product"`,
    );
    await queryRunner.query(
      `DROP TRIGGER "TRG_product_variant_sync_txid" ON "product_variant"`,
    );
    await queryRunner.query(
      `DROP TRIGGER "TRG_modifier_group_sync_txid" ON "modifier_group"`,
    );
    await queryRunner.query(
      `DROP TRIGGER "TRG_modifier_sync_txid" ON "modifier"`,
    );
    await queryRunner.query(
      `DROP TRIGGER "TRG_branch_product_sync_txid" ON "branch_product"`,
    );
    await queryRunner.query(`DROP FUNCTION dineflow_set_sync_txid()`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_175b1f16564966848b7bafa702"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_4dbe395a32f5e699a0cec2a088"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_e9d49e32f517f00d1223b621fa"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_aee6b67413431d86d234a3cbc8"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_c2d6b77153697a1d6da97e004d"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_676a427c6bdfe3c1716c764370"`,
    );
    await queryRunner.query(
      `ALTER TABLE "branch_product" DROP COLUMN "syncTxid"`,
    );
    await queryRunner.query(`ALTER TABLE "modifier" DROP COLUMN "syncTxid"`);
    await queryRunner.query(
      `ALTER TABLE "modifier_group" DROP COLUMN "syncTxid"`,
    );
    await queryRunner.query(
      `ALTER TABLE "product_variant" DROP COLUMN "syncTxid"`,
    );
    await queryRunner.query(`ALTER TABLE "product" DROP COLUMN "syncTxid"`);
    await queryRunner.query(
      `ALTER TABLE "menu_category" DROP COLUMN "syncTxid"`,
    );
  }
}
