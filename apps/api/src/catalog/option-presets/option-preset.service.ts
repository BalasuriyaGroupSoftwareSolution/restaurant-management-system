import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { MenuOptionPresetEntity, OptionPresetKind } from '../entities/menu-option-preset.entity.js';
import type { TenantContext } from '../../tenancy/context/tenant-context.js';

/** The list a restaurant starts with. It can add to it, rename and delete. */
export const STANDARD_PRESETS: Record<OptionPresetKind, string[]> = {
  TYPE: ['Chicken', 'Egg', 'Vegetable', 'Fish', 'Prawn', 'Beef', 'Pork', 'Mutton', 'Cheese', 'Mix'],
  PORTION: ['Small', 'Regular', 'Large', 'Normal', 'Full', 'Half'],
};

const MAX_PER_LIST = 60;

export interface OptionPresetView {
  id: string;
  kind: OptionPresetKind;
  name: string;
  sortOrder: number;
}

const view = (p: MenuOptionPresetEntity): OptionPresetView => ({ id: p.id, kind: p.kind, name: p.name, sortOrder: p.sortOrder });

/**
 * The restaurant's standard types and portions, picked from in the back
 * office when an item gets types and portions. A restaurant with no list yet
 * gets the standard one the first time it is read.
 */
@Injectable()
export class OptionPresetService {
  constructor(@InjectRepository(MenuOptionPresetEntity) private readonly repo: Repository<MenuOptionPresetEntity>) {}

  async list(ctx: TenantContext): Promise<OptionPresetView[]> {
    let rows = await this.find(ctx);
    if (rows.length === 0) {
      await this.addStandard(ctx);
      rows = await this.find(ctx);
    }
    return rows.map(view);
  }

  async create(ctx: TenantContext, kind: OptionPresetKind, rawName: string): Promise<OptionPresetView> {
    const name = this.clean(rawName);
    const same = (await this.find(ctx)).filter((p) => p.kind === kind);
    if (same.some((p) => p.name.toLowerCase() === name.toLowerCase())) throw new ConflictException(`${name} is already on the list`);
    if (same.length >= MAX_PER_LIST) throw new BadRequestException(`A list can hold up to ${MAX_PER_LIST} names`);
    const sortOrder = same.reduce((max, p) => Math.max(max, p.sortOrder), -1) + 1;
    return view(await this.repo.save(this.repo.create({ tenantId: ctx.tenantId, kind, name, sortOrder })));
  }

  async update(ctx: TenantContext, id: string, dto: { name?: string; sortOrder?: number }): Promise<OptionPresetView> {
    const preset = await this.get(ctx, id);
    if (dto.name !== undefined) {
      const name = this.clean(dto.name);
      const clash = await this.repo.find({ where: { tenantId: ctx.tenantId, kind: preset.kind } });
      if (clash.some((p) => p.id !== id && p.name.toLowerCase() === name.toLowerCase())) throw new ConflictException(`${name} is already on the list`);
      preset.name = name;
    }
    if (dto.sortOrder !== undefined) preset.sortOrder = dto.sortOrder;
    return view(await this.repo.save(preset));
  }

  async remove(ctx: TenantContext, id: string): Promise<{ ok: true }> {
    await this.repo.remove(await this.get(ctx, id));
    return { ok: true };
  }

  private find(ctx: TenantContext) {
    return this.repo.find({ where: { tenantId: ctx.tenantId }, order: { kind: 'ASC', sortOrder: 'ASC', name: 'ASC' } });
  }

  private async get(ctx: TenantContext, id: string) {
    const preset = await this.repo.findOne({ where: { id, tenantId: ctx.tenantId } });
    if (!preset) throw new NotFoundException('Not on the list');
    return preset;
  }

  private clean(name: string): string {
    const trimmed = name.trim().replace(/\s+/g, ' ');
    if (!trimmed) throw new BadRequestException('Type a name');
    if (trimmed.includes(',')) throw new BadRequestException('A name cannot contain a comma');
    return trimmed;
  }

  private async addStandard(ctx: TenantContext): Promise<void> {
    const rows = Object.entries(STANDARD_PRESETS).flatMap(([kind, names]) =>
      names.map((name, sortOrder) => this.repo.create({ tenantId: ctx.tenantId, kind: kind as OptionPresetKind, name, sortOrder })),
    );
    // Two first reads at once must not fail: the second one's copies are simply skipped.
    await this.repo.createQueryBuilder().insert().values(rows).orIgnore().execute();
  }
}
