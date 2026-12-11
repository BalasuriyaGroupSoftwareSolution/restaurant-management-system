import { describe, expect, it, vi } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { Repository } from 'typeorm';
import { Readable } from 'node:stream';
import type { ProductEntity } from '../entities/product.entity.js';
import type { TenantContext } from '../../tenancy/context/tenant-context.js';
import { MenuImageService, menuImagePath, sniffImageType, type MenuImageStore } from './menu-image.service.js';

const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBPVP8 ')]);
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
const ctx = { tenantId: 'tenant1', userId: 'u1' } as unknown as TenantContext;

function setup(product: Partial<ProductEntity> | null) {
  const files = new Map<string, Buffer>();
  const store: MenuImageStore = {
    put: vi.fn(async (key: string, body: Buffer) => void files.set(key, body)),
    get: vi.fn(async (key: string) => {
      const body = files.get(key);
      if (!body) throw new Error('missing');
      return { stream: Readable.from(body), contentType: 'image/jpeg', contentLength: body.length };
    }),
    delete: vi.fn(async (key: string) => void files.delete(key)),
  };
  const row = product ? ({ id: 'p1', tenantId: 'tenant1', archivedAt: null, imageKey: null, ...product } as ProductEntity) : null;
  const repo = {
    findOne: vi.fn(async ({ where }: { where: { id: string; tenantId: string } }) =>
      row && where.id === row.id && where.tenantId === row.tenantId ? row : null,
    ),
    save: vi.fn(async (p: ProductEntity) => p),
  } as unknown as Repository<ProductEntity>;
  return { service: new MenuImageService(repo, store), store, files, row };
}

describe('menu photos', () => {
  it('knows JPG, PNG and WebP by their first bytes, and nothing else', () => {
    expect(sniffImageType(JPG)?.ext).toBe('jpg');
    expect(sniffImageType(PNG)?.ext).toBe('png');
    expect(sniffImageType(WEBP)?.ext).toBe('webp');
    expect(sniffImageType(SVG)).toBeNull();
    expect(sniffImageType(Buffer.from('GIF89a'))).toBeNull();
  });

  it('turns a storage key into the public path, and ignores other keys', () => {
    expect(menuImagePath('uploads/menu-images/t1/0b7c6c4e-1f6e-4c39-9d2f-6a1d1c1b2a3f.jpg')).toBe(
      '/menu-images/t1/0b7c6c4e-1f6e-4c39-9d2f-6a1d1c1b2a3f.jpg',
    );
    expect(menuImagePath('uploads/documents/x.pdf')).toBeNull();
    expect(menuImagePath(null)).toBeNull();
  });

  it('saves a new photo under a new name and deletes the old one', async () => {
    const { service, files, row } = setup({});
    const first = await service.setImage(ctx, 'p1', JPG);
    expect(first.imagePath).toMatch(/^\/menu-images\/tenant1\/[a-f0-9-]{36}\.jpg$/);
    const firstKey = row!.imageKey!;
    const second = await service.setImage(ctx, 'p1', PNG);
    expect(second.imagePath).toMatch(/\.png$/);
    expect(row!.imageKey).not.toBe(firstKey);
    expect([...files.keys()]).toEqual([row!.imageKey]);
  });

  it('refuses SVG, empty and oversized files before storing anything', async () => {
    const { service, store } = setup({});
    await expect(service.setImage(ctx, 'p1', SVG)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.setImage(ctx, 'p1', undefined)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.setImage(ctx, 'p1', Buffer.concat([JPG, Buffer.alloc(5 * 1024 * 1024)]))).rejects.toBeInstanceOf(BadRequestException);
    expect(store.put).not.toHaveBeenCalled();
  });

  it("will not touch another restaurant's product", async () => {
    const { service } = setup({ tenantId: 'other' });
    await expect(service.setImage(ctx, 'p1', JPG)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('removes the photo', async () => {
    const { service, files, row } = setup({});
    await service.setImage(ctx, 'p1', JPG);
    await service.removeImage(ctx, 'p1');
    expect(row!.imageKey).toBeNull();
    expect(files.size).toBe(0);
  });

  it('serves only well-formed photo names', async () => {
    const { service } = setup({});
    const { imagePath } = await service.setImage(ctx, 'p1', JPG);
    const [, , tenant, file] = imagePath.split('/');
    await expect(service.open(tenant!, file!)).resolves.toMatchObject({ contentType: 'image/jpeg' });
    await expect(service.open('tenant1', '../secret.jpg')).rejects.toBeInstanceOf(NotFoundException);
    await expect(service.open('tenant1', 'x.svg')).rejects.toBeInstanceOf(NotFoundException);
  });
});
