import { Body, Controller, Get, Param, Post, Put } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsInt, IsString, Length, Max, Min, ValidateNested, ArrayMaxSize } from 'class-validator';
import { Permission } from '@dineflow/shared-types';
import { TenantPermission } from '../tenancy/context/tenant-scoped.decorator.js';
import { CurrentTenant } from '../tenancy/context/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { LoyaltyService } from './loyalty.service.js';

export class LoyaltyTierDto {
  @IsString()
  @Length(2, 24)
  key!: string;

  @IsString()
  @Length(1, 40)
  name!: string;

  @IsInt()
  @Min(0)
  minSpendMinor!: number;

  @IsInt()
  @Min(10000)
  @Max(50000)
  earnBp!: number;
}

export class LoyaltyProgramDto {
  @IsBoolean()
  enabled!: boolean;

  @IsInt()
  @Min(1)
  spendPerPointMinor!: number;

  @IsInt()
  @Min(1)
  pointValueMinor!: number;

  @IsInt()
  @Min(1)
  minRedeemPoints!: number;

  @IsInt()
  @Min(100)
  @Max(10000)
  maxRedeemBp!: number;

  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => LoyaltyTierDto)
  tiers!: LoyaltyTierDto[];
}

export class AdjustPointsDto {
  @IsInt()
  @Min(-1_000_000)
  @Max(1_000_000)
  points!: number;

  @IsString()
  @Length(1, 300)
  reason!: string;
}

/** Loyalty programme settings, reports, and each customer's points. */
@Controller()
export class LoyaltyController {
  constructor(private readonly loyalty: LoyaltyService) {}

  @Get('loyalty')
  @TenantPermission(Permission.CUSTOMER_VIEW)
  report(@CurrentTenant() ctx: TenantContext) {
    return this.loyalty.report(ctx);
  }

  @Put('loyalty')
  @TenantPermission(Permission.LOYALTY_MANAGE)
  save(@CurrentTenant() ctx: TenantContext, @Body() dto: LoyaltyProgramDto) {
    return this.loyalty.saveProgram(ctx, dto);
  }

  @Get('customers/:id/loyalty')
  @TenantPermission(Permission.CUSTOMER_VIEW)
  account(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.loyalty.account(ctx, id);
  }

  /** Add or take away points by hand, with a reason. Audited. */
  @Post('customers/:id/loyalty/adjust')
  @TenantPermission(Permission.LOYALTY_MANAGE)
  adjust(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: AdjustPointsDto) {
    return this.loyalty.adjust(ctx, id, dto.points, dto.reason);
  }
}
