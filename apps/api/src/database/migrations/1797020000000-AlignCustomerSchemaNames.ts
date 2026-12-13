import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Names only: no table, column or data changes.
 *
 * The customer, promotion and loyalty migrations were written by hand with
 * readable names (IDX_CUSTOMER_TENANT, FK_COUPON_TENANT...). The tenantId
 * index and tenant foreign key come from TenantOwnedEntity, whose names
 * TypeORM works out itself, so `migration:generate` saw them as different and
 * would have dropped and remade them. This renames them to TypeORM's names
 * (and adds the tenantId index where a table had none), so the entities and
 * the database match again. The entities now also declare the other indexes,
 * checks, unique constraints and foreign keys by their names.
 */
const TENANT_KEYS: { table: string; index: string | null; newIndex: string; fk: string; newFk: string }[] = [
  { table: 'customer', index: 'IDX_CUSTOMER_TENANT', newIndex: 'IDX_3a9e57ca250bf376b955847491', fk: 'FK_CUSTOMER_TENANT', newFk: 'FK_3a9e57ca250bf376b9558474912' },
  { table: 'audit_log', index: 'IDX_AUDIT_LOG_TENANT', newIndex: 'IDX_4167b21288ab6e16239cb1d501', fk: 'FK_AUDIT_LOG_TENANT', newFk: 'FK_4167b21288ab6e16239cb1d5016' },
  { table: 'promotion', index: 'IDX_PROMOTION_TENANT', newIndex: 'IDX_6ad2aa5d9ba2cb6346f194c922', fk: 'FK_PROMOTION_TENANT', newFk: 'FK_6ad2aa5d9ba2cb6346f194c922c' },
  { table: 'promotion_redemption', index: 'IDX_PROMOTION_REDEMPTION_TENANT', newIndex: 'IDX_728152872e44ee327b17ee9495', fk: 'FK_PROMOTION_REDEMPTION_TENANT', newFk: 'FK_728152872e44ee327b17ee9495e' },
  { table: 'promotion_revision', index: 'IDX_PROMOTION_REVISION_TENANT', newIndex: 'IDX_d82c47182c6b7281df47b2f8b6', fk: 'FK_PROMOTION_REVISION_TENANT', newFk: 'FK_d82c47182c6b7281df47b2f8b63' },
  { table: 'coupon', index: null, newIndex: 'IDX_86e95ee23640c91ea4028e4088', fk: 'FK_COUPON_TENANT', newFk: 'FK_86e95ee23640c91ea4028e40881' },
  { table: 'customer_stats', index: 'IDX_CUSTOMER_STATS_TENANT', newIndex: 'IDX_f8b3818351e41433c55bd44dd9', fk: 'FK_CUSTOMER_STATS_TENANT', newFk: 'FK_f8b3818351e41433c55bd44dd95' },
  { table: 'customer_segment', index: null, newIndex: 'IDX_5ceaaeda9b32a6d281dfda1055', fk: 'FK_CUSTOMER_SEGMENT_TENANT', newFk: 'FK_5ceaaeda9b32a6d281dfda1055a' },
  { table: 'customer_recommendation', index: null, newIndex: 'IDX_bd80501e4a5e943e1f7639b5c4', fk: 'FK_CUSTOMER_RECOMMENDATION_TENANT', newFk: 'FK_bd80501e4a5e943e1f7639b5c42' },
  { table: 'loyalty_program', index: null, newIndex: 'IDX_7e9bb9a234eaea833ba795dd0d', fk: 'FK_LOYALTY_PROGRAM_TENANT', newFk: 'FK_7e9bb9a234eaea833ba795dd0d1' },
  { table: 'loyalty_account', index: 'IDX_LOYALTY_ACCOUNT_TENANT', newIndex: 'IDX_198f22f9e564fd59e5ccb98a5c', fk: 'FK_LOYALTY_ACCOUNT_TENANT', newFk: 'FK_198f22f9e564fd59e5ccb98a5cc' },
  { table: 'loyalty_transaction', index: null, newIndex: 'IDX_a53ffb5035b1ba3e06057df5ef', fk: 'FK_LOYALTY_TRANSACTION_TENANT', newFk: 'FK_a53ffb5035b1ba3e06057df5ef2' },
];
/** promotionId foreign keys declared as relations on the entities. */
const PROMOTION_KEYS = [
  { table: 'promotion_redemption', fk: 'FK_PROMOTION_REDEMPTION_PROMOTION', newFk: 'FK_b9b2968d1d412b6c9ae85b3c7a6' },
  { table: 'promotion_revision', fk: 'FK_PROMOTION_REVISION_PROMOTION', newFk: 'FK_d803dd6ef983ac1ef82ae103cea' },
];

export class AlignCustomerSchemaNames1797020000000 implements MigrationInterface {
  name = 'AlignCustomerSchemaNames1797020000000';

  public async up(q: QueryRunner): Promise<void> {
    for (const k of TENANT_KEYS) {
      if (k.index) await q.query(`ALTER INDEX "${k.index}" RENAME TO "${k.newIndex}"`);
      else await q.query(`CREATE INDEX "${k.newIndex}" ON "${k.table}" ("tenantId")`);
      await q.query(`ALTER TABLE "${k.table}" RENAME CONSTRAINT "${k.fk}" TO "${k.newFk}"`);
    }
    for (const k of PROMOTION_KEYS) await q.query(`ALTER TABLE "${k.table}" RENAME CONSTRAINT "${k.fk}" TO "${k.newFk}"`);
  }

  public async down(q: QueryRunner): Promise<void> {
    for (const k of PROMOTION_KEYS) await q.query(`ALTER TABLE "${k.table}" RENAME CONSTRAINT "${k.newFk}" TO "${k.fk}"`);
    for (const k of [...TENANT_KEYS].reverse()) {
      await q.query(`ALTER TABLE "${k.table}" RENAME CONSTRAINT "${k.newFk}" TO "${k.fk}"`);
      if (k.index) await q.query(`ALTER INDEX "${k.newIndex}" RENAME TO "${k.index}"`);
      else await q.query(`DROP INDEX "${k.newIndex}"`);
    }
  }
}
