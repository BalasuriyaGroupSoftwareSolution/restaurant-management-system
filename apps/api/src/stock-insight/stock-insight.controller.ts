import { applyDecorators, Body, Controller, Get, Post, Query, SetMetadata, UseGuards } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsNumber, IsOptional, IsString, Matches, MaxLength, Min, ValidateNested } from 'class-validator';
import { BRANCH_MANAGER_ROLES, FeatureKey, StaffRole } from '@dineflow/shared-types';
import { CurrentTenant } from '../tenancy/context/current-tenant.decorator.js';
import { TENANT_ROLES_KEY, type TenantContext } from '../tenancy/context/tenant-context.js';
import { TenantContextGuard } from '../tenancy/context/tenant-context.guard.js';
import { FeatureGuard, REQUIRED_FEATURES_KEY } from '../entitlements/feature.guard.js';
import { StockInsightService } from './stock-insight.service.js';

/** Managers and the accountant, with the given module. */
const Insight = (feature: string, ...extra: StaffRole[]) =>
  applyDecorators(SetMetadata(TENANT_ROLES_KEY, [...BRANCH_MANAGER_ROLES, ...extra]), SetMetadata(REQUIRED_FEATURES_KEY, [feature]), UseGuards(TenantContextGuard, FeatureGuard));

const ID = /^[A-Za-z0-9_-]{1,40}$/;

export class TransferLineDto {
  @Matches(ID) stockItemId!: string;
  @IsNumber() @Min(0.001) quantity!: number;
}

export class TransferDto {
  @Matches(ID) fromBranchId!: string;
  @Matches(ID) toBranchId!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => TransferLineDto) lines!: TransferLineDto[];
  @IsOptional() @IsString() @MaxLength(300) note?: string | null;
}

@Controller()
export class StockInsightController {
  constructor(private readonly insight: StockInsightService) {}

  @Get('reports/dish-costs')
  @Insight(FeatureKey.RECIPES_COSTING, StaffRole.ACCOUNTANT)
  dishCosts(@CurrentTenant() ctx: TenantContext) {
    return this.insight.dishCosts(ctx);
  }

  @Get('reports/food-cost')
  @Insight(FeatureKey.RECIPES_COSTING, StaffRole.ACCOUNTANT)
  foodCost(@CurrentTenant() ctx: TenantContext, @Query('from') from: string, @Query('to') to: string, @Query('branchId') branchId?: string) {
    return this.insight.foodCost(ctx, from, to, branchId || undefined);
  }

  @Get('reports/waste')
  @Insight(FeatureKey.WASTE_ANALYTICS, StaffRole.ACCOUNTANT)
  waste(@CurrentTenant() ctx: TenantContext, @Query('from') from: string, @Query('to') to: string, @Query('branchId') branchId?: string) {
    return this.insight.waste(ctx, from, to, branchId || undefined);
  }

  @Get('stock-transfers')
  @Insight(FeatureKey.INVENTORY_ADVANCED, StaffRole.ACCOUNTANT)
  transfers(@CurrentTenant() ctx: TenantContext, @Query('branchId') branchId?: string) {
    return this.insight.transfers(ctx, branchId || undefined);
  }

  @Post('stock-transfers')
  @Insight(FeatureKey.INVENTORY_ADVANCED)
  transfer(@CurrentTenant() ctx: TenantContext, @Body() dto: TransferDto) {
    return this.insight.transfer(ctx, dto);
  }
}
