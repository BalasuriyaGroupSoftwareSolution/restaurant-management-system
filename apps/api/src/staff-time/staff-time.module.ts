import { Module } from '@nestjs/common';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { EntitlementsModule } from '../entitlements/entitlements.module.js';
import { StaffTimeService } from './staff-time.service.js';
import { StaffTimeController } from './staff-time.controller.js';

/** Attendance and rosters (Phase 4, HR). */
@Module({
  imports: [TenancyModule, AuditModule, EntitlementsModule],
  controllers: [StaffTimeController],
  providers: [StaffTimeService],
  exports: [StaffTimeService],
})
export class StaffTimeModule {}
