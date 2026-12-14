import { Module } from '@nestjs/common';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { EntitlementsModule } from '../entitlements/entitlements.module.js';
import { BackOfficeModule } from '../back-office/back-office.module.js';
import { StockInsightService } from './stock-insight.service.js';
import { StockInsightController } from './stock-insight.controller.js';

/** Food cost, waste and transfers between branches (Phase 3). */
@Module({
  imports: [TenancyModule, AuditModule, EntitlementsModule, BackOfficeModule],
  controllers: [StockInsightController],
  providers: [StockInsightService],
  exports: [StockInsightService],
})
export class StockInsightModule {}
