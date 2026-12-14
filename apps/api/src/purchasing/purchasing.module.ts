import { Module } from '@nestjs/common';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { EntitlementsModule } from '../entitlements/entitlements.module.js';
import { BackOfficeModule } from '../back-office/back-office.module.js';
import { PurchasingService } from './purchasing.service.js';
import { PurchasingController } from './purchasing.controller.js';

/** Suppliers and purchasing (Phase 3). */
@Module({
  imports: [TenancyModule, AuditModule, EntitlementsModule, BackOfficeModule],
  controllers: [PurchasingController],
  providers: [PurchasingService],
  exports: [PurchasingService],
})
export class PurchasingModule {}
