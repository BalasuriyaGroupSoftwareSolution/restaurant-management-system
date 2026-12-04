import { Test, type TestingModule } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { Response } from 'express';
import { MediaController } from './media.controller.js';
import { MediaService } from './media.service.js';
import { StorageService } from '../storage/storage.service.js';
import { JwtCookieAuthGuard } from '../auth/guards/jwt-cookie-auth.guard.js';
import type { User } from '../user-domain/user/interfaces/user.interface.js';
import type { MediaAssetEntity } from './entities/media-asset.entity.js';

describe('MediaController', () => {
  let controller: MediaController;
  let mockMediaService: {
    getSecureAsset: ReturnType<typeof vi.fn>;
    deliverAsset: ReturnType<typeof vi.fn>;
    createAsset: ReturnType<typeof vi.fn>;
    getUserAssets: ReturnType<typeof vi.fn>;
    deleteAsset: ReturnType<typeof vi.fn>;
    getMediaUrl: ReturnType<typeof vi.fn>;
  };

  const mockUser: User = {
    id: 'user-12345678',
    email: 'user@balasuriya-software.com',
    firstName: 'Test',
    lastName: 'User',
    status: 1 as unknown as import('../user-domain/user/enums/account-status.enum.js').AccountStatus,
    passwordHash: null,
    refreshTokenHash: null,
    resetTokenVersion: 1,
  };

  const mockAsset: MediaAssetEntity = {
    id: 'asset-123456',
    storageKey: 'uploads/documents/doc.pdf',
    fileName: 'doc.pdf',
    mimeType: 'application/pdf',
    fileSize: 1024,
    userId: 'user-12345678',
    user: mockUser as unknown as import('../user-domain/user/entities/user.entity.js').UserEntity,
    createdAt: new Date(),
    updatedAt: new Date(),
    generateId: vi.fn(),
  };

  beforeEach(async () => {
    mockMediaService = {
      getSecureAsset: vi.fn().mockResolvedValue(mockAsset),
      deliverAsset: vi.fn().mockResolvedValue(undefined),
      createAsset: vi.fn().mockResolvedValue(mockAsset),
      getUserAssets: vi.fn().mockResolvedValue([mockAsset]),
      deleteAsset: vi.fn().mockResolvedValue(undefined),
      getMediaUrl: vi.fn().mockImplementation((id: string) => `http://localhost:3000/media/${id}`),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [MediaController],
      providers: [
        {
          provide: MediaService,
          useValue: mockMediaService,
        },
        {
          provide: StorageService,
          useValue: {
            deleteFile: async () => undefined,
            generateSignedUrl: async () => 'http://localhost/file',
            getMulterS3Options: () => ({ storage: {} }),
          },
        },
      ],
    })
      .overrideGuard(JwtCookieAuthGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = module.get<MediaController>(MediaController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  describe('uploadMedia', () => {
    it('should upload a file and return asset metadata with canonical URL', async () => {
      const mockFile = {
        key: 'uploads/documents/doc.pdf',
        originalname: 'doc.pdf',
        mimetype: 'application/pdf',
        size: 1024,
      } as Express.MulterS3.File;

      const result = await controller.uploadMedia(mockUser, mockFile);

      expect(mockMediaService.createAsset).toHaveBeenCalledWith({
        storageKey: mockFile.key,
        fileName: mockFile.originalname,
        mimeType: mockFile.mimetype,
        fileSize: mockFile.size,
        userId: mockUser.id,
      });

      expect(result).toEqual({
        id: mockAsset.id,
        fileName: mockAsset.fileName,
        mimeType: mockAsset.mimeType,
        fileSize: mockAsset.fileSize,
        url: 'http://localhost:3000/media/asset-123456',
        createdAt: mockAsset.createdAt,
      });
    });

    it('should throw BadRequestException if no file is provided', async () => {
      await expect(controller.uploadMedia(mockUser, undefined)).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  describe('getMyMedia', () => {
    it('should return list of user assets with URLs', async () => {
      const result = await controller.getMyMedia(mockUser);
      expect(mockMediaService.getUserAssets).toHaveBeenCalledWith(mockUser.id);
      expect(result).toHaveLength(1);
      expect(result[0].url).toBe('http://localhost:3000/media/asset-123456');
    });
  });

  describe('getMedia', () => {
    it('should retrieve secure asset and deliver it via 302 redirect for authorized owner', async () => {
      const res = { setHeader: vi.fn(), redirect: vi.fn() } as unknown as Response;

      await controller.getMedia('asset-123456', mockUser, res);

      expect(mockMediaService.getSecureAsset).toHaveBeenCalledWith('asset-123456', mockUser);
      expect(mockMediaService.deliverAsset).toHaveBeenCalledWith(mockAsset, res);
    });

    it('should throw NotFoundException if mediaService rejects access', async () => {
      mockMediaService.getSecureAsset.mockRejectedValue(new NotFoundException('Asset not found'));
      const res = {} as unknown as Response;

      await expect(controller.getMedia('unknown-asset', mockUser, res)).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('deleteMedia', () => {
    it('should delete asset and return success confirmation', async () => {
      const result = await controller.deleteMedia('asset-123456', mockUser);
      expect(mockMediaService.deleteAsset).toHaveBeenCalledWith('asset-123456', mockUser);
      expect(result).toEqual({ success: true, message: 'Media asset deleted successfully' });
    });
  });
});
