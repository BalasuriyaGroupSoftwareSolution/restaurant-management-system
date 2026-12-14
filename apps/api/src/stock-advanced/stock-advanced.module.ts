import { Module } from '@nestjs/common';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { EntitlementsModule } from '../entitlements/entitlements.module.js';
import { BackOfficeModule } from '../back-office/back-office.module.js';
import { StockAdvancedService } from './stock-advanced.service.js';
import { StockAdvancedController } from './stock-advanced.controller.js';

/** Batches and expiry, recipe versions, ingredient swaps (advanced stock). */
@Module({
  imports: [TenancyModule, AuditModule, EntitlementsModule, BackOfficeModule],
  controllers: [StockAdvancedController],
  providers: [StockAdvancedService],
})
export class StockAdvancedModule {}
