import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { ArrayMaxSize, IsArray, IsInt, IsOptional, IsString, Length, Matches, Max, Min } from 'class-validator';
import { FeatureKey, Permission } from '@dineflow/shared-types';
import { CurrentTenant } from '../tenancy/context/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { TenantFeature } from '../entitlements/feature.guard.js';
import { KitchenService } from './kitchen.service.js';

const ID = /^[A-Za-z0-9_-]{1,12}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class KitchenStationDto {
  @IsString()
  @Length(1, 40)
  code!: string;

  @IsString()
  @Length(1, 60)
  name!: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(240)
  targetMinutes?: number;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @Matches(ID, { each: true })
  branchIds?: string[];

  @IsOptional()
  @IsInt()
  sortOrder?: number;
}

/** Kitchen stations (KDS basic, menu managers) and the kitchen report (KDS analytics). */
@Controller()
export class KitchenController {
  constructor(private readonly kitchen: KitchenService) {}

  @Get('kitchen-stations')
  @TenantFeature([FeatureKey.KDS_BASIC], Permission.MENU_MANAGE)
  list(@CurrentTenant() ctx: TenantContext) {
    return this.kitchen.list(ctx);
  }

  @Post('kitchen-stations')
  @TenantFeature([FeatureKey.KDS_BASIC], Permission.MENU_MANAGE)
  create(@CurrentTenant() ctx: TenantContext, @Body() dto: KitchenStationDto) {
    return this.kitchen.save(ctx, null, dto);
  }

  @Patch('kitchen-stations/:id')
  @TenantFeature([FeatureKey.KDS_BASIC], Permission.MENU_MANAGE)
  update(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: KitchenStationDto) {
    return this.kitchen.save(ctx, id, dto);
  }

  @Delete('kitchen-stations/:id')
  @HttpCode(204)
  @TenantFeature([FeatureKey.KDS_BASIC], Permission.MENU_MANAGE)
  async archive(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    await this.kitchen.archive(ctx, id);
  }

  @Get('reports/kitchen')
  @TenantFeature([FeatureKey.KDS_ANALYTICS], Permission.REPORTS_VIEW)
  report(@CurrentTenant() ctx: TenantContext, @Query('from') from?: string, @Query('to') to?: string, @Query('branchId') branchId?: string) {
    if (!from || !to || !DAY.test(from) || !DAY.test(to)) throw new BadRequestException('from and to must be YYYY-MM-DD');
    return this.kitchen.report(ctx, from, to, branchId || undefined);
  }
}
