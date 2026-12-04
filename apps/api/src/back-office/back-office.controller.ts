import { BadRequestException, Body, Controller, Get, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { BRANCH_MANAGER_ROLES } from '@dineflow/shared-types';
import { TenantScoped } from '../tenancy/context/tenant-scoped.decorator.js';
import { CurrentTenant } from '../tenancy/context/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { StockService } from './stock.service.js';
import { ReportsService } from './reports.service.js';
import { CreateStockItemDto, SetRecipeDto, StockCountDto, StockMovementDto, UpdateStockItemDto } from './back-office.dto.js';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const days = (from?: string, to?: string) => {
  if (!from || !to || !DAY.test(from) || !DAY.test(to)) throw new BadRequestException('from and to must be YYYY-MM-DD');
  return { from, to };
};

@Controller('reports')
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  /** Sales for one branch, or every branch the person may see when branchId is left out. */
  @Get('sales')
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  sales(@CurrentTenant() ctx: TenantContext, @Query('from') from?: string, @Query('to') to?: string, @Query('branchId') branchId?: string) {
    const d = days(from, to);
    return this.reports.sales(ctx, d.from, d.to, branchId || undefined);
  }
}

@Controller()
export class StockController {
  constructor(private readonly stock: StockService) {}

  @Get('stock-items')
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  items(@CurrentTenant() ctx: TenantContext) {
    return this.stock.listItems(ctx);
  }

  @Post('stock-items')
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  create(@CurrentTenant() ctx: TenantContext, @Body() dto: CreateStockItemDto) {
    return this.stock.createItem(ctx, dto);
  }

  @Patch('stock-items/:id')
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  update(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: UpdateStockItemDto) {
    return this.stock.updateItem(ctx, id, dto);
  }

  @Get('menu/products/:productId/recipe')
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  recipe(@CurrentTenant() ctx: TenantContext, @Param('productId') productId: string) {
    return this.stock.recipe(ctx, productId);
  }

  @Put('menu/products/:productId/recipe')
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  setRecipe(@CurrentTenant() ctx: TenantContext, @Param('productId') productId: string, @Body() dto: SetRecipeDto) {
    return this.stock.setRecipe(ctx, productId, dto.lines);
  }

  @Get('branches/:branchId/stock')
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  levels(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string) {
    return this.stock.levels(ctx, branchId);
  }

  @Post('branches/:branchId/stock-movements')
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  move(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Body() dto: StockMovementDto) {
    return this.stock.move(ctx, branchId, dto);
  }

  @Get('branches/:branchId/stock-movements')
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  movements(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Query('from') from?: string, @Query('to') to?: string) {
    const d = days(from, to);
    return this.stock.movements(ctx, branchId, d.from, d.to);
  }

  @Post('branches/:branchId/stock-counts')
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  count(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Body() dto: StockCountDto) {
    return this.stock.count(ctx, branchId, dto);
  }

  @Get('branches/:branchId/stock-counts')
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  counts(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string) {
    return this.stock.counts(ctx, branchId);
  }
}
