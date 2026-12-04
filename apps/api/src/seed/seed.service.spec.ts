import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { SeedService } from './seed.service.js';
import { CryptoService } from '../crypto/crypto.service.js';
import { extractOptions } from './seed.utils.js';
import { AccountStatus } from '../user-domain/user/enums/account-status.enum.js';
import { AuthProvider } from '../auth/enums/auth-provider.enum.js';

describe('SeedService', () => {
  let service: SeedService;
  let mockDataSource: {
    dropDatabase: ReturnType<typeof vi.fn>;
    runMigrations: ReturnType<typeof vi.fn>;
    transaction: ReturnType<typeof vi.fn>;
  };
  let mockCryptoService: {
    hash: ReturnType<typeof vi.fn>;
  };
  let mockConfigService: {
    get: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    mockDataSource = {
      dropDatabase: vi.fn().mockResolvedValue(undefined),
      runMigrations: vi.fn().mockResolvedValue([]),
      transaction: vi.fn().mockImplementation(async (callback) => {
        const mockRepo = {
          save: vi.fn().mockImplementation((entity) => Promise.resolve(entity)),
        };
        const mockManager = {
          getRepository: vi.fn().mockReturnValue(mockRepo),
        };
        return callback(mockManager);
      }),
    };

    mockCryptoService = {
      hash: vi.fn().mockResolvedValue('hashed_password_123'),
    };

    mockConfigService = {
      get: vi.fn().mockImplementation((key: string) => {
        if (key === 'NODE_ENV') return 'development';
        return undefined;
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SeedService,
        { provide: DataSource, useValue: mockDataSource },
        { provide: CryptoService, useValue: mockCryptoService },
        { provide: ConfigService, useValue: mockConfigService },
      ],
    }).compile();

    service = module.get<SeedService>(SeedService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should block seeding when NODE_ENV is production', async () => {
    mockConfigService.get.mockReturnValue('production');
    const options = extractOptions([]);

    await expect(service.run(options)).rejects.toThrow(
      'FATAL: Seeding is blocked because NODE_ENV is set to production.',
    );
  });

  it('should drop the schema and re-run migrations', async () => {
    await service.dropSchema();

    expect(mockDataSource.dropDatabase).toHaveBeenCalledTimes(1);
    expect(mockDataSource.runMigrations).toHaveBeenCalledTimes(1);
  });

  it('should seed admin and regular users successfully', async () => {
    const options = extractOptions([]);
    const result = await service.run(options);

    expect(mockDataSource.dropDatabase).toHaveBeenCalledTimes(1);
    expect(mockDataSource.runMigrations).toHaveBeenCalledTimes(1);
    expect(mockDataSource.transaction).toHaveBeenCalledTimes(1);

    // Verify Admin User
    expect(result.adminUser).toBeDefined();
    expect(result.adminUser.email).toBe('dineflow.admin@balasuriya-software.com');
    expect(result.adminUser.firstName).toBe('Admin');
    expect(result.adminUser.lastName).toBe('User');
    expect(result.adminUser.status).toBe(AccountStatus.Active);
    expect(result.adminUser.authProvider).toBe(AuthProvider.Local);
    expect(result.adminUser.passwordHash).toBe('hashed_password_123');

    // Verify Regular User
    expect(result.regularUser).toBeDefined();
    expect(result.regularUser.email).toBe('dineflow.user@balasuriya-software.com');
    expect(result.regularUser.firstName).toBe('John');
    expect(result.regularUser.lastName).toBe('Doe');
    expect(result.regularUser.status).toBe(AccountStatus.Active);
    expect(result.regularUser.authProvider).toBe(AuthProvider.Local);
    expect(result.regularUser.passwordHash).toBe('hashed_password_123');
  });
});
