import { MigrationInterface, QueryRunner } from 'typeorm';

/** Phase 7: the restaurant's own account codes for the journal export. */
export class AccountMapping1797470000000 implements MigrationInterface {
  name = 'AccountMapping1797470000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE "account_mapping" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "key" character varying(40) NOT NULL, "code" character varying(30) NOT NULL, "name" character varying(80) NOT NULL, CONSTRAINT "PK_093ace52b2f690ca80650b3fe03" PRIMARY KEY ("id"))`);
    await q.query(`CREATE INDEX "IDX_ff2363e29105e318c73f3a87a3" ON "account_mapping"  ("tenantId") `);
    await q.query(`CREATE UNIQUE INDEX "UQ_ACCOUNT_MAPPING_KEY" ON "account_mapping"  ("tenantId", "key") `);
    await q.query(`ALTER TABLE "account_mapping" ADD CONSTRAINT "FK_ff2363e29105e318c73f3a87a34" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "account_mapping" DROP CONSTRAINT "FK_ff2363e29105e318c73f3a87a34"`);
    await q.query(`DROP INDEX "public"."UQ_ACCOUNT_MAPPING_KEY"`);
    await q.query(`DROP INDEX "public"."IDX_ff2363e29105e318c73f3a87a3"`);
    await q.query(`DROP TABLE "account_mapping"`);
  }
}
