import { Module } from '@nestjs/common';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { EntitlementsModule } from '../entitlements/entitlements.module.js';
import { StockInsightModule } from '../stock-insight/stock-insight.module.js';
import { FinanceService } from './finance.service.js';
import { FinanceController } from './finance.controller.js';

/** Cash and finance (Phase 5). */
@Module({
  imports: [TenancyModule, AuditModule, EntitlementsModule, StockInsightModule],
  controllers: [FinanceController],
  providers: [FinanceService],
})
export class FinanceModule {}
