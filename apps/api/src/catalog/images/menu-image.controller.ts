import { Controller, Delete, Get, Param, Post, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { BRANCH_MANAGER_ROLES } from '@dineflow/shared-types';
import { Public } from '../../auth/decorators/public.decorator.js';
import { TenantScoped } from '../../tenancy/context/tenant-scoped.decorator.js';
import { CurrentTenant } from '../../tenancy/context/current-tenant.decorator.js';
import { assertTenantWideAccess } from '../../tenancy/context/roles.js';
import type { TenantContext } from '../../tenancy/context/tenant-context.js';
import { MAX_MENU_IMAGE_BYTES, MenuImageService } from './menu-image.service.js';

/** Add, replace or remove an item's photo. The same people who edit the menu can. */
@Controller('menu/products')
export class MenuImageController {
  constructor(private readonly service: MenuImageService) {}

  @Post(':id/image')
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  // No storage option: multer keeps the file in memory, so it is checked before anything is saved.
  @UseInterceptors(FileInterceptor('image', { limits: { fileSize: MAX_MENU_IMAGE_BYTES + 1, files: 1 } }))
  upload(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @UploadedFile() file?: Express.Multer.File) {
    assertTenantWideAccess(ctx);
    return this.service.setImage(ctx, id, file?.buffer);
  }

  @Delete(':id/image')
  @TenantScoped(...BRANCH_MANAGER_ROLES)
  remove(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    assertTenantWideAccess(ctx);
    return this.service.removeImage(ctx, id);
  }
}

/**
 * Serves menu photos to tills and browsers without a login: they are the
 * same pictures a guest sees, and their names are random. Each file never
 * changes, so it may be cached for a year.
 */
@Public()
@Controller('menu-images')
export class MenuImageFileController {
  constructor(private readonly service: MenuImageService) {}

  @Get(':tenantId/:file')
  async get(@Param('tenantId') tenantId: string, @Param('file') file: string, @Res() res: Response): Promise<void> {
    const found = await this.service.open(tenantId, file);
    res.setHeader('Content-Type', found.contentType);
    if (found.contentLength !== undefined) res.setHeader('Content-Length', String(found.contentLength));
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    found.stream.pipe(res);
  }
}
