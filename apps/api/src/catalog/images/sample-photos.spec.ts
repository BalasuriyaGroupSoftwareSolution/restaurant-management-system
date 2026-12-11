import { describe, expect, it, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import type { Repository } from 'typeorm';
import type { ProductEntity } from '../entities/product.entity.js';
import type { TenantContext } from '../../tenancy/context/tenant-context.js';
import { MenuImageService, type MenuImageStore } from './menu-image.service.js';
import { SAMPLE_PHOTOS, bestSampleFor, readSamplePhoto } from './sample-photos.js';

const ctx = { tenantId: 'tenant1', userId: 'u1' } as unknown as TenantContext;

describe('sample photos', () => {
  it('picks the most specific photo for an item name, by whole words', () => {
    expect(bestSampleFor('Chicken Kottu')?.file).toBe('chicken-kottu.jpg');
    expect(bestSampleFor('Egg Kottu')?.file).toBe('kottu.jpg');
    expect(bestSampleFor('Rice and Curry')?.file).toBe('rice-and-curry.jpg');
    expect(bestSampleFor('Ceylon Tea')?.file).toBe('ceylon-tea.jpg');
    expect(bestSampleFor('Spring Rolls')?.file).toBe('spring-rolls.jpg');
    expect(bestSampleFor('Steak')).toBeNull();
    expect(bestSampleFor('Bottled Water')).toBeNull();
  });

  it('has every listed photo on disk, as a JPEG', async () => {
    for (const p of SAMPLE_PHOTOS) {
      const data = await readSamplePhoto(p.file);
      expect(data.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])), p.file).toBe(true);
    }
  });

  it('fills only items without a photo that a sample fits, and refuses unknown files', async () => {
    const rows = [
      { id: 'a', tenantId: 'tenant1', name: 'Chicken Kottu', imageKey: null, archivedAt: null },
      { id: 'b', tenantId: 'tenant1', name: 'Ceylon Tea', imageKey: null, archivedAt: null },
      { id: 'c', tenantId: 'tenant1', name: 'Bottled Water', imageKey: null, archivedAt: null },
    ] as ProductEntity[];
    const store: MenuImageStore = { put: vi.fn(async () => undefined), get: vi.fn(), delete: vi.fn(async () => undefined) };
    const repo = {
      find: vi.fn(async () => rows),
      findOne: vi.fn(async ({ where }: { where: { id: string } }) => rows.find((r) => r.id === where.id) ?? null),
      save: vi.fn(async (p: ProductEntity) => p),
    } as unknown as Repository<ProductEntity>;
    const service = new MenuImageService(repo, store);

    const result = await service.fillWithSamples(ctx);
    expect(result).toEqual({ added: 2, names: ['Chicken Kottu', 'Ceylon Tea'] });
    expect(rows[0]!.imageKey).toMatch(/^uploads\/menu-images\/tenant1\/[a-f0-9-]{36}\.jpg$/);
    expect(rows[2]!.imageKey).toBeNull();

    await service.setSample(ctx, 'c', 'mango-smoothie.jpg');
    expect(rows[2]!.imageKey).toMatch(/\.jpg$/);
    await expect(service.setSample(ctx, 'c', '../../.env')).rejects.toBeInstanceOf(BadRequestException);
  });
});
