import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TenancyModule } from '../../tenancy/tenancy.module.js';
import { StorageModule } from '../../storage/storage.module.js';
import { StorageService } from '../../storage/storage.service.js';
import { ProductEntity } from '../entities/product.entity.js';
import { MENU_IMAGE_STORE, MenuImageService, type MenuImageStore } from './menu-image.service.js';
import { MenuImageController, MenuImageFileController, SamplePhotoController, SamplePhotoFileController } from './menu-image.controller.js';

/** Puts menu photos in the app's file storage (S3 / Garage). */
export const storageBackedMenuImages = (storage: StorageService): MenuImageStore => ({
  put: (key, body, contentType) => storage.putObject(key, body, contentType, body.length),
  get: (key) => storage.getFileStream(key),
  delete: (key) => storage.deleteFile(key),
});

/**
 * Menu item photos. Kept apart from CatalogModule so the catalog (and its
 * tests) do not need file storage.
 */
@Module({
  imports: [TenancyModule, StorageModule, TypeOrmModule.forFeature([ProductEntity])],
  controllers: [MenuImageController, MenuImageFileController, SamplePhotoController, SamplePhotoFileController],
  providers: [
    MenuImageService,
    { provide: MENU_IMAGE_STORE, useFactory: storageBackedMenuImages, inject: [StorageService] },
  ],
  exports: [MenuImageService, MENU_IMAGE_STORE],
})
export class MenuImageModule {}
