import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { FeatureKey, Permission } from '@dineflow/shared-types';
import { CurrentTenant } from '../tenancy/context/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { TenantFeature } from '../entitlements/feature.guard.js';
import { MealPlansService } from './meal-plans.service.js';

const F = [FeatureKey.MEAL_PLANS];

export class PlanDto {
  @IsString() @MaxLength(80) name!: string;
  @IsOptional() @IsString() @MaxLength(300) description?: string | null;
  @IsInt() @Min(1) @Max(1000) meals!: number;
  @IsInt() @Min(1) @Max(366) validDays!: number;
  @IsInt() @Min(0) priceMinor!: number;
  @IsOptional() @IsBoolean() active?: boolean;
}
export class SellDto {
  @IsString() @MaxLength(40) planId!: string;
  @IsString() @MaxLength(120) customerName!: string;
  @IsString() @MaxLength(30) customerPhone!: string;
  @IsInt() @Min(0) paidMinor!: number;
  @IsIn(['CASH', 'CARD', 'BANK']) paymentMethod!: 'CASH' | 'CARD' | 'BANK';
  @IsOptional() @IsString() @MaxLength(60) paymentReference?: string | null;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) startsOn?: string | null;
  @IsOptional() @IsBoolean() autoRenew?: boolean;
}
export class AutoRenewDto {
  @IsBoolean() autoRenew!: boolean;
}
export class PayRenewalDto {
  @IsInt() @Min(0) paidMinor!: number;
  @IsIn(['CASH', 'CARD', 'BANK']) paymentMethod!: 'CASH' | 'CARD' | 'BANK';
  @IsOptional() @IsString() @MaxLength(60) paymentReference?: string | null;
}
export class UseDto {
  @IsString() @MaxLength(40) branchId!: string;
  @IsInt() @Min(1) @Max(20) meals!: number;
  @IsOptional() @IsString() @MaxLength(200) note?: string | null;
}
export class ReasonDto {
  @IsString() @MaxLength(300) reason!: string;
}

/** Front-of-house staff sell plans and record meals; managers set up plans and put mistakes right. */
@Controller()
export class MealPlansController {
  constructor(private readonly mealPlans: MealPlansService) {}

  @Get('meal-plans')
  @TenantFeature(F, Permission.ORDER_TAKE)
  plans(@CurrentTenant() ctx: TenantContext) {
    return this.mealPlans.plans(ctx);
  }

  @Post('meal-plans')
  @TenantFeature(F, Permission.PROMOTION_MANAGE)
  create(@CurrentTenant() ctx: TenantContext, @Body() dto: PlanDto) {
    return this.mealPlans.savePlan(ctx, null, dto);
  }

  @Put('meal-plans/:id')
  @TenantFeature(F, Permission.PROMOTION_MANAGE)
  update(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: PlanDto) {
    return this.mealPlans.savePlan(ctx, id, dto);
  }

  @Get('branches/:branchId/meal-plan-subscriptions')
  @TenantFeature(F, Permission.ORDER_TAKE)
  subscriptions(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Query('q') q?: string) {
    return this.mealPlans.subscriptions(ctx, branchId, q);
  }

  @Post('branches/:branchId/meal-plan-subscriptions')
  @TenantFeature(F, Permission.ORDER_TAKE, Permission.PAYMENT_TAKE)
  sell(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Body() dto: SellDto) {
    return this.mealPlans.sell(ctx, branchId, dto);
  }

  @Get('meal-plan-subscriptions/:id/uses')
  @TenantFeature(F, Permission.ORDER_TAKE)
  history(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.mealPlans.history(ctx, id);
  }

  @Post('meal-plan-subscriptions/:id/use')
  @TenantFeature(F, Permission.ORDER_TAKE)
  use(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: UseDto) {
    return this.mealPlans.use(ctx, id, dto.branchId, dto.meals, dto.note);
  }

  @Post('meal-plan-uses/:id/reverse')
  @TenantFeature(F, Permission.REFUND_ISSUE)
  reverse(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: ReasonDto) {
    return this.mealPlans.reverseUse(ctx, id, dto.reason);
  }

  @Post('meal-plan-subscriptions/:id/auto-renew')
  @HttpCode(200)
  @TenantFeature(F, Permission.ORDER_TAKE)
  autoRenew(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: AutoRenewDto) {
    return this.mealPlans.setAutoRenew(ctx, id, dto.autoRenew);
  }

  @Post('meal-plan-subscriptions/:id/pay')
  @HttpCode(200)
  @TenantFeature(F, Permission.ORDER_TAKE, Permission.PAYMENT_TAKE)
  payRenewal(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: PayRenewalDto) {
    return this.mealPlans.payRenewal(ctx, id, dto);
  }

  @Post('meal-plan-subscriptions/:id/cancel')
  @TenantFeature(F, Permission.REFUND_ISSUE)
  cancel(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: ReasonDto) {
    return this.mealPlans.cancel(ctx, id, dto.reason);
  }
}
