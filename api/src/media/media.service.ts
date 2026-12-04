import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { Repository } from 'typeorm';
import type { Response } from 'express';
import { MediaAssetEntity } from './entities/media-asset.entity.js';
import { StorageService } from '../storage/storage.service.js';
import { ENV_KEYS } from '../config/env.keys.js';
import type { User } from '../user-domain/user/interfaces/user.interface.js';

export interface CreateMediaAssetDto {
  storageKey: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  userId: string;
}

@Injectable()
export class MediaService {
  private readonly logger = new Logger(MediaService.name);

  constructor(
    @InjectRepository(MediaAssetEntity)
    private readonly mediaAssetRepository: Repository<MediaAssetEntity>,
    private readonly storageService: StorageService,
    private readonly configService: ConfigService,
  ) {}

  getMediaUrl(id: string): string {
    const apiUrl = this.configService.getOrThrow<string>(ENV_KEYS.API_URL);
    return `${apiUrl.replace(/\/+$/, '')}/media/${id}`;
  }

  async createAsset(dto: CreateMediaAssetDto): Promise<MediaAssetEntity> {
    const asset = this.mediaAssetRepository.create({
      storageKey: dto.storageKey,
      fileName: dto.fileName,
      mimeType: dto.mimeType,
      fileSize: dto.fileSize,
      userId: dto.userId,
    });
    return this.mediaAssetRepository.save(asset);
  }

  async getAsset(id: string): Promise<MediaAssetEntity> {
    const asset = await this.mediaAssetRepository.findOne({ where: { id } });
    if (!asset) {
      throw new NotFoundException('Asset not found');
    }
    return asset;
  }

  async getSecureAsset(id: string, user: User): Promise<MediaAssetEntity> {
    const asset = await this.getAsset(id);

    if (!user || asset.userId !== user.id) {
      // 404 to avoid leaking existence of private attachments (GitHub security pattern)
      throw new NotFoundException('Asset not found');
    }

    return asset;
  }

  async getUserAssets(userId: string): Promise<MediaAssetEntity[]> {
    return this.mediaAssetRepository.find({
      where: { userId },
      order: { createdAt: 'DESC' },
    });
  }

  async deleteAsset(id: string, user: User): Promise<void> {
    const asset = await this.getSecureAsset(id, user);

    try {
      await this.storageService.deleteFile(asset.storageKey);
    } catch (error) {
      this.logger.warn(`Failed to delete object from storage: ${asset.storageKey}`, error);
    }

    await this.mediaAssetRepository.remove(asset);
  }

  async deliverAsset(
    asset: MediaAssetEntity,
    res: Response,
  ): Promise<void> {
    const signedUrl = await this.storageService.generateSignedUrl(
      asset.storageKey,
      60, // 60-second temporary access URL (GitHub pattern)
    );

    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader(
      'Cache-Control',
      'private, no-cache, no-store, must-revalidate',
    );
    res.redirect(302, signedUrl);
  }
}

