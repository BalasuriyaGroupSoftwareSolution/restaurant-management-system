import { Body, Controller, Delete, Get, Param, Patch, Post } from '@nestjs/common';
import { IsIn, IsInt, IsOptional, IsString, Length, Max, Min } from 'class-validator';
import { BRANCH_MANAGER_ROLES } from '@dineflow/shared-types';
import { TenantScoped } from '../../tenancy/context/tenant-scoped.decorator.js';
import { CurrentTenant } from '../../tenancy/context/current-tenant.decorator.js';
import { assertTenantWideAccess } from '../../tenancy/context/roles.js';
import type { TenantContext } from '../../tenancy/context/tenant-context.js';
import { OptionPresetKind } from '../entities/menu-option-preset.entity.js';
import { OptionPresetService } from './option-preset.service.js';

export class CreateOptionPresetDto {
  @IsIn(Object.values(OptionPresetKind))
  kind!: OptionPresetKind;

  @IsString()
  @Length(1, 30)
  name!: string;
}

export class UpdateOptionPresetDto {
  @IsOptional()
  @IsString()
  @Length(1, 30)
  name?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1000)
  sortOrder?: number;
}

/** The restaurant's standard lists of types and portions (Menu > Types & portions list). */
@Controller('menu/option-presets')
export class OptionPresetController {
  constructor(private readonly service: OptionPresetService) {}

  @Get()
  @TenantScoped()
  list(@CurrentTenant() ctx: TenantContext) {
    return this.service.list(ctx);
  }

  @Post()
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  create(@CurrentTenant() ctx: TenantContext, @Body() dto: CreateOptionPresetDto) {
    assertTenantWideAccess(ctx);
    return this.service.create(ctx, dto.kind, dto.name);
  }

  @Patch(':id')
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  update(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: UpdateOptionPresetDto) {
    assertTenantWideAccess(ctx);
    return this.service.update(ctx, id, dto);
  }

  @Delete(':id')
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  remove(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    assertTenantWideAccess(ctx);
    return this.service.remove(ctx, id);
  }
}
