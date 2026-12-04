import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, IsNull, Repository } from 'typeorm';
import { recordPriceChange } from './price-history.js';
import type { PriceMode, TaxCategory } from '@dineflow/tax-core';
import { BranchProductEntity, PRODUCT_ITSELF } from '../entities/branch-product.entity.js';
import { MenuCategoryEntity } from '../entities/menu-category.entity.js';
import { ProductEntity } from '../entities/product.entity.js';
import { ProductVariantEntity } from '../entities/product-variant.entity.js';
import { ProductModifierGroupEntity } from '../entities/product-modifier-group.entity.js';
import { ModifierGroupEntity } from '../entities/modifier-group.entity.js';
import { ModifierEntity } from '../entities/modifier.entity.js';
import { BranchEntity } from '../../tenancy/entities/branch.entity.js';
import { TenantEntity } from '../../tenancy/entities/tenant.entity.js';
import { assertBranchAccess } from '../../tenancy/context/roles.js';
import type { TenantContext } from '../../tenancy/context/tenant-context.js';
import type { SetBranchProductDto } from '../catalog.dto.js';

/** The menu as one branch sells it: branch prices applied, unavailable items removed. */
export interface BranchMenu {
  branchId: string;
  currencyCode: string;
  categories: { id: string; name: string; sortOrder: number; color: string | null }[];
  products: BranchMenuProduct[];
  modifierGroups: {
    id: string;
    name: string;
    minSelect: number;
    maxSelect: number;
    modifiers: { id: string; name: string; priceMinor: number }[];
  }[];
}

export interface BranchMenuProduct {
  id: string;
  categoryId: string;
  name: string;
  description: string | null;
  sku: string | null;
  barcode: string | null;
  taxCategory: TaxCategory;
  priceMode: PriceMode;
  unitCode: string;
  priceMinor: number;
  kitchenStation: string | null;
  variants: { id: string; name: string; priceMinor: number }[];
  modifierGroupIds: string[];
}

@Injectable()
export class BranchMenuService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(TenantEntity) private readonly tenants: Repository<TenantEntity>,
    @InjectRepository(BranchEntity) private readonly branches: Repository<BranchEntity>,
    @InjectRepository(BranchProductEntity) private readonly overrides: Repository<BranchProductEntity>,
    @InjectRepository(MenuCategoryEntity) private readonly categories: Repository<MenuCategoryEntity>,
    @InjectRepository(ProductEntity) private readonly products: Repository<ProductEntity>,
    @InjectRepository(ProductVariantEntity) private readonly variants: Repository<ProductVariantEntity>,
    @InjectRepository(ProductModifierGroupEntity) private readonly links: Repository<ProductModifierGroupEntity>,
    @InjectRepository(ModifierGroupEntity) private readonly groups: Repository<ModifierGroupEntity>,
    @InjectRepository(ModifierEntity) private readonly modifiers: Repository<ModifierEntity>,
  ) {}

  /** Sets a branch's own price or availability for a product or variant. */
  async setBranchProduct(
    ctx: TenantContext,
    branchId: string,
    productId: string,
    dto: SetBranchProductDto,
  ): Promise<BranchProductEntity> {
    await this.assertBranch(ctx, branchId);
    const product = await this.products.findOne({ where: { id: productId, tenantId: ctx.tenantId } });
    if (!product) throw new BadRequestException('productId does not belong to this tenant');
    if (dto.variantId) {
      const ok = await this.variants.exists({ where: { id: dto.variantId, productId, tenantId: ctx.tenantId } });
      if (!ok) throw new BadRequestException('variantId is not a variant of this product');
    }
    const variantKey = dto.variantId ?? PRODUCT_ITSELF;
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(BranchProductEntity);
      const existing = await repo.findOne({ where: { tenantId: ctx.tenantId, branchId, productId, variantKey } });
      const row = existing ?? repo.create({ tenantId: ctx.tenantId, branchId, productId, variantKey });
      const oldPrice = existing?.priceMinor ?? null;
      row.priceMinor = dto.priceMinor ?? null;
      row.available = dto.available;
      const saved = await repo.save(row);
      await recordPriceChange(manager, ctx, {
        productId,
        variantId: dto.variantId ?? null,
        branchId,
        oldPriceMinor: oldPrice,
        newPriceMinor: saved.priceMinor,
      });
      return saved;
    });
  }

  async listBranchProducts(ctx: TenantContext, branchId: string): Promise<BranchProductEntity[]> {
    await this.assertBranch(ctx, branchId);
    return this.overrides.find({ where: { tenantId: ctx.tenantId, branchId } });
  }

  async menuForStaff(ctx: TenantContext, branchId: string): Promise<BranchMenu> {
    await this.assertBranch(ctx, branchId);
    const tenant = await this.tenants.findOneByOrFail({ id: ctx.tenantId });
    return this.menuForBranch(ctx.tenantId, branchId, tenant.currencyCode);
  }

  /** Builds the menu one branch sells. Also used by the POS sync in Stage 5. */
  async menuForBranch(tenantId: string, branchId: string, currencyCode: string): Promise<BranchMenu> {
    const active = { tenantId, archivedAt: IsNull() };
    const [categories, products, overrides] = await Promise.all([
      this.categories.find({ where: active, order: { sortOrder: 'ASC', name: 'ASC' } }),
      this.products.find({ where: active, order: { sortOrder: 'ASC', name: 'ASC' } }),
      this.overrides.find({ where: { tenantId, branchId } }),
    ]);
    const productIds = products.map((p) => p.id);
    const [variants, links] = productIds.length
      ? await Promise.all([
          this.variants.find({ where: { ...active, productId: In(productIds) }, order: { sortOrder: 'ASC' } }),
          this.links.find({ where: { tenantId, productId: In(productIds) }, order: { sortOrder: 'ASC' } }),
        ])
      : [[], []];
    const groupIds = [...new Set(links.map((l) => l.groupId))];
    const [groups, modifiers] = groupIds.length
      ? await Promise.all([
          this.groups.find({ where: { ...active, id: In(groupIds) } }),
          this.modifiers.find({ where: { ...active, groupId: In(groupIds) }, order: { sortOrder: 'ASC' } }),
        ])
      : [[], []];

    const override = new Map(overrides.map((o) => [`${o.productId}/${o.variantKey}`, o]));
    const activeGroupIds = new Set(groups.map((g) => g.id));
    const categoryIds = new Set(categories.map((c) => c.id));

    const menuProducts: BranchMenuProduct[] = [];
    for (const p of products) {
      const own = override.get(`${p.id}/${PRODUCT_ITSELF}`);
      if (own && !own.available) continue;
      if (!categoryIds.has(p.categoryId)) continue;
      const productVariants = variants
        .filter((v) => v.productId === p.id)
        .map((v) => ({ v, o: override.get(`${p.id}/${v.id}`) }))
        .filter(({ o }) => !o || o.available)
        .map(({ v, o }) => ({ id: v.id, name: v.name, priceMinor: o?.priceMinor ?? v.priceMinor }));
      const hadVariants = variants.some((v) => v.productId === p.id);
      if (hadVariants && productVariants.length === 0) continue;
      menuProducts.push({
        id: p.id,
        categoryId: p.categoryId,
        name: p.name,
        description: p.description,
        sku: p.sku,
        barcode: p.barcode,
        taxCategory: p.taxCategory,
        priceMode: p.priceMode,
        unitCode: p.unitCode,
        priceMinor: own?.priceMinor ?? p.priceMinor,
        kitchenStation: p.kitchenStation,
        variants: productVariants,
        modifierGroupIds: links.filter((l) => l.productId === p.id && activeGroupIds.has(l.groupId)).map((l) => l.groupId),
      });
    }

    return {
      branchId,
      currencyCode,
      categories: categories.map((c) => ({ id: c.id, name: c.name, sortOrder: c.sortOrder, color: c.color })),
      products: menuProducts,
      modifierGroups: groups.map((g) => ({
        id: g.id,
        name: g.name,
        minSelect: g.minSelect,
        maxSelect: g.maxSelect,
        modifiers: modifiers
          .filter((m) => m.groupId === g.id)
          .map((m) => ({ id: m.id, name: m.name, priceMinor: m.priceMinor })),
      })),
    };
  }

  private async assertBranch(ctx: TenantContext, branchId: string): Promise<BranchEntity> {
    assertBranchAccess(ctx, branchId);
    const branch = await this.branches.findOne({ where: { id: branchId, tenantId: ctx.tenantId } });
    if (!branch) throw new BadRequestException('branchId does not belong to this tenant');
    return branch;
  }
}
