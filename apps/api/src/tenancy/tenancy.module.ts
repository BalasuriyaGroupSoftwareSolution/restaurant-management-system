import { AuditModule } from '../audit/audit.module.js';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserEntity } from '../user-domain/user/entities/user.entity.js';
import {
  BranchEntity,
  RolePermissionsEntity,
  StaffMemberEntity,
  TaxProfileEntity,
  TenantEntity,
  TerminalEntity,
} from './entities/index.js';
import { TenantContextGuard } from './context/tenant-context.guard.js';
import { PermissionGuard } from './context/permission.guard.js';
import { TenantService } from './tenants/tenant.service.js';
import { TenantController } from './tenants/tenant.controller.js';
import { TaxProfileService } from './tax-profiles/tax-profile.service.js';
import { TaxProfileController } from './tax-profiles/tax-profile.controller.js';
import { BranchService } from './branches/branch.service.js';
import { BranchController } from './branches/branch.controller.js';
import { TerminalService } from './terminals/terminal.service.js';
import { TerminalController } from './terminals/terminal.controller.js';
import { TerminalStaffService } from './terminals/terminal-staff.service.js';
import { DeviceAuthGuard } from './terminals/device-auth.guard.js';
import { StaffService } from './staff/staff.service.js';
import { StaffController } from './staff/staff.controller.js';
import { RolePermissionsService } from './roles/role-permissions.service.js';
import { RolePermissionsController } from './roles/role-permissions.controller.js';
import { PlanEntity } from '../platform/entities/plan.entity.js';
import { SubscriptionEntity } from '../platform/entities/subscription.entity.js';
import { PlanLimitsService } from '../platform/plan-limits.service.js';

/**
 * Stage 2: multi-tenant core. Tenants, legal entities (tax profiles),
 * branches, POS terminals with pairing and deactivation, staff with roles
 * and PINs, and per-tenant permission lists for each role.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      TenantEntity,
      TaxProfileEntity,
      BranchEntity,
      TerminalEntity,
      StaffMemberEntity,
      RolePermissionsEntity,
      UserEntity,
      PlanEntity,
      SubscriptionEntity,
    ]),
    // Role permission changes are written to the audit log.
    AuditModule,
  ],
  controllers: [
    TenantController,
    TaxProfileController,
    BranchController,
    TerminalController,
    StaffController,
    RolePermissionsController,
  ],
  providers: [
    TenantContextGuard,
    PermissionGuard,
    DeviceAuthGuard,
    TenantService,
    TaxProfileService,
    BranchService,
    TerminalService,
    TerminalStaffService,
    StaffService,
    RolePermissionsService,
    PlanLimitsService,
  ],
  exports: [TenantContextGuard, PermissionGuard, DeviceAuthGuard, TerminalService, TenantService, PlanLimitsService, TypeOrmModule],
})
export class TenancyModule {}
