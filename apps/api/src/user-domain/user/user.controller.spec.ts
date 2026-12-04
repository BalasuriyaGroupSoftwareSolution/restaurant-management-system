import { Test, type TestingModule } from '@nestjs/testing';
import { UserController } from './user.controller.js';
import { UserService } from './user.service.js';
import { getRepositoryToken } from '@nestjs/typeorm';
import { UserEntity } from './entities/user.entity.js';
import { CryptoService } from '../../crypto/crypto.service.js';
import { StorageService } from '../../storage/storage.service.js';

describe('UserController', () => {
  let controller: UserController;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [UserController],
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
            deleteFile: async () => undefined,
            generateSignedUrl: async () => 'http://localhost/file',
            getMulterS3Options: () => ({ storage: {} }),
          },
        },
      ],
    }).compile();

    controller = module.get<UserController>(UserController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });
});
