import {
  type CallHandler,
  type ExecutionContext,
  Injectable,
  mixin,
  type NestInterceptor,
  type Type,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { StorageService } from '../storage.service.js';
import { StorageFileType } from '../interfaces/storage-file-type.interface.js';

export function SingleFileStorageInterceptor(
  fieldName: string,
  savingDirName: string,
  fileType: StorageFileType = StorageFileType.ALL,
): Type<NestInterceptor> {
  @Injectable()
  class MixinS3UploadInterceptor implements NestInterceptor {
    private readonly interceptor: NestInterceptor;

    constructor(private readonly storageService: StorageService) {
      const multerOptions = this.storageService.getMulterS3Options(
        savingDirName,
        fileType,
      );
      this.interceptor = new (FileInterceptor(fieldName, multerOptions))();
    }

    intercept(context: ExecutionContext, next: CallHandler) {
      return this.interceptor.intercept(context, next);
    }
  }

  return mixin(MixinS3UploadInterceptor);
}
