import { BadRequestException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import { MENU_IMAGE_FILE, MENU_IMAGE_ROUTE } from '@dineflow/shared-types';
import { ProductEntity } from '../entities/product.entity.js';
import type { TenantContext } from '../../tenancy/context/tenant-context.js';
import { bestSampleFor, readSamplePhoto, sampleByFile } from './sample-photos.js';

/** Where photo files live. In the app this is S3 / Garage (StorageService); tests use memory. */
export interface MenuImageStore {
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<{ stream: Readable; contentType: string; contentLength?: number }>;
  delete(key: string): Promise<void>;
}
export const MENU_IMAGE_STORE = Symbol('MENU_IMAGE_STORE');

/** Big enough for a good phone photo; the back office shrinks photos before sending them. */
export const MAX_MENU_IMAGE_BYTES = 5 * 1024 * 1024;

const FOLDER = 'uploads/menu-images';

/** The photo's type from its first bytes (not from what the browser claims). SVG and GIF are refused. */
export function sniffImageType(data: Buffer): { ext: 'jpg' | 'png' | 'webp'; contentType: string } | null {
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return { ext: 'jpg', contentType: 'image/jpeg' };
  if (data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { ext: 'png', contentType: 'image/png' };
  }
  if (data.length >= 12 && data.toString('latin1', 0, 4) === 'RIFF' && data.toString('latin1', 8, 12) === 'WEBP') {
    return { ext: 'webp', contentType: 'image/webp' };
  }
  return null;
}

/** "uploads/menu-images/<tenant>/<file>" becomes "/menu-images/<tenant>/<file>", the public address the tills and the back office use. */
export function menuImagePath(key: string | null | undefined): string | null {
  if (!key?.startsWith(`${FOLDER}/`)) return null;
  return `${MENU_IMAGE_ROUTE}/${key.slice(FOLDER.length + 1)}`;
}

/**
 * Menu item photos. Each upload gets a new random file name, so a till or a
 * browser that cached the old photo never shows it again by mistake, and
 * the photo can be cached for ever. Setting the photo touches the product,
 * so the menu feed sends the new address to every till.
 */
@Injectable()
export class MenuImageService {
  private readonly logger = new Logger(MenuImageService.name);

  constructor(
    @InjectRepository(ProductEntity) private readonly products: Repository<ProductEntity>,
    @Inject(MENU_IMAGE_STORE) private readonly store: MenuImageStore,
  ) {}

  async setImage(ctx: TenantContext, productId: string, data: Buffer | undefined): Promise<{ imagePath: string }> {
    if (!data || data.length === 0) throw new BadRequestException('Choose a photo to upload');
    if (data.length > MAX_MENU_IMAGE_BYTES) throw new BadRequestException('The photo is too big. Use one under 5 MB.');
    const type = sniffImageType(data);
    if (!type) throw new BadRequestException('Use a JPG, PNG or WebP photo');
    const product = await this.find(ctx, productId);
    if (product.archivedAt) throw new BadRequestException('This product is archived');
    return this.save(product, data, type);
  }

  /** Gives the item one of the sample photos that ship with DineFlow. */
  async setSample(ctx: TenantContext, productId: string, file: string): Promise<{ imagePath: string }> {
    if (!sampleByFile(file)) throw new BadRequestException('Pick one of the sample photos');
    const product = await this.find(ctx, productId);
    if (product.archivedAt) throw new BadRequestException('This product is archived');
    return this.save(product, await readSamplePhoto(file), { ext: 'jpg', contentType: 'image/jpeg' });
  }

  /**
   * Gives every item that has no photo the sample photo that fits its name
   * best (Chicken Kottu, Ceylon Tea, ...). Items with a photo, and items no
   * sample fits, are left alone. Says how many got one.
   */
  async fillWithSamples(ctx: TenantContext): Promise<{ added: number; names: string[] }> {
    const missing = await this.products.find({ where: { tenantId: ctx.tenantId, imageKey: IsNull(), archivedAt: IsNull() } });
    const names: string[] = [];
    for (const product of missing) {
      const sample = bestSampleFor(product.name);
      if (!sample) continue;
      await this.save(product, await readSamplePhoto(sample.file), { ext: 'jpg', contentType: 'image/jpeg' });
      names.push(product.name);
    }
    return { added: names.length, names };
  }

  private async save(product: ProductEntity, data: Buffer, type: { ext: string; contentType: string }): Promise<{ imagePath: string }> {
    const key = `${FOLDER}/${product.tenantId}/${randomUUID()}.${type.ext}`;
    await this.store.put(key, data, type.contentType);
    const old = product.imageKey;
    product.imageKey = key;
    await this.products.save(product);
    if (old) await this.removeFile(old);
    return { imagePath: menuImagePath(key)! };
  }

  async removeImage(ctx: TenantContext, productId: string): Promise<{ imagePath: null }> {
    const product = await this.find(ctx, productId);
    const old = product.imageKey;
    if (old) {
      product.imageKey = null;
      await this.products.save(product);
      await this.removeFile(old);
    }
    return { imagePath: null };
  }

  /** The photo file for the public route. Only names this service made are looked up. */
  async open(tenantId: string, file: string) {
    if (!/^[A-Za-z0-9_-]{1,50}$/.test(tenantId) || !MENU_IMAGE_FILE.test(file)) throw new NotFoundException('Photo not found');
    try {
      return await this.store.get(`${FOLDER}/${tenantId}/${file}`);
    } catch {
      throw new NotFoundException('Photo not found');
    }
  }

  private async find(ctx: TenantContext, id: string): Promise<ProductEntity> {
    const product = await this.products.findOne({ where: { id, tenantId: ctx.tenantId } });
    if (!product) throw new NotFoundException('Product not found');
    return product;
  }

  private async removeFile(key: string): Promise<void> {
    try {
      await this.store.delete(key);
    } catch (error) {
      // The product no longer points at it; a leftover file does no harm.
      this.logger.warn(`Could not delete old menu photo ${key}: ${String(error)}`);
    }
  }
}
