import { Body, Controller, Get, Param, Post } from '@nestjs/common';
import { IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { Permission } from '@dineflow/shared-types';
import { TenantPermission } from '../tenancy/context/tenant-scoped.decorator.js';
import { CurrentTenant } from '../tenancy/context/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { CouponsService } from './coupons.service.js';

export class IssueCouponsDto {
  @IsInt()
  @Min(1)
  @Max(1000)
  count!: number;

  @IsOptional()
  @Matches(/^[A-Za-z0-9]{2,12}$/)
  prefix?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(12)
  customerId?: string | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  maxUses?: number;

  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  expiresOn?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string | null;
}

/** Unique coupon codes for promotions, and the coupon usage report. */
@Controller()
export class CouponsController {
  constructor(private readonly coupons: CouponsService) {}

  @Get('coupons/report')
  @TenantPermission(Permission.PROMOTION_MANAGE)
  report(@CurrentTenant() ctx: TenantContext) {
    return this.coupons.report(ctx);
  }

  @Get('promotions/:id/coupons')
  @TenantPermission(Permission.PROMOTION_MANAGE)
  list(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.coupons.list(ctx, id);
  }

  @Post('promotions/:id/coupons')
  @TenantPermission(Permission.PROMOTION_MANAGE)
  issue(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: IssueCouponsDto) {
    return this.coupons.issue(ctx, id, dto);
  }

  @Post('coupons/:id/void')
  @TenantPermission(Permission.PROMOTION_MANAGE)
  void(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.coupons.void(ctx, id);
  }
}
