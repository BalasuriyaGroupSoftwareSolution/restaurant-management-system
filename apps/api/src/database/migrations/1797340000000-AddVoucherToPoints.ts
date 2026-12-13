import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Loyalty v2: voucher balance to points. The programme gets a conversion
 * rate (null = off) and the voucher ledger a CONVERT line type. The check
 * keeps its name, so TypeORM does not see the change; it is written by hand.
 */
export class AddVoucherToPoints1797340000000 implements MigrationInterface {
  name = 'AddVoucherToPoints1797340000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "loyalty_program" ADD "voucherConvertBp" integer`);
    await q.query(`ALTER TABLE "loyalty_program" ADD CONSTRAINT "CHK_LOYALTY_PROGRAM_CONVERT" CHECK ("voucherConvertBp" IS NULL OR ("voucherConvertBp" >= 100 AND "voucherConvertBp" <= 30000))`);
    await q.query(`ALTER TABLE "voucher_ledger" DROP CONSTRAINT "CHK_VOUCHER_LEDGER_TYPE"`);
    await q.query(`ALTER TABLE "voucher_ledger" ADD CONSTRAINT "CHK_VOUCHER_LEDGER_TYPE" CHECK ("type" IN ('ISSUE', 'REDEEM', 'REVERSE', 'ADJUST', 'EXPIRE', 'CANCEL', 'FORFEIT', 'CONVERT'))`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "voucher_ledger" DROP CONSTRAINT "CHK_VOUCHER_LEDGER_TYPE"`);
    await q.query(`ALTER TABLE "voucher_ledger" ADD CONSTRAINT "CHK_VOUCHER_LEDGER_TYPE" CHECK ("type" IN ('ISSUE', 'REDEEM', 'REVERSE', 'ADJUST', 'EXPIRE', 'CANCEL', 'FORFEIT'))`);
    await q.query(`ALTER TABLE "loyalty_program" DROP CONSTRAINT "CHK_LOYALTY_PROGRAM_CONVERT"`);
    await q.query(`ALTER TABLE "loyalty_program" DROP COLUMN "voucherConvertBp"`);
  }
}
