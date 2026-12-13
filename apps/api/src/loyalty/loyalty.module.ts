import { VouchersModule } from '../vouchers/vouchers.module.js';
import { Module } from '@nestjs/common';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { EntitlementsModule } from '../entitlements/entitlements.module.js';
import { LoyaltyService } from './loyalty.service.js';
import { LoyaltyController } from './loyalty.controller.js';

/** Optional loyalty points (Stage 10): settings, balances and every change to them. */
@Module({
  imports: [TenancyModule, AuditModule, EntitlementsModule, VouchersModule],
  controllers: [LoyaltyController],
  providers: [LoyaltyService],
  exports: [LoyaltyService],
})
export class LoyaltyModule {}
