import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import { recordPriceChange } from './price-history.js';
import { resolveBranchMenu, type BranchMenu } from '@dineflow/shared-types';
import { BranchProductEntity, PRODUCT_ITSELF } from '../entities/branch-product.entity.js';
import {
  toBranchProductRow,
  toCategoryRow,
  toModifierGroupRow,
  toModifierRow,
  toProductRow,
  toVariantRow,
} from '../menu-rows.js';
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

  /** From a till: only whether the branch sells the item now. Its own price stays as it is. */
  async setSoldOut(tenantId: string, branchId: string, productId: string, soldOut: boolean): Promise<void> {
    if (!(await this.products.exists({ where: { id: productId, tenantId } }))) throw new BadRequestException('productId does not belong to this tenant');
    const key = { tenantId, branchId, productId, variantKey: PRODUCT_ITSELF };
    const existing = await this.overrides.findOne({ where: key });
    if (!existing && !soldOut) return;
    const row = existing ?? this.overrides.create({ ...key, priceMinor: null });
    row.available = !soldOut;
    await this.overrides.save(row);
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

  /** Builds the menu one branch sells, with the same rules the POS uses offline (resolveBranchMenu). */
  async menuForBranch(tenantId: string, branchId: string, currencyCode: string): Promise<BranchMenu> {
    const t = { tenantId };
    const [categories, products, variants, links, groups, modifiers, overrides] = await Promise.all([
      this.categories.find({ where: t }),
      this.products.find({ where: t }),
      this.variants.find({ where: t }),
      this.links.find({ where: t, order: { sortOrder: 'ASC' } }),
      this.groups.find({ where: t }),
      this.modifiers.find({ where: t }),
      this.overrides.find({ where: { tenantId, branchId } }),
    ]);
    return resolveBranchMenu(
      {
        categories: categories.map(toCategoryRow),
        products: products.map((p) => toProductRow(p, links)),
        variants: variants.map(toVariantRow),
        modifierGroups: groups.map(toModifierGroupRow),
        modifiers: modifiers.map(toModifierRow),
        branchProducts: overrides.map(toBranchProductRow),
      },
      branchId,
      currencyCode,
    );
  }

  private async assertBranch(ctx: TenantContext, branchId: string): Promise<BranchEntity> {
    assertBranchAccess(ctx, branchId);
    const branch = await this.branches.findOne({ where: { id: branchId, tenantId: ctx.tenantId } });
    if (!branch) throw new BadRequestException('branchId does not belong to this tenant');
    return branch;
  }
}
