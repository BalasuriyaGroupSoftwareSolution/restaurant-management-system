import { applyDecorators, Body, Controller, Get, HttpCode, Param, Post, Put, Query, SetMetadata, UseGuards } from '@nestjs/common';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, MaxLength, Min } from 'class-validator';
import { BRANCH_MANAGER_ROLES, FeatureKey, StaffRole } from '@dineflow/shared-types';
import { CurrentTenant } from '../tenancy/context/current-tenant.decorator.js';
import { TENANT_ROLES_KEY, type TenantContext } from '../tenancy/context/tenant-context.js';
import { TenantContextGuard } from '../tenancy/context/tenant-context.guard.js';
import { FeatureGuard, REQUIRED_FEATURES_KEY } from '../entitlements/feature.guard.js';
import { FinanceService } from './finance.service.js';

/** Managers and the accountant, with the finance module. */
const Money = () =>
  applyDecorators(SetMetadata(TENANT_ROLES_KEY, [...BRANCH_MANAGER_ROLES, StaffRole.ACCOUNTANT]), SetMetadata(REQUIRED_FEATURES_KEY, [FeatureKey.FINANCE_ADVANCED]), UseGuards(TenantContextGuard, FeatureGuard));

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[A-Za-z0-9_-]{1,40}$/;

export class CategoryDto {
  @IsString() @MaxLength(60) name!: string;
  @IsOptional() @IsBoolean() archived?: boolean;
}
export class ExpenseDto {
  @IsOptional() @IsIn(['EXPENSE', 'TOP_UP']) kind?: 'EXPENSE' | 'TOP_UP';
  @IsOptional() @Matches(ID) categoryId?: string | null;
  @Matches(DATE) date!: string;
  @IsInt() @Min(1) amountMinor!: number;
  @IsIn(['PETTY_CASH', 'BANK', 'CARD']) method!: 'PETTY_CASH' | 'BANK' | 'CARD';
  @IsOptional() @IsString() @MaxLength(100) payee?: string | null;
  @IsOptional() @IsString() @MaxLength(300) note?: string | null;
}
export class VoidDto {
  @IsString() @MaxLength(300) reason!: string;
}
export class SettlementDto {
  @Matches(DATE) salesDate!: string;
  @Matches(DATE) receivedOn!: string;
  @IsString() @MaxLength(60) provider!: string;
  @IsInt() @Min(0) amountMinor!: number;
  @IsOptional() @IsInt() @Min(0) feeMinor?: number;
  @IsOptional() @IsString() @MaxLength(100) reference?: string | null;
}

/** Phase 5: expenses and petty cash, card settlements, daily finance and profit and loss. */
@Controller()
@Money()
export class FinanceController {
  constructor(private readonly finance: FinanceService) {}

  @Get('expense-categories')
  categories(@CurrentTenant() ctx: TenantContext) {
    return this.finance.categories(ctx);
  }

  @Post('expense-categories')
  createCategory(@CurrentTenant() ctx: TenantContext, @Body() dto: CategoryDto) {
    return this.finance.saveCategory(ctx, null, dto);
  }

  @Put('expense-categories/:id')
  updateCategory(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: CategoryDto) {
    return this.finance.saveCategory(ctx, id, dto);
  }

  @Get('branches/:branchId/expenses')
  expenses(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Query('from') from: string, @Query('to') to: string) {
    return this.finance.expenses(ctx, branchId, from, to);
  }

  @Post('branches/:branchId/expenses')
  addExpense(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Body() dto: ExpenseDto) {
    return this.finance.addExpense(ctx, branchId, dto);
  }

  @Post('expenses/:id/void')
  @HttpCode(204)
  async voidExpense(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: VoidDto) {
    await this.finance.voidExpense(ctx, id, dto.reason);
  }

  @Get('branches/:branchId/settlements')
  settlements(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Query('from') from: string, @Query('to') to: string) {
    return this.finance.settlements(ctx, branchId, from, to);
  }

  @Post('branches/:branchId/settlements')
  addSettlement(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Body() dto: SettlementDto) {
    return this.finance.addSettlement(ctx, branchId, dto);
  }

  @Post('settlements/:id/void')
  @HttpCode(204)
  async voidSettlement(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    await this.finance.voidSettlement(ctx, id);
  }

  @Get('reports/daily-finance')
  daily(@CurrentTenant() ctx: TenantContext, @Query('from') from: string, @Query('to') to: string, @Query('branchId') branchId?: string) {
    return this.finance.dailyFinance(ctx, from, to, branchId || undefined);
  }

  @Get('reports/profit-and-loss')
  pnl(@CurrentTenant() ctx: TenantContext, @Query('from') from: string, @Query('to') to: string, @Query('branchId') branchId?: string) {
    return this.finance.profitAndLoss(ctx, from, to, branchId || undefined);
  }
}
