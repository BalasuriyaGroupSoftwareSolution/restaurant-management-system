import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { VouchersService } from './vouchers.service.js';
import { VoucherRedemptionService } from './voucher-redemption.service.js';
import { TillVouchersController, VouchersController } from './vouchers.controller.js';

/** Vouchers: campaigns, issuing, the balance ledger and redemption on the till. Entitlements are global. */
@Module({
  imports: [TenancyModule, AuditModule],
  controllers: [VouchersController, TillVouchersController],
  providers: [VouchersService, VoucherRedemptionService],
  exports: [VouchersService, VoucherRedemptionService],
})
export class VouchersModule {}
