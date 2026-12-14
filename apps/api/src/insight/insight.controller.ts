import { BadRequestException, applyDecorators, Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query, SetMetadata, UseGuards } from '@nestjs/common';
import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { FeatureKey, Permission, SETUP_ROLES } from '@dineflow/shared-types';
import { CurrentTenant } from '../tenancy/context/current-tenant.decorator.js';
import { TENANT_ROLES_KEY, type TenantContext } from '../tenancy/context/tenant-context.js';
import { TenantContextGuard } from '../tenancy/context/tenant-context.guard.js';
import { FeatureGuard, REQUIRED_FEATURES_KEY, TenantFeature } from '../entitlements/feature.guard.js';
import { InsightService } from './insight.service.js';

const ID = /^[A-Za-z0-9_-]{1,40}$/;
/** Owner or admin, with the Regions module. */
const SetupRegions = () =>
  applyDecorators(SetMetadata(TENANT_ROLES_KEY, SETUP_ROLES), SetMetadata(REQUIRED_FEATURES_KEY, [FeatureKey.MULTI_BRANCH_REGIONS]), UseGuards(TenantContextGuard, FeatureGuard));

export class RegionDto {
  @IsString() @MaxLength(60) name!: string;
}
export class BranchRegionDto {
  @IsOptional() @Matches(ID) regionId?: string | null;
}

/** Phase 6: compare periods, branches and regions; product mix, staff, busy hours, menu engineering, forecasts. */
@Controller('analytics')
export class InsightController {
  constructor(private readonly insight: InsightService) {}

  @Get('compare')
  @TenantFeature([FeatureKey.ANALYTICS_ADVANCED], Permission.REPORTS_VIEW)
  compare(@CurrentTenant() ctx: TenantContext, @Query('from') from?: string, @Query('to') to?: string, @Query('branchId') branchId?: string) {
    return this.insight.compare(ctx, from, to, branchId || undefined);
  }

  @Get('products')
  @TenantFeature([FeatureKey.ANALYTICS_ADVANCED], Permission.REPORTS_VIEW)
  products(@CurrentTenant() ctx: TenantContext, @Query('from') from?: string, @Query('to') to?: string, @Query('branchId') branchId?: string) {
    return this.insight.products(ctx, from, to, branchId || undefined);
  }

  @Get('staff')
  @TenantFeature([FeatureKey.ANALYTICS_ADVANCED], Permission.REPORTS_VIEW)
  staff(@CurrentTenant() ctx: TenantContext, @Query('from') from?: string, @Query('to') to?: string, @Query('branchId') branchId?: string) {
    return this.insight.staff(ctx, from, to, branchId || undefined);
  }

  @Get('hours')
  @TenantFeature([FeatureKey.ANALYTICS_ADVANCED], Permission.REPORTS_VIEW)
  hours(@CurrentTenant() ctx: TenantContext, @Query('from') from?: string, @Query('to') to?: string, @Query('branchId') branchId?: string) {
    return this.insight.hours(ctx, from, to, branchId || undefined);
  }

  @Get('menu-engineering')
  @TenantFeature([FeatureKey.MENU_ENGINEERING], Permission.REPORTS_VIEW)
  menuEngineering(@CurrentTenant() ctx: TenantContext, @Query('from') from?: string, @Query('to') to?: string, @Query('branchId') branchId?: string) {
    return this.insight.menuEngineering(ctx, from, to, branchId || undefined);
  }

  @Get('forecast/sales')
  @TenantFeature([FeatureKey.ANALYTICS_FORECASTING], Permission.REPORTS_VIEW)
  forecast(@CurrentTenant() ctx: TenantContext, @Query('branchId') branchId?: string, @Query('days') days?: string) {
    return this.insight.forecast(ctx, branchId || undefined, days ? Number(days) || 14 : 14);
  }

  @Get('forecast/items')
  @TenantFeature([FeatureKey.ANALYTICS_FORECASTING], Permission.REPORTS_VIEW)
  itemForecast(@CurrentTenant() ctx: TenantContext, @Query('branchId') branchId?: string, @Query('days') days?: string) {
    return this.insight.itemForecast(ctx, branchId || undefined, days ? Number(days) || 7 : 7);
  }

  @Get('promotions')
  @TenantFeature([FeatureKey.ANALYTICS_ADVANCED], Permission.REPORTS_VIEW)
  promotions(@CurrentTenant() ctx: TenantContext, @Query('from') from?: string, @Query('to') to?: string, @Query('branchId') branchId?: string) {
    return this.insight.promotions(ctx, from, to, branchId || undefined);
  }

  @Get('tables')
  @TenantFeature([FeatureKey.ANALYTICS_ADVANCED], Permission.REPORTS_VIEW)
  tables(@CurrentTenant() ctx: TenantContext, @Query('from') from?: string, @Query('to') to?: string, @Query('branchId') branchId?: string) {
    return this.insight.tableTurnover(ctx, from, to, branchId || undefined);
  }

  @Get('lapsed-customers')
  @TenantFeature([FeatureKey.CRM_ADVANCED], Permission.REPORTS_VIEW)
  lapsed(@CurrentTenant() ctx: TenantContext, @Query('days') days?: string) {
    return this.insight.lapsedCustomers(ctx, Number(days) || 45);
  }

  @Get('forecast/stock')
  @TenantFeature([FeatureKey.ANALYTICS_FORECASTING], Permission.REPORTS_VIEW)
  stockRunOut(@CurrentTenant() ctx: TenantContext, @Query('branchId') branchId?: string) {
    if (!branchId) throw new BadRequestException('Choose a branch');
    return this.insight.stockRunOut(ctx, branchId);
  }

  @Get('regions')
  @TenantFeature([FeatureKey.MULTI_BRANCH_REGIONS], Permission.REPORTS_VIEW)
  regions(@CurrentTenant() ctx: TenantContext) {
    return this.insight.regions(ctx);
  }
}

/** Regions are set up by the owner or an admin. */
@Controller('regions')
export class RegionsController {
  constructor(private readonly insight: InsightService) {}

  @Post()
  @SetupRegions()
  create(@CurrentTenant() ctx: TenantContext, @Body() dto: RegionDto) {
    return this.insight.saveRegion(ctx, null, dto.name);
  }

  @Put(':id')
  @SetupRegions()
  rename(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: RegionDto) {
    return this.insight.saveRegion(ctx, id, dto.name);
  }

  @Delete(':id')
  @HttpCode(204)
  @SetupRegions()
  async remove(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    await this.insight.deleteRegion(ctx, id);
  }

  @Put('branches/:branchId')
  @SetupRegions()
  setBranch(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Body() dto: BranchRegionDto) {
    return this.insight.setBranchRegion(ctx, branchId, dto.regionId ?? null);
  }
}
