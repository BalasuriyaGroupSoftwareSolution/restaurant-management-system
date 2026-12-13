import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module.js';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { VouchersModule } from '../vouchers/vouchers.module.js';
import { CorporateService } from './corporate.service.js';
import { CorporateController } from './corporate.controller.js';

/** Corporate benefits: companies, agreements, employees, allowances and settlements. Vouchers come from VouchersModule. */
@Module({
  imports: [TenancyModule, AuditModule, VouchersModule],
  controllers: [CorporateController],
  providers: [CorporateService],
  exports: [CorporateService],
})
export class CorporateModule {}
