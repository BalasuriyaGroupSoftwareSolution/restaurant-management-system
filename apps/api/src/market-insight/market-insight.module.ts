import { Module } from '@nestjs/common';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { EntitlementsModule } from '../entitlements/entitlements.module.js';
import { MarketInsightService } from './market-insight.service.js';
import { MarketInsightController } from './market-insight.controller.js';

/** E8 market insights from public prices the owner enters. */
@Module({
  imports: [TenancyModule, AuditModule, EntitlementsModule],
  controllers: [MarketInsightController],
  providers: [MarketInsightService],
  exports: [MarketInsightService],
})
export class MarketInsightModule {}
