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
    let mockId = 0;
    mockDataSource = {
      dropDatabase: vi.fn().mockResolvedValue(undefined),
      runMigrations: vi.fn().mockResolvedValue([]),
      transaction: vi.fn().mockImplementation(async (callback) => {
        const mockRepo = {
          save: vi.fn().mockImplementation((entity) => {
            if (!entity.id) {
              mockId += 1;
              entity.id = `mock${String(mockId).padStart(8, '0')}`;
            }
            return Promise.resolve(entity);
          }),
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
    expect(mockDataSource.dropDatabase).not.toHaveBeenCalled();
  });

  it('should reject a production seed target before dropping the schema', async () => {
    const options = {
      ...extractOptions([]),
      environment: 'production',
    } as unknown as ReturnType<typeof extractOptions>;

    await expect(service.run(options)).rejects.toThrow(
      'FATAL: Seeding is blocked for production environment.',
    );
    expect(mockDataSource.dropDatabase).not.toHaveBeenCalled();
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
    expect(result.adminUser.email).toBe('dineflow.admin@gmail.com');
    expect(result.adminUser.firstName).toBe('Admin');
    expect(result.adminUser.lastName).toBe('User');
    expect(result.adminUser.status).toBe(AccountStatus.Active);
    expect(result.adminUser.authProvider).toBe(AuthProvider.Local);
    expect(result.adminUser.passwordHash).toBe('hashed_password_123');

    // Verify Regular User
    expect(result.regularUser).toBeDefined();
    expect(result.regularUser.email).toBe('dineflow.user@gmail.com');
    expect(result.regularUser.firstName).toBe('John');
    expect(result.regularUser.lastName).toBe('Doe');
    expect(result.regularUser.status).toBe(AccountStatus.Active);
    expect(result.regularUser.authProvider).toBe(AuthProvider.Local);
    expect(result.regularUser.passwordHash).toBe('hashed_password_123');
    expect(result.sampleUsers).toEqual([]);
    expect(result.sampleRestaurant.name).toBe('DineFlow Demo Cafe');
    expect(result.sampleMenuItems.map((product) => product.name)).toEqual([
      'Chicken Kottu',
      'Rice and Curry',
      'Ceylon Tea',
      'Fried Rice',
      'Kottu',
      'Chicken Biryani',
      'Devilled Chicken',
      'Chicken Burger',
      'Spring Rolls',
      'Vegetable Samosa',
      'French Fries',
      'Caramel Pudding',
      'Ice Cream',
      'Chocolate Cake',
      'Iced Coffee',
      'Mango Smoothie',
      'Bottled Water',
    ]);
    // No photo store in this test: the items simply have no photo.
    expect(result.sampleMenuItems.every((product) => product.imageKey === null)).toBe(true);
    const friedRice = result.sampleMenuItems[3]!;
    expect(friedRice).toMatchObject({ option1Name: 'Type', option2Name: 'Portion' });
    expect(result.sampleOrders).toHaveLength(3);
    expect(result.sampleOrders[0]?.snapshot.lines[0]?.productId).toBe(
      result.sampleMenuItems[0]?.id,
    );
  });

  it('should seed the requested sample users when enabled', async () => {
    const options = extractOptions([
      '--includeSampleUsers',
      'true',
      '--userCount',
      '3',
    ]);

    const result = await service.run(options);

    expect(result.sampleUsers).toHaveLength(3);
    expect(result.sampleUsers.map((user) => user.email)).toEqual([
      'dineflow.sample1@gmail.com',
      'dineflow.sample2@gmail.com',
      'dineflow.sample3@gmail.com',
    ]);
    expect(result.sampleUsers[0].firstName).toBe('Sample');
    expect(result.sampleUsers[0].lastName).toBe('User 1');
    expect(result.sampleUsers[0].status).toBe(AccountStatus.Active);
    expect(result.sampleUsers[0].authProvider).toBe(AuthProvider.Local);
    expect(result.sampleUsers[0].passwordHash).toBe('hashed_password_123');
  });

  it('should seed controlled staging data with staging-scoped users', async () => {
    const options = extractOptions(['--environment', 'staging']);

    const result = await service.run(options);

    expect(result.adminUser.email).toBe('dineflow.staging.admin@gmail.com');
    expect(result.regularUser.email).toBe('dineflow.staging.user@gmail.com');
    expect(result.sampleRestaurant.name).toBe('DineFlow Staging Cafe');
    expect(result.sampleRestaurant.slug).toBe('dineflow-staging-cafe');
    expect(result.sampleMenuItems).toHaveLength(17);
    expect(result.sampleOrders).toHaveLength(3);
    expect(result.sampleUsers).toEqual([]);
  });

  it('uploads a sample photo for every demo item except Bottled Water', async () => {
    const put = vi.fn().mockResolvedValue(undefined);
    const withPhotos = new SeedService(
      mockDataSource as unknown as DataSource,
      mockCryptoService as unknown as CryptoService,
      mockConfigService as unknown as ConfigService,
      { put, get: vi.fn(), delete: vi.fn() },
    );

    const result = await withPhotos.run(extractOptions([]));

    const water = result.sampleMenuItems.find((product) => product.name === 'Bottled Water')!;
    const withPhoto = result.sampleMenuItems.filter((product) => product.imageKey);
    expect(water.imageKey).toBeNull();
    expect(withPhoto).toHaveLength(16);
    expect(put).toHaveBeenCalledTimes(16);
    for (const product of withPhoto) {
      expect(product.imageKey).toMatch(new RegExp(`^uploads/menu-images/${result.sampleRestaurant.id}/[a-f0-9-]{36}\\.jpg$`));
    }
    const [, body, contentType] = put.mock.calls[0]!;
    expect(contentType).toBe('image/jpeg');
    expect((body as Buffer).subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
  });
});
