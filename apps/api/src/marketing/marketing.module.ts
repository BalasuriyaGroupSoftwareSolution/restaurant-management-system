import { Module } from '@nestjs/common';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { EntitlementsModule } from '../entitlements/entitlements.module.js';
import { MarketingService } from './marketing.service.js';
import { MarketingController, UnsubscribeController } from './marketing.controller.js';

/** Marketing campaigns to customers who agreed (Phase 7). Email is sent through the EmailService when the app has one. */
@Module({
  imports: [TenancyModule, AuditModule, EntitlementsModule],
  controllers: [MarketingController, UnsubscribeController],
  providers: [MarketingService],
  exports: [MarketingService],
})
export class MarketingModule {}
