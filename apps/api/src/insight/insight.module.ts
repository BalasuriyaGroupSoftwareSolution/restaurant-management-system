import { Module } from '@nestjs/common';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { EntitlementsModule } from '../entitlements/entitlements.module.js';
import { StockInsightModule } from '../stock-insight/stock-insight.module.js';
import { InsightService } from './insight.service.js';
import { InsightController, RegionsController } from './insight.controller.js';

/** Phase 6: analytics, menu engineering, forecasts and regions. */
@Module({
  imports: [TenancyModule, AuditModule, EntitlementsModule, StockInsightModule],
  controllers: [InsightController, RegionsController],
  providers: [InsightService],
  exports: [InsightService],
})
export class InsightModule {}
