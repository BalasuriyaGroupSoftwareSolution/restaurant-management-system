import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { MenuCategoryEntity } from '../entities/menu-category.entity.js';
import { ProductEntity } from '../entities/product.entity.js';
import type { TenantContext } from '../../tenancy/context/tenant-context.js';
import type { CreateCategoryDto, UpdateCategoryDto } from '../catalog.dto.js';

@Injectable()
export class CategoryService {
  constructor(
    @InjectRepository(MenuCategoryEntity)
    private readonly repo: Repository<MenuCategoryEntity>,
    @InjectRepository(ProductEntity)
    private readonly products: Repository<ProductEntity>,
  ) {}

  list(ctx: TenantContext, includeArchived = false): Promise<MenuCategoryEntity[]> {
    return this.repo.find({
      where: includeArchived ? { tenantId: ctx.tenantId } : { tenantId: ctx.tenantId, archivedAt: IsNull() },
      order: { sortOrder: 'ASC', name: 'ASC' },
    });
  }

  async get(ctx: TenantContext, id: string): Promise<MenuCategoryEntity> {
    const category = await this.repo.findOne({ where: { id, tenantId: ctx.tenantId } });
    if (!category) throw new NotFoundException('Category not found');
    return category;
  }

  create(ctx: TenantContext, dto: CreateCategoryDto): Promise<MenuCategoryEntity> {
    return this.repo.save(
      this.repo.create({
        tenantId: ctx.tenantId,
        name: dto.name.trim(),
        sortOrder: dto.sortOrder ?? 0,
        color: dto.color ?? null,
        archivedAt: null,
      }),
    );
  }

  async update(ctx: TenantContext, id: string, dto: UpdateCategoryDto): Promise<MenuCategoryEntity> {
    const category = await this.get(ctx, id);
    if (dto.name !== undefined) category.name = dto.name.trim();
    if (dto.sortOrder !== undefined) category.sortOrder = dto.sortOrder;
    if (dto.color !== undefined) category.color = dto.color;
    return this.repo.save(category);
  }

  /** A category can be archived only when it has no active products. */
  async archive(ctx: TenantContext, id: string): Promise<MenuCategoryEntity> {
    const category = await this.get(ctx, id);
    const inUse = await this.products.exists({
      where: { tenantId: ctx.tenantId, categoryId: id, archivedAt: IsNull() },
    });
    if (inUse) throw new BadRequestException('Move or archive its products first');
    category.archivedAt = new Date();
    return this.repo.save(category);
  }
}
