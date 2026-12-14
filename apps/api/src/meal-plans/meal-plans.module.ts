import { Module } from '@nestjs/common';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { EntitlementsModule } from '../entitlements/entitlements.module.js';
import { MealPlansService } from './meal-plans.service.js';
import { MealPlansController } from './meal-plans.controller.js';

/** Prepaid meal plans (Phase 7). */
@Module({
  imports: [TenancyModule, AuditModule, EntitlementsModule],
  controllers: [MealPlansController],
  providers: [MealPlansService],
  exports: [MealPlansService],
})
export class MealPlansModule {}
