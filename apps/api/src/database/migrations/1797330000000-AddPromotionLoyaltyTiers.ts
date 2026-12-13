import { MigrationInterface, QueryRunner } from 'typeorm';

/** Loyalty v2 tier benefits: a promotion can be limited to loyalty tiers. */
export class AddPromotionLoyaltyTiers1797330000000 implements MigrationInterface {
  name = 'AddPromotionLoyaltyTiers1797330000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "promotion" ADD "loyaltyTiers" character varying(24) array NOT NULL DEFAULT '{}'`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "promotion" DROP COLUMN "loyaltyTiers"`);
  }
}
