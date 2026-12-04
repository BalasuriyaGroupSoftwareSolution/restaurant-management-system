import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { SETUP_ROLES } from '@dineflow/shared-types';
import { TenantScoped } from '../context/tenant-scoped.decorator.js';
import { CurrentTenant } from '../context/current-tenant.decorator.js';
import type { TenantContext } from '../context/tenant-context.js';
import { BranchService } from './branch.service.js';
import { CreateBranchDto, UpdateBranchDto } from './branch.dto.js';

@Controller('branches')
export class BranchController {
  constructor(private readonly service: BranchService) {}

  @Get()
  @TenantScoped()
  list(@CurrentTenant() ctx: TenantContext) {
    return this.service.list(ctx);
  }

  @Get(':id')
  @TenantScoped()
  get(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.service.get(ctx, id);
  }

  @Post()
  @TenantScoped(...SETUP_ROLES)
  create(@CurrentTenant() ctx: TenantContext, @Body() dto: CreateBranchDto) {
    return this.service.create(ctx, dto);
  }

  @Patch(':id')
  @TenantScoped(...SETUP_ROLES)
  update(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: UpdateBranchDto) {
    return this.service.update(ctx, id, dto);
  }
}
