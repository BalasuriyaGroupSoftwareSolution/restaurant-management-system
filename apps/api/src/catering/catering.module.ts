import { Module } from '@nestjs/common';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { EntitlementsModule } from '../entitlements/entitlements.module.js';
import { CateringService } from './catering.service.js';
import { CateringController } from './catering.controller.js';

/** Catering quotes and event orders (Phase 7). */
@Module({
  imports: [TenancyModule, AuditModule, EntitlementsModule],
  controllers: [CateringController],
  providers: [CateringService],
})
export class CateringModule {}
