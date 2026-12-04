import { MigrationInterface, QueryRunner } from 'typeorm';

export class InitialSchema1796411306758 implements MigrationInterface {
  name = 'InitialSchema1796411306758';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."user_status_enum" AS ENUM('Pending', 'Active', 'Deleted')`,
    );
    await queryRunner.query(
      `CREATE TABLE "user" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "email" character varying(254) NOT NULL, "passwordHash" character varying, "status" "public"."user_status_enum" NOT NULL DEFAULT 'Pending', "refreshTokenHash" character varying, "resetTokenVersion" integer NOT NULL DEFAULT '1', "firstName" character varying(100) NOT NULL, "lastName" character varying(100) NOT NULL, "profilePicKey" text, "authProvider" character varying(50) NOT NULL DEFAULT 'local', "googleId" character varying, "facebookId" character varying, "githubId" character varying, "passwordLastUpdated" TIMESTAMP WITH TIME ZONE, CONSTRAINT "UQ_e12875dfb3b1d92d7d7c5377e22" UNIQUE ("email"), CONSTRAINT "PK_cace4a159ff9f2512dd42373760" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_USER_GOOGLE_ID" ON "user"  ("googleId") WHERE "googleId" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_USER_FACEBOOK_ID" ON "user"  ("facebookId") WHERE "facebookId" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "IDX_USER_GITHUB_ID" ON "user"  ("githubId") WHERE "githubId" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE TABLE "media_asset" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "storageKey" text NOT NULL, "fileName" character varying(255) NOT NULL, "mimeType" character varying(100) NOT NULL, "fileSize" bigint NOT NULL DEFAULT '0', "userId" character varying(50) NOT NULL, CONSTRAINT "PK_facd363e2bf84400ac44913a2f3" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_MEDIA_ASSET_USER_ID" ON "media_asset"  ("userId") `,
    );
    await queryRunner.query(
      `CREATE TABLE "tenant" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "name" character varying(120) NOT NULL, "slug" character varying(40) NOT NULL, "countryCode" character(2) NOT NULL, "currencyCode" character(3) NOT NULL, "timeZone" character varying(64) NOT NULL, "status" character varying(16) NOT NULL DEFAULT 'ACTIVE', CONSTRAINT "UQ_abfd243f7bd832e806d19c5a919" UNIQUE ("slug"), CONSTRAINT "PK_da8c6efd67bb301e810e56ac139" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "tax_profile" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "legalName" character varying(200) NOT NULL, "registeredAddress" character varying(400) NOT NULL, "tin" character varying(30), "vatRegistered" boolean NOT NULL DEFAULT false, "vatNumber" character varying(30), "vatRegistrationDate" date, "filingPeriod" character varying(16) NOT NULL DEFAULT 'MONTHLY', CONSTRAINT "PK_da0671d84ec383914c421ca96f4" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_ed1d51d7bb1f89ad845f32f774" ON "tax_profile"  ("tenantId") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_TAX_PROFILE_TENANT_TIN" ON "tax_profile"  ("tenantId", "tin") WHERE "tin" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE TABLE "branch" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "name" character varying(120) NOT NULL, "code" character varying(6) NOT NULL, "invoiceSeriesCode" character varying(15) NOT NULL, "address" character varying(400) NOT NULL, "phone" character varying(30), "timeZone" character varying(64), "active" boolean NOT NULL DEFAULT true, "taxProfileId" character varying(12) NOT NULL, CONSTRAINT "PK_2e39f426e2faefdaa93c5961976" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_5930cd5b1a84792ea661ca45c3" ON "branch"  ("tenantId") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_c067056db67ce8cf12c92a7305" ON "branch"  ("taxProfileId") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_BRANCH_TENANT_SERIES" ON "branch"  ("tenantId", "invoiceSeriesCode") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_BRANCH_TENANT_CODE" ON "branch"  ("tenantId", "code") `,
    );
    await queryRunner.query(
      `CREATE TABLE "terminal" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "branchId" character varying(12) NOT NULL, "name" character varying(80) NOT NULL, "code" character varying(4) NOT NULL, "status" character varying(16) NOT NULL DEFAULT 'UNPAIRED', "pairingCodeHash" character varying(64), "pairingCodeExpiresAt" TIMESTAMP WITH TIME ZONE, "deviceSecretHash" character varying(64), "deviceLabel" character varying(120), "pairedAt" TIMESTAMP WITH TIME ZONE, "lastSeenAt" TIMESTAMP WITH TIME ZONE, "deactivatedAt" TIMESTAMP WITH TIME ZONE, "deactivationReason" character varying(200), CONSTRAINT "PK_5404f9799fb761bd9b01070356a" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_f2329398760b2ef91487dc795e" ON "terminal"  ("tenantId") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_c8e83d063047dca405119e0139" ON "terminal"  ("branchId") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_TERMINAL_PAIRING_CODE" ON "terminal"  ("pairingCodeHash") WHERE "pairingCodeHash" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_TERMINAL_BRANCH_CODE" ON "terminal"  ("branchId", "code") `,
    );
    await queryRunner.query(
      `CREATE TABLE "staff_member" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "userId" character varying(12), "displayName" character varying(100) NOT NULL, "role" character varying(16) NOT NULL, "branchId" character varying(12), "pinHash" character varying(100), "pinUpdatedAt" TIMESTAMP WITH TIME ZONE, "active" boolean NOT NULL DEFAULT true, CONSTRAINT "PK_342343208cbc30b3c14a976b0a0" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_fa53a94bb7cd156ec19bc203c1" ON "staff_member"  ("tenantId") `,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_2afebe125155f42841f916fd15" ON "staff_member"  ("branchId") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_STAFF_TENANT_USER" ON "staff_member"  ("tenantId", "userId") WHERE "userId" IS NOT NULL`,
    );
    await queryRunner.query(
      `CREATE TABLE "role_permissions" ("id" character varying(12) NOT NULL, "createdAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(), "tenantId" character varying(12) NOT NULL, "role" character varying(16) NOT NULL, "permissions" text array NOT NULL, "maxDiscountPercent" smallint NOT NULL, "version" integer NOT NULL, CONSTRAINT "PK_84059017c90bfcb701b8fa42297" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_4f9e1b4f8d012d4b8e67f9d03e" ON "role_permissions"  ("tenantId") `,
    );
    await queryRunner.query(
      `CREATE UNIQUE INDEX "UQ_ROLE_PERMISSIONS_TENANT_ROLE" ON "role_permissions"  ("tenantId", "role") `,
    );
    await queryRunner.query(
      `ALTER TABLE "media_asset" ADD CONSTRAINT "FK_23d3a5ec80b63a10a0967695f0e" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE CASCADE ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "tax_profile" ADD CONSTRAINT "FK_ed1d51d7bb1f89ad845f32f7743" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "branch" ADD CONSTRAINT "FK_5930cd5b1a84792ea661ca45c3b" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "branch" ADD CONSTRAINT "FK_c067056db67ce8cf12c92a73055" FOREIGN KEY ("taxProfileId") REFERENCES "tax_profile"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "terminal" ADD CONSTRAINT "FK_f2329398760b2ef91487dc795e3" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "terminal" ADD CONSTRAINT "FK_c8e83d063047dca405119e01398" FOREIGN KEY ("branchId") REFERENCES "branch"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "staff_member" ADD CONSTRAINT "FK_fa53a94bb7cd156ec19bc203c14" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "staff_member" ADD CONSTRAINT "FK_b567cf2b32d4fafc6b0d9a6c778" FOREIGN KEY ("userId") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "staff_member" ADD CONSTRAINT "FK_2afebe125155f42841f916fd15d" FOREIGN KEY ("branchId") REFERENCES "branch"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
    await queryRunner.query(
      `ALTER TABLE "role_permissions" ADD CONSTRAINT "FK_4f9e1b4f8d012d4b8e67f9d03ef" FOREIGN KEY ("tenantId") REFERENCES "tenant"("id") ON DELETE RESTRICT ON UPDATE NO ACTION`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "role_permissions" DROP CONSTRAINT "FK_4f9e1b4f8d012d4b8e67f9d03ef"`,
    );
    await queryRunner.query(
      `ALTER TABLE "staff_member" DROP CONSTRAINT "FK_2afebe125155f42841f916fd15d"`,
    );
    await queryRunner.query(
      `ALTER TABLE "staff_member" DROP CONSTRAINT "FK_b567cf2b32d4fafc6b0d9a6c778"`,
    );
    await queryRunner.query(
      `ALTER TABLE "staff_member" DROP CONSTRAINT "FK_fa53a94bb7cd156ec19bc203c14"`,
    );
    await queryRunner.query(
      `ALTER TABLE "terminal" DROP CONSTRAINT "FK_c8e83d063047dca405119e01398"`,
    );
    await queryRunner.query(
      `ALTER TABLE "terminal" DROP CONSTRAINT "FK_f2329398760b2ef91487dc795e3"`,
    );
    await queryRunner.query(
      `ALTER TABLE "branch" DROP CONSTRAINT "FK_c067056db67ce8cf12c92a73055"`,
    );
    await queryRunner.query(
      `ALTER TABLE "branch" DROP CONSTRAINT "FK_5930cd5b1a84792ea661ca45c3b"`,
    );
    await queryRunner.query(
      `ALTER TABLE "tax_profile" DROP CONSTRAINT "FK_ed1d51d7bb1f89ad845f32f7743"`,
    );
    await queryRunner.query(
      `ALTER TABLE "media_asset" DROP CONSTRAINT "FK_23d3a5ec80b63a10a0967695f0e"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."UQ_ROLE_PERMISSIONS_TENANT_ROLE"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_4f9e1b4f8d012d4b8e67f9d03e"`,
    );
    await queryRunner.query(`DROP TABLE "role_permissions"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_STAFF_TENANT_USER"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_2afebe125155f42841f916fd15"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_fa53a94bb7cd156ec19bc203c1"`,
    );
    await queryRunner.query(`DROP TABLE "staff_member"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_TERMINAL_BRANCH_CODE"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_TERMINAL_PAIRING_CODE"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_c8e83d063047dca405119e0139"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_f2329398760b2ef91487dc795e"`,
    );
    await queryRunner.query(`DROP TABLE "terminal"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_BRANCH_TENANT_CODE"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_BRANCH_TENANT_SERIES"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_c067056db67ce8cf12c92a7305"`,
    );
    await queryRunner.query(
      `DROP INDEX "public"."IDX_5930cd5b1a84792ea661ca45c3"`,
    );
    await queryRunner.query(`DROP TABLE "branch"`);
    await queryRunner.query(`DROP INDEX "public"."UQ_TAX_PROFILE_TENANT_TIN"`);
    await queryRunner.query(
      `DROP INDEX "public"."IDX_ed1d51d7bb1f89ad845f32f774"`,
    );
    await queryRunner.query(`DROP TABLE "tax_profile"`);
    await queryRunner.query(`DROP TABLE "tenant"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_MEDIA_ASSET_USER_ID"`);
    await queryRunner.query(`DROP TABLE "media_asset"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_USER_GITHUB_ID"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_USER_FACEBOOK_ID"`);
    await queryRunner.query(`DROP INDEX "public"."IDX_USER_GOOGLE_ID"`);
    await queryRunner.query(`DROP TABLE "user"`);
    await queryRunner.query(`DROP TYPE "public"."user_status_enum"`);
  }
}
