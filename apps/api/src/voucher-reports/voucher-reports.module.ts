import { Module } from '@nestjs/common';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { CorporateModule } from '../corporate/corporate.module.js';
import { VoucherReportsService } from './voucher-reports.service.js';
import { VoucherReportsController } from './voucher-reports.controller.js';

/** Voucher reports: gift voucher liability, discounts, corporate money (kept apart). */
@Module({
  imports: [TenancyModule, CorporateModule],
  controllers: [VoucherReportsController],
  providers: [VoucherReportsService],
})
export class VoucherReportsModule {}
