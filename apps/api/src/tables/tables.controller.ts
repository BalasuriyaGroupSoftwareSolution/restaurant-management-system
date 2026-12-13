import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { IsIn, IsInt, IsOptional, IsString, Length, Matches, Max, Min } from 'class-validator';
import { FeatureKey, Permission } from '@dineflow/shared-types';
import { CurrentTenant } from '../tenancy/context/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { TenantFeature } from '../entitlements/feature.guard.js';
import { TablesService } from './tables.service.js';

const ID = /^[A-Za-z0-9_-]{1,12}$/;

export class FloorPlanDto {
  @IsString()
  @Length(1, 60)
  name!: string;

  @IsOptional()
  @IsInt()
  @Min(4)
  @Max(40)
  width?: number;

  @IsOptional()
  @IsInt()
  @Min(4)
  @Max(40)
  height?: number;

  @IsOptional()
  @IsInt()
  sortOrder?: number;
}

export class TableDto {
  @IsString()
  @Length(1, 20)
  label!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  seats?: number;

  @IsOptional()
  @IsIn(['SQUARE', 'ROUND', 'LONG'])
  shape?: 'SQUARE' | 'ROUND' | 'LONG';

  @IsOptional() @IsInt() @Min(0) @Max(39) x?: number;
  @IsOptional() @IsInt() @Min(0) @Max(39) y?: number;
  @IsOptional() @IsInt() @Min(1) @Max(40) w?: number;
  @IsOptional() @IsInt() @Min(1) @Max(40) h?: number;

  /** Move the table to another area of the same branch. */
  @IsOptional()
  @Matches(ID)
  floorPlanId?: string;
}

/** Floor plans and tables (tables module; managers with settings rights). */
@Controller()
export class TablesController {
  constructor(private readonly tables: TablesService) {}

  @Get('branches/:branchId/floor-plans')
  @TenantFeature([FeatureKey.TABLES_BASIC], Permission.SETTINGS_MANAGE)
  list(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string) {
    return this.tables.list(ctx, branchId);
  }

  @Post('branches/:branchId/floor-plans')
  @TenantFeature([FeatureKey.TABLES_BASIC], Permission.SETTINGS_MANAGE)
  createPlan(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Body() dto: FloorPlanDto) {
    return this.tables.createPlan(ctx, branchId, dto);
  }

  @Patch('floor-plans/:id')
  @TenantFeature([FeatureKey.TABLES_BASIC], Permission.SETTINGS_MANAGE)
  updatePlan(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: FloorPlanDto) {
    return this.tables.updatePlan(ctx, id, dto);
  }

  @Delete('floor-plans/:id')
  @HttpCode(204)
  @TenantFeature([FeatureKey.TABLES_BASIC], Permission.SETTINGS_MANAGE)
  async archivePlan(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    await this.tables.archivePlan(ctx, id);
  }

  @Post('floor-plans/:id/tables')
  @TenantFeature([FeatureKey.TABLES_BASIC], Permission.SETTINGS_MANAGE)
  createTable(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: TableDto) {
    return this.tables.createTable(ctx, id, dto);
  }

  @Patch('tables/:id')
  @TenantFeature([FeatureKey.TABLES_BASIC], Permission.SETTINGS_MANAGE)
  updateTable(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: TableDto) {
    return this.tables.updateTable(ctx, id, dto);
  }

  @Delete('tables/:id')
  @HttpCode(204)
  @TenantFeature([FeatureKey.TABLES_BASIC], Permission.SETTINGS_MANAGE)
  async archiveTable(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    await this.tables.archiveTable(ctx, id);
  }
}
