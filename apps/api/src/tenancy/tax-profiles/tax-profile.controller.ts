import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { SETUP_ROLES } from '@dineflow/shared-types';
import { TenantScoped } from '../context/tenant-scoped.decorator.js';
import { CurrentTenant } from '../context/current-tenant.decorator.js';
import type { TenantContext } from '../context/tenant-context.js';
import { TaxProfileService } from './tax-profile.service.js';
import { CreateTaxProfileDto, UpdateTaxProfileDto } from './tax-profile.dto.js';

@Controller('tax-profiles')
@TenantScoped(...SETUP_ROLES)
export class TaxProfileController {
  constructor(private readonly service: TaxProfileService) {}

  @Get()
  list(@CurrentTenant() ctx: TenantContext) {
    return this.service.list(ctx);
  }

  @Get(':id')
  get(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.service.get(ctx, id);
  }

  @Post()
  create(@CurrentTenant() ctx: TenantContext, @Body() dto: CreateTaxProfileDto) {
    return this.service.create(ctx, dto);
  }

  @Patch(':id')
  update(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: UpdateTaxProfileDto) {
    return this.service.update(ctx, id, dto);
  }
}
