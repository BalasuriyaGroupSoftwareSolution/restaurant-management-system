import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { BRANCH_MANAGER_ROLES } from '@dineflow/shared-types';
import { TenantScoped } from '../tenancy/context/tenant-scoped.decorator.js';
import { CurrentTenant } from '../tenancy/context/current-tenant.decorator.js';
import { assertTenantWideAccess } from '../tenancy/context/roles.js';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { CategoryService } from './categories/category.service.js';
import { ProductService } from './products/product.service.js';
import { ModifierGroupService } from './modifiers/modifier-group.service.js';
import { BranchMenuService } from './pricing/branch-menu.service.js';
import {
  CreateCategoryDto,
  CreateProductDto,
  SaveModifierGroupDto,
  SetBranchProductDto,
  UpdateCategoryDto,
  UpdateProductDto,
} from './catalog.dto.js';


/**
 * The menu is shared by every branch of a tenant. Owners, admins and
 * managers who work across all branches edit it; a branch manager sets
 * their own branch's prices and availability instead.
 */
@Controller('menu/categories')
export class CategoryController {
  constructor(private readonly service: CategoryService) {}

  @Get()
  @TenantScoped()
  list(@CurrentTenant() ctx: TenantContext, @Query('includeArchived') includeArchived?: string) {
    return this.service.list(ctx, includeArchived === 'true');
  }

  @Post()
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  create(@CurrentTenant() ctx: TenantContext, @Body() dto: CreateCategoryDto) {
    assertTenantWideAccess(ctx);
    return this.service.create(ctx, dto);
  }

  @Patch(':id')
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  update(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: UpdateCategoryDto) {
    assertTenantWideAccess(ctx);
    return this.service.update(ctx, id, dto);
  }

  @Delete(':id')
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  archive(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    assertTenantWideAccess(ctx);
    return this.service.archive(ctx, id);
  }
}

@Controller('menu/products')
export class ProductController {
  constructor(private readonly service: ProductService) {}

  @Get()
  @TenantScoped()
  list(@CurrentTenant() ctx: TenantContext, @Query('categoryId') categoryId?: string) {
    return this.service.list(ctx, categoryId);
  }

  @Get(':id')
  @TenantScoped()
  get(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.service.get(ctx, id);
  }

  /** Which price applied when, and who changed it. Past orders keep the price they were sold at. */
  @Get(':id/price-history')
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  priceHistory(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.service.priceHistory(ctx, id);
  }

  @Post()
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  create(@CurrentTenant() ctx: TenantContext, @Body() dto: CreateProductDto) {
    assertTenantWideAccess(ctx);
    return this.service.create(ctx, dto);
  }

  @Patch(':id')
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  update(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: UpdateProductDto) {
    assertTenantWideAccess(ctx);
    return this.service.update(ctx, id, dto);
  }

  @Delete(':id')
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  archive(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    assertTenantWideAccess(ctx);
    return this.service.archive(ctx, id);
  }
}

@Controller('menu/modifier-groups')
export class ModifierGroupController {
  constructor(private readonly service: ModifierGroupService) {}

  @Get()
  @TenantScoped()
  list(@CurrentTenant() ctx: TenantContext) {
    return this.service.list(ctx);
  }

  @Get(':id')
  @TenantScoped()
  get(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.service.get(ctx, id);
  }

  @Post()
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  create(@CurrentTenant() ctx: TenantContext, @Body() dto: SaveModifierGroupDto) {
    assertTenantWideAccess(ctx);
    return this.service.create(ctx, dto);
  }

  @Put(':id')
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  update(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: SaveModifierGroupDto) {
    assertTenantWideAccess(ctx);
    return this.service.update(ctx, id, dto);
  }

  @Delete(':id')
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  archive(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    assertTenantWideAccess(ctx);
    return this.service.archive(ctx, id);
  }
}

@Controller('branches/:branchId')
export class BranchMenuController {
  constructor(private readonly service: BranchMenuService) {}

  /** The resolved menu one branch sells, with its own prices and without unavailable items. */
  @Get('menu')
  @TenantScoped()
  menu(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string) {
    return this.service.menuForStaff(ctx, branchId);
  }

  @Get('products')
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  overrides(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string) {
    return this.service.listBranchProducts(ctx, branchId);
  }

  @Put('products/:productId')
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  setOverride(
    @CurrentTenant() ctx: TenantContext,
    @Param('branchId') branchId: string,
    @Param('productId') productId: string,
    @Body() dto: SetBranchProductDto,
  ) {
    return this.service.setBranchProduct(ctx, branchId, productId, dto);
  }
}
