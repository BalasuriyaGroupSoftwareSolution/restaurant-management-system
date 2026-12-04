import {
  BadRequestException,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import type { Response } from 'express';
import { MediaService } from './media.service.js';
import { JwtCookieAuthGuard } from '../auth/guards/jwt-cookie-auth.guard.js';
import { CurrentUser } from '../auth/decorators/current-user.decorator.js';
import { SingleFileStorageInterceptor } from '../storage/interceptors/single-file-storage.interceptor.js';
import { StorageFileType } from '../storage/interfaces/storage-file-type.interface.js';
import type { User } from '../user-domain/user/interfaces/user.interface.js';

@UseGuards(JwtCookieAuthGuard)
@Controller('media')
export class MediaController {
  constructor(private readonly mediaService: MediaService) {}

  @Post('upload')
  @UseInterceptors(
    SingleFileStorageInterceptor('file', 'documents', StorageFileType.ALL),
  )
  async uploadMedia(
    @CurrentUser() user: User,
    @UploadedFile() file?: Express.MulterS3.File,
  ) {
    if (!file) {
      throw new BadRequestException('File is required');
    }

    const asset = await this.mediaService.createAsset({
      storageKey: file.key,
      fileName: file.originalname,
      mimeType: file.mimetype,
      fileSize: file.size,
      userId: user.id,
    });

    return {
      id: asset.id,
      fileName: asset.fileName,
      mimeType: asset.mimeType,
      fileSize: asset.fileSize,
      url: this.mediaService.getMediaUrl(asset.id),
      createdAt: asset.createdAt,
    };
  }

  @Get()
  async getMyMedia(@CurrentUser() user: User) {
    const assets = await this.mediaService.getUserAssets(user.id);
    return assets.map((asset) => ({
      id: asset.id,
      fileName: asset.fileName,
      mimeType: asset.mimeType,
      fileSize: asset.fileSize,
      url: this.mediaService.getMediaUrl(asset.id),
      createdAt: asset.createdAt,
    }));
  }

  @Get(':id')
  async getMedia(
    @Param('id') id: string,
    @CurrentUser() user: User,
    @Res() res: Response,
  ): Promise<void> {
    const asset = await this.mediaService.getSecureAsset(id, user);
    await this.mediaService.deliverAsset(asset, res);
  }

  @Delete(':id')
  async deleteMedia(
    @Param('id') id: string,
    @CurrentUser() user: User,
  ) {
    await this.mediaService.deleteAsset(id, user);
    return { success: true, message: 'Media asset deleted successfully' };
  }
}
