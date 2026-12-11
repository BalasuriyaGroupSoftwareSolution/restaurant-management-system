import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, IsNull, Repository, type EntityManager } from 'typeorm';
import { ProductEntity } from '../entities/product.entity.js';
import { ProductVariantEntity } from '../entities/product-variant.entity.js';
import { ProductModifierGroupEntity } from '../entities/product-modifier-group.entity.js';
import { MenuCategoryEntity } from '../entities/menu-category.entity.js';
import { ModifierGroupEntity } from '../entities/modifier-group.entity.js';
import { PriceChangeEntity } from '../entities/price-change.entity.js';
import { recordPriceChange } from '../pricing/price-history.js';
import { TaxPackService } from '../tax/tax-pack.service.js';
import { isUniqueViolation } from '../../tenancy/db-errors.js';
import type { TenantContext } from '../../tenancy/context/tenant-context.js';
import type { CreateProductDto, UpdateProductDto, VariantInputDto } from '../catalog.dto.js';
import { menuImagePath } from '../images/menu-image.service.js';

export interface ProductView extends Omit<ProductEntity, 'generateId'> {
  variants: ProductVariantEntity[];
  modifierGroupIds: string[];
  /** Public path of the item's photo (GET /menu-images/...), or null. */
  imagePath: string | null;
}

@Injectable()
export class ProductService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly taxPacks: TaxPackService,
    @InjectRepository(ProductEntity)
    private readonly products: Repository<ProductEntity>,
    @InjectRepository(ProductVariantEntity)
    private readonly variants: Repository<ProductVariantEntity>,
    @InjectRepository(ProductModifierGroupEntity)
    private readonly links: Repository<ProductModifierGroupEntity>,
  ) {}

  async list(ctx: TenantContext, categoryId?: string): Promise<ProductView[]> {
    const products = await this.products.find({
      where: {
        tenantId: ctx.tenantId,
        archivedAt: IsNull(),
        ...(categoryId ? { categoryId } : {}),
      },
      order: { sortOrder: 'ASC', name: 'ASC' },
    });
    return this.decorate(ctx.tenantId, products);
  }

  async get(ctx: TenantContext, id: string): Promise<ProductView> {
    const product = await this.products.findOne({ where: { id, tenantId: ctx.tenantId } });
    if (!product) throw new NotFoundException('Product not found');
    return (await this.decorate(ctx.tenantId, [product]))[0]!;
  }

  async create(ctx: TenantContext, dto: CreateProductDto): Promise<ProductView> {
    await this.taxPacks.assertTaxFields(ctx.tenantId, dto.taxCategory, dto.unitCode);
    const id = await this.write(async (manager) => {
      await this.assertCategory(manager, ctx.tenantId, dto.categoryId);
      const product = await manager.save(
        manager.create(ProductEntity, {
          tenantId: ctx.tenantId,
          categoryId: dto.categoryId,
          name: dto.name.trim(),
          description: dto.description?.trim() || null,
          sku: dto.sku ?? null,
          barcode: dto.barcode ?? null,
          taxCategory: dto.taxCategory,
          priceMode: dto.priceMode,
          unitCode: dto.unitCode,
          priceMinor: dto.priceMinor,
          sortOrder: dto.sortOrder ?? 0,
          kitchenStation: dto.kitchenStation ?? null,
          option1Name: cleanOption(dto.option1Name),
          option2Name: cleanOption(dto.option2Name),
          archivedAt: null,
        }),
      );
      await recordPriceChange(manager, ctx, { productId: product.id, oldPriceMinor: null, newPriceMinor: product.priceMinor });
      await this.syncVariants(manager, ctx, product.id, dto.variants ?? [], product);
      await this.syncModifierGroups(manager, ctx.tenantId, product.id, dto.modifierGroupIds ?? []);
      return product.id;
    });
    return this.get(ctx, id);
  }

  async update(ctx: TenantContext, id: string, dto: UpdateProductDto): Promise<ProductView> {
    await this.taxPacks.assertTaxFields(ctx.tenantId, dto.taxCategory, dto.unitCode);
    const current = await this.get(ctx, id);
    if (current.archivedAt) throw new BadRequestException('This product is archived');
    await this.write(async (manager) => {
      if (dto.categoryId) await this.assertCategory(manager, ctx.tenantId, dto.categoryId);
      const product = await manager.findOneOrFail(ProductEntity, { where: { id, tenantId: ctx.tenantId } });
      const oldPrice = product.priceMinor;
      const fields = [
        'categoryId', 'name', 'description', 'sku', 'barcode', 'taxCategory',
        'priceMode', 'unitCode', 'priceMinor', 'sortOrder', 'kitchenStation',
      ] as const;
      for (const field of fields) {
        if (dto[field] !== undefined) (product as unknown as Record<string, unknown>)[field] = dto[field];
      }
      if (dto.name !== undefined) product.name = dto.name.trim();
      if (dto.option1Name !== undefined) product.option1Name = cleanOption(dto.option1Name);
      if (dto.option2Name !== undefined) product.option2Name = cleanOption(dto.option2Name);
      await manager.save(product);
      await recordPriceChange(manager, ctx, { productId: id, oldPriceMinor: oldPrice, newPriceMinor: product.priceMinor });
      if (dto.variants) await this.syncVariants(manager, ctx, id, dto.variants, product);
      if (dto.modifierGroupIds) {
        await this.syncModifierGroups(manager, ctx.tenantId, id, dto.modifierGroupIds);
        // The links are part of the product as the POS sees it: touch the row so the menu feed sends it again.
        await manager.query('UPDATE "product" SET "updatedAt" = now() WHERE "id" = $1 AND "tenantId" = $2', [id, ctx.tenantId]);
      }
    });
    return this.get(ctx, id);
  }

  async archive(ctx: TenantContext, id: string): Promise<ProductView> {
    await this.get(ctx, id);
    await this.products.update({ id, tenantId: ctx.tenantId }, { archivedAt: new Date() });
    return this.get(ctx, id);
  }

  /** Every price this product (and its variants, in every branch) has had, newest first. */
  async priceHistory(ctx: TenantContext, id: string): Promise<PriceChangeEntity[]> {
    await this.get(ctx, id);
    return this.dataSource.getRepository(PriceChangeEntity).find({
      where: { tenantId: ctx.tenantId, productId: id },
      order: { createdAt: 'DESC' },
      take: 500,
    });
  }

  private async write<T>(work: (manager: EntityManager) => Promise<T>): Promise<T> {
    try {
      return await this.dataSource.transaction(work);
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException('Another product already uses that SKU');
      throw error;
    }
  }

  private async assertCategory(manager: EntityManager, tenantId: string, categoryId: string): Promise<void> {
    const ok = await manager.exists(MenuCategoryEntity, {
      where: { id: categoryId, tenantId, archivedAt: IsNull() },
    });
    if (!ok) throw new BadRequestException('categoryId is not an active category of this tenant');
  }

  /** Upserts the given variants and archives the ones left out. */
  private async syncVariants(
    manager: EntityManager,
    ctx: TenantContext,
    productId: string,
    inputs: VariantInputDto[],
    product: Pick<ProductEntity, 'option1Name' | 'option2Name'>,
  ): Promise<void> {
    const { tenantId } = ctx;
    assertOptions(product, inputs);
    const repo = manager.getRepository(ProductVariantEntity);
    const existing = await repo.find({ where: { tenantId, productId } });
    const byId = new Map(existing.map((v) => [v.id, v]));
    const keep = new Set<string>();
    for (const [index, input] of inputs.entries()) {
      if (input.id && !byId.has(input.id)) throw new BadRequestException(`Variant ${input.id} is not on this product`);
      const row = input.id ? byId.get(input.id)! : repo.create({ tenantId, productId });
      const oldPrice = input.id ? row.priceMinor : null;
      Object.assign(row, {
        name: input.name.trim(),
        priceMinor: input.priceMinor,
        sortOrder: input.sortOrder ?? index,
        option1: product.option1Name ? cleanOption(input.option1) : null,
        option2: product.option2Name ? cleanOption(input.option2) : null,
        archivedAt: null,
      });
      const saved = await repo.save(row);
      await recordPriceChange(manager, ctx, {
        productId,
        variantId: saved.id,
        oldPriceMinor: oldPrice,
        newPriceMinor: saved.priceMinor,
      });
      keep.add(saved.id);
    }
    const toArchive = existing.filter((v) => !keep.has(v.id) && v.archivedAt === null).map((v) => v.id);
    if (toArchive.length) await repo.update({ id: In(toArchive) }, { archivedAt: new Date() });
  }

  /** Replaces the product's modifier groups; every group must belong to the tenant. */
  private async syncModifierGroups(
    manager: EntityManager,
    tenantId: string,
    productId: string,
    groupIds: string[],
  ): Promise<void> {
    if (groupIds.length) {
      const found = await manager.count(ModifierGroupEntity, {
        where: { id: In(groupIds), tenantId, archivedAt: IsNull() },
      });
      if (found !== groupIds.length) {
        throw new BadRequestException('Every modifierGroupId must be an active group of this tenant');
      }
    }
    const repo = manager.getRepository(ProductModifierGroupEntity);
    await repo.delete({ tenantId, productId });
    if (groupIds.length) {
      await repo.save(groupIds.map((groupId, sortOrder) => repo.create({ tenantId, productId, groupId, sortOrder })));
    }
  }

  private async decorate(tenantId: string, products: ProductEntity[]): Promise<ProductView[]> {
    if (products.length === 0) return [];
    const ids = products.map((p) => p.id);
    const [variants, links] = await Promise.all([
      this.variants.find({
        where: { tenantId, productId: In(ids), archivedAt: IsNull() },
        order: { sortOrder: 'ASC' },
      }),
      this.links.find({ where: { tenantId, productId: In(ids) }, order: { sortOrder: 'ASC' } }),
    ]);
    return products.map((p) => ({
      ...p,
      imagePath: menuImagePath(p.imageKey),
      variants: variants.filter((v) => v.productId === p.id),
      modifierGroupIds: links.filter((l) => l.productId === p.id).map((l) => l.groupId),
    }));
  }
}

/** Trims an option name or value; blank becomes null (no option). */
function cleanOption(value: string | null | undefined): string | null {
  const v = value?.trim();
  return v ? v : null;
}

/**
 * When a product has option rows, every variant must name its value in each
 * row, and no two variants may be the same combination (the till could not
 * tell them apart). Products without option rows are not checked.
 */
export function assertOptions(
  product: { option1Name: string | null; option2Name: string | null },
  inputs: { name: string; option1?: string | null; option2?: string | null }[],
): void {
  if (!product.option1Name && product.option2Name) throw new BadRequestException('Fill in the first option name before the second');
  if (!product.option1Name) return;
  const seen = new Set<string>();
  for (const input of inputs) {
    const a = cleanOption(input.option1);
    const b = cleanOption(input.option2);
    if (!a) throw new BadRequestException(`Variant "${input.name}" needs a ${product.option1Name}`);
    if (product.option2Name && !b) throw new BadRequestException(`Variant "${input.name}" needs a ${product.option2Name}`);
    const key = `${a.toLowerCase()}|${(product.option2Name ? b : '')?.toLowerCase()}`;
    if (seen.has(key)) throw new BadRequestException(`Two variants are both ${product.option2Name ? `${a} + ${b}` : a}`);
    seen.add(key);
  }
}
