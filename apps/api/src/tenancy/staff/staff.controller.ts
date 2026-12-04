import { Body, Controller, Get, HttpCode, Param, Patch, Post, Put } from '@nestjs/common';
import { BRANCH_MANAGER_ROLES } from '@dineflow/shared-types';
import { TenantScoped } from '../context/tenant-scoped.decorator.js';
import { CurrentTenant } from '../context/current-tenant.decorator.js';
import type { TenantContext } from '../context/tenant-context.js';
import { StaffService } from './staff.service.js';
import { CreateStaffDto, SetPinDto, UpdateStaffDto } from './staff.dto.js';

@Controller('staff')
export class StaffController {
  constructor(private readonly service: StaffService) {}

  @Get()
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  list(@CurrentTenant() ctx: TenantContext) {
    return this.service.list(ctx);
  }

  @Get(':id')
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  get(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.service.get(ctx, id);
  }

  @Post()
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  create(@CurrentTenant() ctx: TenantContext, @Body() dto: CreateStaffDto) {
    return this.service.create(ctx, dto);
  }

  @Patch(':id')
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  update(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: UpdateStaffDto) {
    return this.service.update(ctx, id, dto);
  }

  /** Any staff member may set their own PIN; managers may set PINs for people below them. */
  @Put(':id/pin')
  @HttpCode(204)
  @TenantScoped()
  setPin(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: SetPinDto) {
    return this.service.setPin(ctx, id, dto.pin);
  }
}
