import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  mixin,
  type NestInterceptor,
  type Type,
} from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import type { MulterField } from '@nestjs/platform-express/multer/interfaces/multer-options.interface.js';
import { StorageService } from '../storage.service.js';
import { StorageFileType } from '../interfaces/storage-file-type.interface.js';

export function MultipleNamedFilesStorageInterceptor(
  uploadFields: MulterField[],
  savingDirName: string,
  fileType: StorageFileType = StorageFileType.ALL,
): Type<NestInterceptor> {
  @Injectable()
  class MixinMultipleNamedFilesUploadInterceptor implements NestInterceptor {
    private readonly interceptor: NestInterceptor;

    constructor(private readonly storageService: StorageService) {
      const multerOptions = this.storageService.getMulterS3Options(
        savingDirName,
        fileType,
      );
      this.interceptor = new (FileFieldsInterceptor(
        uploadFields,
        multerOptions,
      ))();
    }

    intercept(context: ExecutionContext, next: CallHandler) {
      return this.interceptor.intercept(context, next);
    }
  }

  return mixin(MixinMultipleNamedFilesUploadInterceptor);
}
