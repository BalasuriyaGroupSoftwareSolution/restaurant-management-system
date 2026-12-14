import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Staged rollout for POS updates. pos_release.rolloutPercent is the share of
 * tills (0-100) offered a release. Existing releases stay at 100 (every till).
 */
export class AddPosReleaseRollout1797100000000 implements MigrationInterface {
    name = 'AddPosReleaseRollout1797100000000'

    public async up(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "pos_release" ADD "rolloutPercent" smallint NOT NULL DEFAULT 100`);
    }

    public async down(queryRunner: QueryRunner): Promise<void> {
        await queryRunner.query(`ALTER TABLE "pos_release" DROP COLUMN "rolloutPercent"`);
    }
}
