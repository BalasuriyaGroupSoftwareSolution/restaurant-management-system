import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddCustomers1796950000000 implements MigrationInterface {
  name = 'AddCustomers1796950000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "customer" (
        "id" character varying(12) NOT NULL,
        "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "tenantId" character varying(12) NOT NULL,
        "name" character varying(120) NOT NULL,
        "phone" character varying(30) NOT NULL,
        "phoneNormalized" character varying(15) NOT NULL,
        "deliveryAddress" character varying(400),
        CONSTRAINT "PK_CUSTOMER" PRIMARY KEY ("id")
      )`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_CUSTOMER_TENANT" ON "customer" ("tenantId")`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_CUSTOMER_TENANT_PHONE" ON "customer" ("tenantId", "phoneNormalized")`,
    );
    await queryRunner.query(
      `ALTER TABLE "customer" ADD CONSTRAINT "FK_CUSTOMER_TENANT" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "customer" DROP CONSTRAINT "FK_CUSTOMER_TENANT"`,
    );
    await queryRunner.query(`DROP INDEX "public"."UQ_CUSTOMER_TENANT_PHONE"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_CUSTOMER_TENANT"`);
    await queryRunner.query(`DROP TABLE "customer"`);
  }
}
