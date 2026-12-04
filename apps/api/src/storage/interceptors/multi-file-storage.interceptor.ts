import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  mixin,
  type NestInterceptor,
  type Type,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { StorageService } from '../storage.service.js';
import { StorageFileType } from '../interfaces/storage-file-type.interface.js';

export function MultiFileStorageInterceptor(
  fieldName: string,
  savingDirectory: string,
  maxCount = 10,
  fileType: StorageFileType = StorageFileType.ALL,
): Type<NestInterceptor> {
  @Injectable()
  class MixinS3FilesUploadInterceptor implements NestInterceptor {
    private readonly interceptor: NestInterceptor;

    constructor(private readonly storageService: StorageService) {
      const multerOptions = this.storageService.getMulterS3Options(
        savingDirectory,
        fileType,
      );
      this.interceptor = new (FilesInterceptor(
        fieldName,
        maxCount,
        multerOptions,
      ))();
    }

    intercept(context: ExecutionContext, next: CallHandler) {
      return this.interceptor.intercept(context, next);
    }
  }

  return mixin(MixinS3FilesUploadInterceptor);
}
