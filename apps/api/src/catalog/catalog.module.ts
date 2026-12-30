import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { CATALOG_ENTITIES } from './entities/index.js';
import { TaxPackService } from './tax/tax-pack.service.js';
import { TaxController } from './tax/tax.controller.js';
import { CategoryService } from './categories/category.service.js';
import { ProductService } from './products/product.service.js';
import { ModifierGroupService } from './modifiers/modifier-group.service.js';
import { BranchMenuService } from './pricing/branch-menu.service.js';
import { OptionPresetService } from './option-presets/option-preset.service.js';
import { TillSoldOutController } from './till-sold-out.controller.js';
import { OptionPresetController } from './option-presets/option-preset.controller.js';
import {
  BranchMenuController,
  CategoryController,
  ModifierGroupController,
  ProductController,
} from './catalog.controllers.js';

/**
 * Stage 3: menu and catalog. Categories, products with variants and
 * modifiers, the tax category and unit of every item (checked against the
 * tenant's country tax pack), and per-branch prices and availability.
 */
@Module({
  imports: [TenancyModule, TypeOrmModule.forFeature([...CATALOG_ENTITIES])],
  controllers: [TaxController, CategoryController, ProductController, ModifierGroupController, BranchMenuController, OptionPresetController, TillSoldOutController],
  providers: [TaxPackService, CategoryService, ProductService, ModifierGroupService, BranchMenuService, OptionPresetService],
  exports: [TaxPackService, BranchMenuService, CategoryService, ProductService, ModifierGroupService],
})
export class CatalogModule {}
