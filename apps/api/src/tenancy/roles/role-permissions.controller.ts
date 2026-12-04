import { Body, Controller, Get, Param, Put } from '@nestjs/common';
import { SETUP_ROLES, type StaffRole } from '@dineflow/shared-types';
import { TenantScoped } from '../context/tenant-scoped.decorator.js';
import { CurrentTenant } from '../context/current-tenant.decorator.js';
import type { TenantContext } from '../context/tenant-context.js';
import { RolePermissionsService } from './role-permissions.service.js';
import { UpdateRolePermissionsDto } from './role-permissions.dto.js';

@Controller('role-permissions')
export class RolePermissionsController {
  constructor(private readonly service: RolePermissionsService) {}

  /** Every staff member may read the list; the POS shows it and uses it offline. */
  @Get()
  @TenantScoped()
  list(@CurrentTenant() ctx: TenantContext) {
    return this.service.listEffective(ctx.tenantId);
  }

  @Put(':role')
  @TenantScoped(...SETUP_ROLES)
  update(
    @CurrentTenant() ctx: TenantContext,
    @Param('role') role: StaffRole,
    @Body() dto: UpdateRolePermissionsDto,
  ) {
    return this.service.update(ctx, role, dto);
  }
}
