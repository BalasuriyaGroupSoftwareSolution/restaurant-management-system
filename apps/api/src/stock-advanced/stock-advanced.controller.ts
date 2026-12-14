import { applyDecorators, Body, Controller, Delete, Get, HttpCode, Param, Post, Query, SetMetadata, UseGuards } from '@nestjs/common';
import { IsNumber, IsOptional, IsString, Matches, MaxLength, Min } from 'class-validator';
import { BRANCH_MANAGER_ROLES, FeatureKey } from '@dineflow/shared-types';
import { CurrentTenant } from '../tenancy/context/current-tenant.decorator.js';
import { TENANT_ROLES_KEY, type TenantContext } from '../tenancy/context/tenant-context.js';
import { TenantContextGuard } from '../tenancy/context/tenant-context.guard.js';
import { FeatureGuard, REQUIRED_FEATURES_KEY } from '../entitlements/feature.guard.js';
import { StockAdvancedService } from './stock-advanced.service.js';

/** Managers, with advanced stock. */
const Advanced = () => applyDecorators(SetMetadata(TENANT_ROLES_KEY, [...BRANCH_MANAGER_ROLES]), SetMetadata(REQUIRED_FEATURES_KEY, [FeatureKey.INVENTORY_ADVANCED]), UseGuards(TenantContextGuard, FeatureGuard));

export class BatchDto {
  @IsString() @MaxLength(40) stockItemId!: string;
  @IsString() @MaxLength(60) batchNo!: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) expiresOn!: string;
  @IsNumber() @Min(0.001) quantity!: number;
  @IsOptional() @IsNumber() @Min(0) unitCostMinor?: number | null;
}
export class SubstitutionDto {
  @IsString() @MaxLength(40) stockItemId!: string;
  @IsString() @MaxLength(40) substituteId!: string;
  @IsNumber() @Min(0.001) ratio!: number;
  @IsOptional() @IsString() @MaxLength(200) note?: string | null;
}

@Controller()
export class StockAdvancedController {
  constructor(private readonly svc: StockAdvancedService) {}

  @Get('branches/:branchId/stock-batches')
  @Advanced()
  batches(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Query('days') days?: string) {
    return this.svc.batches(ctx, branchId, Math.min(90, Math.max(1, Number(days) || 14)));
  }

  @Post('branches/:branchId/stock-batches')
  @Advanced()
  receive(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Body() dto: BatchDto) {
    return this.svc.receiveBatch(ctx, branchId, dto);
  }

  @Post('stock-batches/:id/write-off')
  @HttpCode(200)
  @Advanced()
  writeOff(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.svc.writeOff(ctx, id);
  }

  @Get('stock-substitutions')
  @Advanced()
  substitutions(@CurrentTenant() ctx: TenantContext) {
    return this.svc.substitutions(ctx);
  }

  @Post('stock-substitutions')
  @Advanced()
  add(@CurrentTenant() ctx: TenantContext, @Body() dto: SubstitutionDto) {
    return this.svc.addSubstitution(ctx, dto);
  }

  @Delete('stock-substitutions/:id')
  @HttpCode(204)
  @Advanced()
  remove(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.svc.removeSubstitution(ctx, id);
  }

  @Get('menu/products/:productId/recipe-versions')
  @Advanced()
  versions(@CurrentTenant() ctx: TenantContext, @Param('productId') productId: string) {
    return this.svc.recipeVersions(ctx, productId);
  }
}
