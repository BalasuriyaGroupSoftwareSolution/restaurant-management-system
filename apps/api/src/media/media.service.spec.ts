import { Test, type TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { Response } from 'express';
import { MediaService } from './media.service.js';
import { MediaAssetEntity } from './entities/media-asset.entity.js';
import { StorageService } from '../storage/storage.service.js';
import type { User } from '../user-domain/user/interfaces/user.interface.js';

describe('MediaService', () => {
  let service: MediaService;
  let mockRepository: {
    create: ReturnType<typeof vi.fn>;
    save: ReturnType<typeof vi.fn>;
    findOne: ReturnType<typeof vi.fn>;
    find: ReturnType<typeof vi.fn>;
    remove: ReturnType<typeof vi.fn>;
  };
  let mockStorageService: {
    generateSignedUrl: ReturnType<typeof vi.fn>;
    deleteFile: ReturnType<typeof vi.fn>;
  };
  let mockConfigService: {
    getOrThrow: ReturnType<typeof vi.fn>;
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

  const otherUser: User = {
    id: 'other-user-999',
    email: 'other@balasuriya-software.com',
    firstName: 'Other',
    lastName: 'User',
    status: 1 as unknown as import('../user-domain/user/enums/account-status.enum.js').AccountStatus,
    passwordHash: null,
    refreshTokenHash: null,
    resetTokenVersion: 1,
  };

  const mockAsset: MediaAssetEntity = {
    id: 'asset-123456',
    storageKey: 'uploads/documents/passport.pdf',
    fileName: 'passport.pdf',
    mimeType: 'application/pdf',
    fileSize: 2048,
    userId: 'user-12345678',
    user: mockUser as unknown as import('../user-domain/user/entities/user.entity.js').UserEntity,
    createdAt: new Date(),
    updatedAt: new Date(),
    generateId: vi.fn(),
  };

  beforeEach(async () => {
    mockRepository = {
      create: vi.fn().mockImplementation((dto) => ({ ...dto, id: 'new-asset-id' })),
      save: vi.fn().mockImplementation(async (entity) => entity),
      findOne: vi.fn().mockResolvedValue(mockAsset),
      find: vi.fn().mockResolvedValue([mockAsset]),
      remove: vi.fn().mockResolvedValue(mockAsset),
    };

    mockStorageService = {
      generateSignedUrl: vi
        .fn()
        .mockResolvedValue('http://localhost:7030/test-bucket/file.pdf?signed=1'),
      deleteFile: vi.fn().mockResolvedValue(undefined),
    };

    mockConfigService = {
      getOrThrow: vi.fn().mockImplementation((key: string) => {
        if (key === 'API_URL') return 'http://localhost:3000';
        return undefined;
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        MediaService,
        {
          provide: getRepositoryToken(MediaAssetEntity),
          useValue: mockRepository,
        },
        {
          provide: StorageService,
          useValue: mockStorageService,
        },
        {
          provide: ConfigService,
          useValue: mockConfigService,
        },
      ],
    }).compile();

    service = module.get<MediaService>(MediaService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('getMediaUrl', () => {
    it('should format canonical URL using API_URL from config', () => {
      expect(service.getMediaUrl('asset-123456')).toBe('http://localhost:3000/media/asset-123456');
    });
  });

  describe('getUserAssets', () => {
    it('should return assets for a specific user ordered by createdAt DESC', async () => {
      const result = await service.getUserAssets(mockUser.id);
      expect(mockRepository.find).toHaveBeenCalledWith({
        where: { userId: mockUser.id },
        order: { createdAt: 'DESC' },
      });
      expect(result).toEqual([mockAsset]);
    });
  });

  describe('deleteAsset', () => {
    it('should delete storage file and remove entity if user is owner', async () => {
      await service.deleteAsset(mockAsset.id, mockUser);
      expect(mockStorageService.deleteFile).toHaveBeenCalledWith(mockAsset.storageKey);
      expect(mockRepository.remove).toHaveBeenCalledWith(mockAsset);
    });

    it('should throw NotFoundException if asset not owned by user', async () => {
      await expect(service.deleteAsset(mockAsset.id, otherUser)).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('createAsset', () => {
    it('should create and save a new media asset', async () => {
      const dto = {
        storageKey: 'uploads/docs/file.pdf',
        fileName: 'file.pdf',
        mimeType: 'application/pdf',
        fileSize: 1024,
        userId: 'user-12345678',
      };

      const result = await service.createAsset(dto);

      expect(mockRepository.create).toHaveBeenCalledWith({
        storageKey: dto.storageKey,
        fileName: dto.fileName,
        mimeType: dto.mimeType,
        fileSize: dto.fileSize,
        userId: dto.userId,
      });
      expect(mockRepository.save).toHaveBeenCalled();
      expect(result.storageKey).toBe(dto.storageKey);
    });
  });

  describe('getAsset', () => {
    it('should return asset when found', async () => {
      const result = await service.getAsset('asset-123456');
      expect(result).toEqual(mockAsset);
    });

    it('should throw NotFoundException when asset does not exist', async () => {
      mockRepository.findOne.mockResolvedValue(null);
      await expect(service.getAsset('non-existent')).rejects.toThrow(NotFoundException);
    });
  });

  describe('getSecureAsset', () => {
    it('should allow access to matching user of protected asset', async () => {
      const result = await service.getSecureAsset('asset-123456', mockUser);
      expect(result).toEqual(mockAsset);
    });

    it('should throw NotFoundException (opaque 404) if user does not match asset userId', async () => {
      await expect(service.getSecureAsset('asset-123456', otherUser)).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('deliverAsset', () => {
    it('should redirect 302 with short-lived (60s) presigned URL, cross-origin CORP, and private Cache-Control', async () => {
      const res = { setHeader: vi.fn(), redirect: vi.fn() } as unknown as Response;

      await service.deliverAsset(mockAsset, res);

      expect(mockStorageService.generateSignedUrl).toHaveBeenCalledWith(
        mockAsset.storageKey,
        60,
      );
      expect(res.setHeader).toHaveBeenCalledWith(
        'Cross-Origin-Resource-Policy',
        'cross-origin',
      );
      expect(res.setHeader).toHaveBeenCalledWith(
        'Cache-Control',
        'private, no-cache, no-store, must-revalidate',
      );
      expect(res.redirect).toHaveBeenCalledWith(
        302,
        'http://localhost:7030/test-bucket/file.pdf?signed=1',
      );
    });
  });
});
