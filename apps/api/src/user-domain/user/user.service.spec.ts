import { Test, type TestingModule } from '@nestjs/testing';
import { vi } from 'vitest';
import { UserService } from './user.service.js';
import { getRepositoryToken } from '@nestjs/typeorm';
import { UserEntity } from './entities/user.entity.js';
import { CryptoService } from '../../crypto/crypto.service.js';
import { StorageService } from '../../storage/storage.service.js';
import { AccountStatus } from './enums/account-status.enum.js';

describe('UserService', () => {
  let service: UserService;
  let module: TestingModule;

  beforeEach(async () => {
    module = await Test.createTestingModule({
      providers: [
        UserService,
        { provide: getRepositoryToken(UserEntity), useValue: {} },
        {
          provide: CryptoService,
          useValue: {
            hash: async () => 'hashed_password',
            compare: async () => true,
          },
        },
        {
          provide: StorageService,
          useValue: {
            deleteFile: async () => {},
            generateSignedUrl: async () => 'http://test-signed-url',
          },
        },
      ],
    }).compile();

    service = module.get<UserService>(UserService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('findAll', () => {
    it('should query with filters and return paginated users', async () => {
      const mockQb = {
        andWhere: vi.fn().mockReturnThis(),
        skip: vi.fn().mockReturnThis(),
        take: vi.fn().mockReturnThis(),
        orderBy: vi.fn().mockReturnThis(),
        getManyAndCount: vi.fn().mockResolvedValue([[{ id: 'u1' }], 1]),
      };
      const repo = module.get(getRepositoryToken(UserEntity));
      repo.createQueryBuilder = vi.fn().mockReturnValue(mockQb);

      const result = await service.findAll({
        page: 1,
        limit: 10,
        status: AccountStatus.Active,
        emailSearch: 'test@example.com',
        firstNameSearch: 'John',
        lastNameSearch: 'Doe',
      });

      expect(repo.createQueryBuilder).toHaveBeenCalledWith('user');
      expect(mockQb.andWhere).toHaveBeenCalledWith('user.status = :status', {
        status: AccountStatus.Active,
      });
      expect(mockQb.andWhere).toHaveBeenCalledWith(
        'user.email ILIKE :emailSearch',
        { emailSearch: '%test@example.com%' },
      );
      expect(result.data).toHaveLength(1);
      expect(result.total).toBe(1);
    });
  });
});
