import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { User } from './interfaces/user.interface.js';
import { AccountStatus } from './enums/account-status.enum.js';
import { AuthProvider, type OAuthProvider } from '../../auth/enums/auth-provider.enum.js';
import type { CreateUserDto } from './dto/create-user.dto.js';
import type { UpdateUserDto } from './dto/update-user.dto.js';
import { CryptoService } from '../../crypto/crypto.service.js';
import { StorageService } from '../../storage/storage.service.js';
import { UserEntity } from './entities/user.entity.js';
import { paginate } from '../../common/pagination/paginate.util.js';
import type { PaginatedResponse } from '../../common/interfaces/pagination.interface.js';
import { SortOrder } from '../../common/enums/sort-order.enum.js';
import type { FindUsersDto } from './dto/find-users.dto.js';

@Injectable()
export class UserService {
  constructor(
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    private readonly cryptoService: CryptoService,
    private readonly storageService: StorageService,
  ) {}

  async create(dto: CreateUserDto): Promise<User> {
    const passwordHash = await this.cryptoService.hash(dto.password);

    const user = this.userRepository.create({
      email: dto.email.toLowerCase().trim(),
      passwordHash,
      status: AccountStatus.Pending,
      refreshTokenHash: null,
      resetTokenVersion: 1,
      firstName: dto.firstName,
      lastName: dto.lastName,
      passwordLastUpdated: new Date(),
    });

    return this.userRepository.save(user);
  }

  async findAll(query?: FindUsersDto): Promise<PaginatedResponse<User>> {
    const qb = this.userRepository.createQueryBuilder('user');

    if (query?.status) {
      qb.andWhere('user.status = :status', { status: query.status });
    }

    if (query?.emailSearch) {
      qb.andWhere('user.email ILIKE :emailSearch', {
        emailSearch: `%${query.emailSearch.trim()}%`,
      });
    }

    if (query?.firstNameSearch) {
      qb.andWhere('user.firstName ILIKE :firstNameSearch', {
        firstNameSearch: `%${query.firstNameSearch.trim()}%`,
      });
    }

    if (query?.lastNameSearch) {
      qb.andWhere('user.lastName ILIKE :lastNameSearch', {
        lastNameSearch: `%${query.lastNameSearch.trim()}%`,
      });
    }

    if (query?.search) {
      const term = `%${query.search.trim()}%`;
      qb.andWhere(
        '(user.firstName ILIKE :term OR user.lastName ILIKE :term OR user.email ILIKE :term)',
        { term },
      );
    }

    return paginate(qb, query, { sortBy: 'createdAt', sortOrder: SortOrder.DESC });
  }

  async findByEmail(email: string): Promise<User | null> {
    return this.userRepository.findOneBy({ email: email.toLowerCase().trim() });
  }

  async findOrCreateOAuthUser(data: {
    provider: OAuthProvider;
    providerId: string;
    email: string;
    firstName: string;
    lastName: string;
  }): Promise<UserEntity> {
    const normalizedEmail = data.email.toLowerCase().trim();

    const whereConditions = [
      ...(data.provider === AuthProvider.Google ? [{ googleId: data.providerId }] : []),
      ...(data.provider === AuthProvider.Facebook ? [{ facebookId: data.providerId }] : []),
      ...(data.provider === AuthProvider.GitHub ? [{ githubId: data.providerId }] : []),
      { email: normalizedEmail },
    ];

    let user = await this.userRepository.findOne({
      where: whereConditions,
    });

    if (user) {
      let updated = false;
      if (data.provider === AuthProvider.Google && !user.googleId) {
        user.googleId = data.providerId;
        updated = true;
      } else if (data.provider === AuthProvider.Facebook && !user.facebookId) {
        user.facebookId = data.providerId;
        updated = true;
      } else if (data.provider === AuthProvider.GitHub && !user.githubId) {
        user.githubId = data.providerId;
        updated = true;
      }

      if (user.status === AccountStatus.Pending) {
        user.status = AccountStatus.Active;
        updated = true;
      }

      if (updated) {
        user = await this.userRepository.save(user);
      }

      return user;
    }

    const newUser = this.userRepository.create({
      email: normalizedEmail,
      firstName: data.firstName || '',
      lastName: data.lastName || '',
      passwordHash: null,
      status: AccountStatus.Active,
      authProvider: data.provider,
      googleId: data.provider === AuthProvider.Google ? data.providerId : null,
      facebookId: data.provider === AuthProvider.Facebook ? data.providerId : null,
      githubId: data.provider === AuthProvider.GitHub ? data.providerId : null,
      refreshTokenHash: null,
      resetTokenVersion: 1,
      passwordLastUpdated: null,
    });

    return this.userRepository.save(newUser);
  }

  async findOne(id: string): Promise<User | null> {
    return this.userRepository.findOneBy({ id });
  }

  async updateRefreshTokenHash(userId: string, hash: string | null): Promise<void> {
    await this.userRepository.update({ id: userId }, { refreshTokenHash: hash });
  }

  async rotateRefreshTokenHash(
    userId: string,
    oldHash: string,
    newHash: string,
  ): Promise<boolean> {
    const result = await this.userRepository.update(
      { id: userId, refreshTokenHash: oldHash },
      { refreshTokenHash: newHash },
    );
    return (result.affected ?? 0) > 0;
  }

  async update(
    userId: string,
    updateData: UpdateUserDto | Partial<User>,
    profilePic?: Express.MulterS3.File,
  ): Promise<User> {
    const user = await this.userRepository.findOneBy({ id: userId });
    if (!user) {
      throw new NotFoundException(`User with ID ${userId} not found`);
    }

    const dto = updateData as UpdateUserDto;

    if (user.profilePicKey && (profilePic || dto.profilePic === null)) {
      await this.storageService.deleteFile(user.profilePicKey);
    }

    if (profilePic) {
      user.profilePicKey = profilePic.key;
    } else if (dto.profilePic === null) {
      user.profilePicKey = null;
    }
    delete dto.profilePic;

    Object.assign(user, updateData);
    const savedUser = await this.userRepository.save(user);
    if (savedUser.profilePicKey) {
      savedUser.profilePicUrl = await this.storageService.generateSignedUrl(
        savedUser.profilePicKey,
      );
    } else {
      savedUser.profilePicUrl = undefined;
    }
    return savedUser;
  }

  async remove(id: string): Promise<boolean> {
    const result = await this.userRepository.delete({ id });
    return (result.affected ?? 0) > 0;
  }
}
