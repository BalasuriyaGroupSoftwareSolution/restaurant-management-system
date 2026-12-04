import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, IsNull, Repository } from 'typeorm';
import { ModifierGroupEntity } from '../entities/modifier-group.entity.js';
import { ModifierEntity } from '../entities/modifier.entity.js';
import type { TenantContext } from '../../tenancy/context/tenant-context.js';
import type { SaveModifierGroupDto } from '../catalog.dto.js';

export interface ModifierGroupView extends Omit<ModifierGroupEntity, 'generateId'> {
  modifiers: ModifierEntity[];
}

@Injectable()
export class ModifierGroupService {
  constructor(
    private readonly dataSource: DataSource,
    @InjectRepository(ModifierGroupEntity)
    private readonly groups: Repository<ModifierGroupEntity>,
    @InjectRepository(ModifierEntity)
    private readonly modifiers: Repository<ModifierEntity>,
  ) {}

  async list(ctx: TenantContext): Promise<ModifierGroupView[]> {
    const groups = await this.groups.find({
      where: { tenantId: ctx.tenantId, archivedAt: IsNull() },
      order: { name: 'ASC' },
    });
    return this.withModifiers(ctx.tenantId, groups);
  }

  async get(ctx: TenantContext, id: string): Promise<ModifierGroupView> {
    const group = await this.groups.findOne({ where: { id, tenantId: ctx.tenantId } });
    if (!group) throw new NotFoundException('Modifier group not found');
    return (await this.withModifiers(ctx.tenantId, [group]))[0]!;
  }

  async create(ctx: TenantContext, dto: SaveModifierGroupDto): Promise<ModifierGroupView> {
    assertSelection(dto);
    const id = await this.dataSource.transaction(async (manager) => {
      const group = await manager.save(
        manager.create(ModifierGroupEntity, {
          tenantId: ctx.tenantId,
          name: dto.name.trim(),
          minSelect: dto.minSelect,
          maxSelect: dto.maxSelect,
          archivedAt: null,
        }),
      );
      await this.syncModifiers(manager.getRepository(ModifierEntity), ctx.tenantId, group.id, dto);
      return group.id;
    });
    return this.get(ctx, id);
  }

  async update(ctx: TenantContext, id: string, dto: SaveModifierGroupDto): Promise<ModifierGroupView> {
    assertSelection(dto);
    const group = await this.get(ctx, id);
    await this.dataSource.transaction(async (manager) => {
      await manager.save(
        Object.assign(manager.create(ModifierGroupEntity, group), {
          name: dto.name.trim(),
          minSelect: dto.minSelect,
          maxSelect: dto.maxSelect,
        }),
      );
      await this.syncModifiers(manager.getRepository(ModifierEntity), ctx.tenantId, id, dto);
    });
    return this.get(ctx, id);
  }

  async archive(ctx: TenantContext, id: string): Promise<ModifierGroupView> {
    const group = await this.get(ctx, id);
    await this.groups.update({ id, tenantId: ctx.tenantId }, { archivedAt: new Date() });
    return { ...group, archivedAt: new Date() };
  }

  /** Upserts the given choices and archives the ones left out. */
  private async syncModifiers(
    repo: Repository<ModifierEntity>,
    tenantId: string,
    groupId: string,
    dto: SaveModifierGroupDto,
  ): Promise<void> {
    const existing = await repo.find({ where: { tenantId, groupId } });
    const byId = new Map(existing.map((m) => [m.id, m]));
    const keep = new Set<string>();
    for (const [index, input] of dto.modifiers.entries()) {
      if (input.id && !byId.has(input.id)) {
        throw new BadRequestException(`Modifier ${input.id} is not in this group`);
      }
      const row = input.id ? byId.get(input.id)! : repo.create({ tenantId, groupId });
      Object.assign(row, {
        name: input.name.trim(),
        priceMinor: input.priceMinor,
        sortOrder: input.sortOrder ?? index,
        archivedAt: null,
      });
      const saved = await repo.save(row);
      keep.add(saved.id);
    }
    const toArchive = existing.filter((m) => !keep.has(m.id) && m.archivedAt === null).map((m) => m.id);
    if (toArchive.length) await repo.update({ id: In(toArchive) }, { archivedAt: new Date() });
  }

  private async withModifiers(tenantId: string, groups: ModifierGroupEntity[]): Promise<ModifierGroupView[]> {
    if (groups.length === 0) return [];
    const modifiers = await this.modifiers.find({
      where: { tenantId, groupId: In(groups.map((g) => g.id)), archivedAt: IsNull() },
      order: { sortOrder: 'ASC' },
    });
    return groups.map((g) => ({ ...g, modifiers: modifiers.filter((m) => m.groupId === g.id) }));
  }
}

function assertSelection(dto: SaveModifierGroupDto): void {
  if (dto.minSelect > dto.maxSelect) {
    throw new BadRequestException('minSelect cannot be more than maxSelect');
  }
  if (dto.minSelect > dto.modifiers.length) {
    throw new BadRequestException('minSelect is more than the number of choices');
  }
}
