import { describe, expect, it } from 'vitest';
import { ConflictException } from '@nestjs/common';
import type { Repository } from 'typeorm';
import type { TenantContext } from '../../tenancy/context/tenant-context.js';
import type { MenuOptionPresetEntity } from '../entities/menu-option-preset.entity.js';
import { OptionPresetService, STANDARD_PRESETS } from './option-preset.service.js';

const ctx = { tenantId: 't1' } as unknown as TenantContext;

function setup() {
  let rows: MenuOptionPresetEntity[] = [];
  let next = 0;
  const withId = (r: MenuOptionPresetEntity) => (r.id ? r : Object.assign(r, { id: `id${next++}` }));
  const sorted = () => [...rows].sort((a, b) => a.kind.localeCompare(b.kind) || a.sortOrder - b.sortOrder);
  const repo = {
    find: async ({ where }: { where: { tenantId: string; kind?: string } }) =>
      sorted().filter((r) => r.tenantId === where.tenantId && (!where.kind || r.kind === where.kind)),
    findOne: async ({ where }: { where: { id: string; tenantId: string } }) => rows.find((r) => r.id === where.id && r.tenantId === where.tenantId) ?? null,
    create: (r: Partial<MenuOptionPresetEntity>) => ({ ...r }) as MenuOptionPresetEntity,
    save: async (r: MenuOptionPresetEntity) => {
      withId(r);
      if (!rows.includes(r)) rows.push(r);
      return r;
    },
    remove: async (r: MenuOptionPresetEntity) => void (rows = rows.filter((x) => x !== r)),
    createQueryBuilder: () => ({
      insert: () => ({ values: (vals: MenuOptionPresetEntity[]) => ({ orIgnore: () => ({ execute: async () => void rows.push(...vals.map(withId)) }) }) }),
    }),
  } as unknown as Repository<MenuOptionPresetEntity>;
  return new OptionPresetService(repo);
}

describe('types and portions list', () => {
  it('starts a restaurant with the standard list', async () => {
    const list = await setup().list(ctx);
    expect(list.filter((p) => p.kind === 'PORTION').map((p) => p.name)).toEqual(STANDARD_PRESETS.PORTION);
    expect(list.filter((p) => p.kind === 'TYPE').map((p) => p.name)).toEqual(STANDARD_PRESETS.TYPE);
  });

  it('adds at the end, renames and deletes, and refuses a name twice', async () => {
    const service = setup();
    await service.list(ctx);
    const added = await service.create(ctx, 'PORTION', '  4  portions ');
    expect(added.name).toBe('4 portions');
    expect(added.sortOrder).toBe(STANDARD_PRESETS.PORTION.length);
    await expect(service.create(ctx, 'PORTION', 'full')).rejects.toBeInstanceOf(ConflictException);
    expect((await service.create(ctx, 'TYPE', 'Full')).name).toBe('Full');

    await service.update(ctx, added.id, { name: 'Family' });
    await expect(service.update(ctx, added.id, { name: 'Small' })).rejects.toBeInstanceOf(ConflictException);
    await service.remove(ctx, added.id);
    const names = (await service.list(ctx)).filter((p) => p.kind === 'PORTION').map((p) => p.name);
    expect(names).toEqual(STANDARD_PRESETS.PORTION);
  });
});
