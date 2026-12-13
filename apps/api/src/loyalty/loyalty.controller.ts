import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsString, Length, Matches, Max, Min, ValidateIf, ValidateNested, ArrayMaxSize } from 'class-validator';
import { LoyaltyRuleKind } from '@dineflow/loyalty-core';
import { FeatureKey, Permission } from '@dineflow/shared-types';
import { TenantFeature } from '../entitlements/feature.guard.js';
import { TenantPermission } from '../tenancy/context/tenant-scoped.decorator.js';
import { CurrentTenant } from '../tenancy/context/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { ADJUST_REASONS, LoyaltyService } from './loyalty.service.js';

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

  /** Loyalty v2 settings. Left out = keep what is saved. */
  @IsOptional()
  @IsBoolean()
  includeTax?: boolean;

  @IsOptional()
  @IsBoolean()
  excludeVoucherPaid?: boolean;

  @IsOptional()
  @IsIn(['HIGHEST', 'ADD'])
  combine?: 'HIGHEST' | 'ADD';

  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  maxBonusPerOrder?: number | null;

  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsInt()
  @Min(1)
  @Max(120)
  expiryMonths?: number | null;

  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  adjustApprovalPoints?: number | null;

  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsInt()
  @Min(100)
  @Max(30000)
  voucherConvertBp?: number | null;
}

export class ConvertVoucherDto {
  @IsString()
  @Length(1, 40)
  code!: string;

  @IsOptional()
  @IsBoolean()
  dryRun?: boolean;
}

const ID = /^[A-Za-z0-9_-]{1,12}$/;

export class LoyaltyRuleDto {
  @IsString()
  @Length(1, 60)
  name!: string;

  @IsIn(Object.values(LoyaltyRuleKind))
  kind!: LoyaltyRuleKind;

  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsInt()
  @Min(10001)
  @Max(100000)
  multiplierBp!: number | null;

  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsInt()
  @Min(1)
  @Max(100000)
  bonusPoints!: number | null;

  @IsArray()
  @ArrayMaxSize(200)
  @Matches(ID, { each: true })
  productIds!: string[];

  @IsArray()
  @ArrayMaxSize(200)
  @Matches(ID, { each: true })
  categoryIds!: string[];

  @IsArray()
  @ArrayMaxSize(200)
  @Matches(ID, { each: true })
  branchIds!: string[];

  @IsArray()
  @ArrayMaxSize(10)
  @Matches(/^[A-Z][A-Z0-9_]{1,23}$/, { each: true })
  tierKeys!: string[];

  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  startsOn!: string | null;

  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  endsOn!: string | null;

  @IsArray()
  @ArrayMaxSize(7)
  @IsInt({ each: true })
  @Min(0, { each: true })
  @Max(6, { each: true })
  days!: number[];

  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsInt()
  @Min(0)
  @Max(31)
  windowDays!: number | null;

  @IsInt()
  @Min(0)
  minSpendMinor!: number;
}

export class AdjustPointsDto {
  @IsInt()
  @Min(-1_000_000)
  @Max(1_000_000)
  points!: number;

  @IsString()
  @Length(1, 300)
  reason!: string;

  @IsOptional()
  @IsIn(ADJUST_REASONS)
  reasonCode?: string | null;
}

export class DecideAdjustmentDto {
  @IsBoolean()
  approve!: boolean;

  @IsOptional()
  @IsString()
  @Length(0, 300)
  note?: string | null;
}

export class AdjustmentsQuery {
  @IsOptional()
  @IsIn(['PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'])
  status?: string;
}

export class LoyaltyRewardDto {
  @IsString()
  @Length(1, 60)
  name!: string;

  @IsOptional()
  @IsString()
  @Length(0, 200)
  description?: string;

  @IsIn(['FREE_ITEM', 'AMOUNT_OFF'])
  kind!: 'FREE_ITEM' | 'AMOUNT_OFF';

  @IsInt()
  @Min(1)
  @Max(10_000_000)
  pointsCost!: number;

  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @Matches(ID)
  productId?: string | null;

  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsInt()
  @Min(1)
  amountMinor?: number | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @Matches(ID, { each: true })
  branchIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @Length(1, 24, { each: true })
  tierKeys?: string[];

  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @IsOptional()
  @IsInt()
  sortOrder?: number;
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

  /** Bonus rules: double points, item bonuses, birthday, first purchase, events. */
  @Get('loyalty/rules')
  @TenantPermission(Permission.CUSTOMER_VIEW)
  rules(@CurrentTenant() ctx: TenantContext) {
    return this.loyalty.listRules(ctx);
  }

  @Post('loyalty/rules')
  @TenantFeature([FeatureKey.LOYALTY_ADVANCED_REWARDS], Permission.LOYALTY_MANAGE)
  createRule(@CurrentTenant() ctx: TenantContext, @Body() dto: LoyaltyRuleDto) {
    return this.loyalty.saveRule(ctx, null, dto);
  }

  @Patch('loyalty/rules/:id')
  @TenantFeature([FeatureKey.LOYALTY_ADVANCED_REWARDS], Permission.LOYALTY_MANAGE)
  updateRule(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: LoyaltyRuleDto) {
    return this.loyalty.saveRule(ctx, id, dto);
  }

  /** Archives the rule (points it already gave keep their reason). */
  @Delete('loyalty/rules/:id')
  @HttpCode(204)
  @TenantPermission(Permission.LOYALTY_MANAGE)
  async archiveRule(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    await this.loyalty.archiveRule(ctx, id);
  }

  /** Add or take away points by hand, with a reason. Audited. */
  @Post('customers/:id/loyalty/adjust')
  @TenantPermission(Permission.LOYALTY_MANAGE)
  adjust(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: AdjustPointsDto) {
    return this.loyalty.adjust(ctx, id, dto.points, dto.reason, dto.reasonCode ?? null);
  }

  /** Large manual changes waiting for a second person. */
  @Get('loyalty/adjustments')
  @TenantPermission(Permission.CUSTOMER_VIEW)
  adjustments(@CurrentTenant() ctx: TenantContext, @Query() q: AdjustmentsQuery) {
    return this.loyalty.adjustments(ctx, q.status ?? 'PENDING');
  }

  @Post('loyalty/adjustments/:id/decide')
  @TenantPermission(Permission.LOYALTY_APPROVE)
  decideAdjustment(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: DecideAdjustmentDto) {
    return this.loyalty.decideAdjustment(ctx, id, dto.approve, dto.note ?? null);
  }

  @Post('loyalty/adjustments/:id/cancel')
  @TenantPermission(Permission.LOYALTY_MANAGE)
  cancelAdjustment(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.loyalty.cancelAdjustment(ctx, id);
  }

  /** Rewards catalogue: free items or amounts off, bought with points on the till. */
  @Get('loyalty/rewards')
  @TenantPermission(Permission.CUSTOMER_VIEW)
  rewards(@CurrentTenant() ctx: TenantContext) {
    return this.loyalty.listRewards(ctx);
  }

  @Post('loyalty/rewards')
  @TenantFeature([FeatureKey.LOYALTY_ADVANCED_REWARDS], Permission.LOYALTY_MANAGE)
  createReward(@CurrentTenant() ctx: TenantContext, @Body() dto: LoyaltyRewardDto) {
    return this.loyalty.saveReward(ctx, null, dto);
  }

  @Patch('loyalty/rewards/:id')
  @TenantFeature([FeatureKey.LOYALTY_ADVANCED_REWARDS], Permission.LOYALTY_MANAGE)
  updateReward(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: LoyaltyRewardDto) {
    return this.loyalty.saveReward(ctx, id, dto);
  }

  @Delete('loyalty/rewards/:id')
  @HttpCode(204)
  @TenantPermission(Permission.LOYALTY_MANAGE)
  async archiveReward(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    await this.loyalty.archiveReward(ctx, id);
  }

  /** Voucher balance to points (Advanced loyalty: voucher conversion). dryRun shows the points first. */
  @Post('customers/:id/loyalty/convert-voucher')
  @TenantFeature([FeatureKey.LOYALTY_VOUCHER_CONVERSION], Permission.LOYALTY_MANAGE)
  convertVoucher(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: ConvertVoucherDto) {
    return this.loyalty.convertVoucher(ctx, id, dto.code, dto.dryRun === true);
  }
}
