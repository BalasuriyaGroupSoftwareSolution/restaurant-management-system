import { Module } from '@nestjs/common';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { EntitlementsModule } from '../entitlements/entitlements.module.js';
import { AccountingService } from './accounting.service.js';
import { AccountingController } from './accounting.controller.js';

/** Journal export with the restaurant's own account codes (Phase 7). */
@Module({
  imports: [TenancyModule, AuditModule, EntitlementsModule],
  controllers: [AccountingController],
  providers: [AccountingService],
})
export class AccountingModule {}
