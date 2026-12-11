process.env.TZ = 'UTC';
import { NestFactory } from '@nestjs/core';
import { Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AppModule } from '../app.module.js';
import { MenuImageService } from '../catalog/images/menu-image.service.js';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import type { TenantContext } from '../tenancy/context/tenant-context.js';

/**
 * Gives every menu item without a photo the sample photo that fits its name,
 * in every restaurant (or only `--tenant <id>`). Same as the back office's
 * "Add sample photos" button. Never changes an item that has a photo.
 *   pnpm --filter @dineflow/api menu:sample-photos
 */
async function main() {
  if (process.env.NODE_ENV === 'production') throw new Error('Not for production: use the back office button.');
  const at = process.argv.indexOf('--tenant');
  const only = at >= 0 ? process.argv[at + 1] : undefined;
  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn', 'log'] });
  const images = app.get(MenuImageService);
  const tenants = await app.get(DataSource).getRepository(TenantEntity).find(only ? { where: { id: only } } : {});
  for (const t of tenants) {
    const { names } = await images.fillWithSamples({ tenantId: t.id } as TenantContext);
    Logger.log(`${t.name}: ${names.length ? names.join(', ') : 'nothing to add'}`, 'SamplePhotos');
  }
  await app.close();
}

main().then(
  () => process.exit(0),
  (err) => {
    Logger.error(err);
    process.exit(1);
  },
);
