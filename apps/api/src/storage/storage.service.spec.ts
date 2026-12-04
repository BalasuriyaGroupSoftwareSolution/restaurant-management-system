import { Test, type TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { StorageService } from './storage.service.js';
import { StorageFileType } from './interfaces/storage-file-type.interface.js';

describe('StorageService', () => {
  let service: StorageService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        StorageService,
        {
          provide: ConfigService,
          useValue: {
            getOrThrow: (key: string) => {
              const map: Record<string, string> = {
                AWS_BUCKET_NAME: 'test-bucket',
                AWS_ENDPOINT: 'http://localhost:7030',
                AWS_FORCE_PATH_STYLE: 'true',
                AWS_REGION: 'us-east-1',
                AWS_ACCESS_KEY: 'test-access-key',
                AWS_SECRET_KEY: 'test-secret-key-16chars',
              };
              return map[key] ?? 'test-val';
            },
            get: (key: string) => {
              if (key === 'STORAGE_DELIVERY_MODE') return 'redirect';
              return undefined;
            },
          },
        },
      ],
    }).compile();

    service = module.get<StorageService>(StorageService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('getMulterS3Options', () => {
    it('should configure limits for fileSize (10MB) and files (5)', () => {
      const options = service.getMulterS3Options('images');
      expect(options.limits).toBeDefined();
      if (typeof options.limits === 'object' && options.limits !== null) {
        expect(options.limits.fileSize).toBe(10 * 1024 * 1024);
        expect(options.limits.files).toBe(5);
      }
    });

    it('should configure fileFilter for images', () => {
      const options = service.getMulterS3Options(
        'images',
        StorageFileType.IMAGE,
      );
      expect(options.fileFilter).toBeDefined();
    });
  });

  describe('getKeyFromUrl', () => {
    it('should extract key from path-style URL', () => {
      const key = service.getKeyFromUrl('http://localhost:7030/test-bucket/uploads/images/photo.jpg');
      expect(key).toBe('uploads/images/photo.jpg');
    });
  });
});
