import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource } from 'typeorm';
import { ENV_KEYS } from '../config/env.keys.js';
import { CryptoService } from '../crypto/crypto.service.js';
import { UserEntity } from '../user-domain/user/entities/user.entity.js';
import { AccountStatus } from '../user-domain/user/enums/account-status.enum.js';
import { AuthProvider } from '../auth/enums/auth-provider.enum.js';
import { SeedOptions } from './seed-options.interface.js';
import { buildEmail, buildPassword } from './seed.utils.js';

@Injectable()
export class SeedService {
  private readonly logger = new Logger(SeedService.name);

  constructor(
    private readonly dataSource: DataSource,
    private readonly cryptoService: CryptoService,
    private readonly configService: ConfigService,
  ) {}

  private validateEnvironment(): void {
    const nodeEnv = this.configService?.get<string>(ENV_KEYS.NODE_ENV);
    if (nodeEnv === 'production' || process.env.NODE_ENV === 'production') {
      throw new Error(
        'FATAL: Seeding is blocked because NODE_ENV is set to production.',
      );
    }
  }

  async dropSchema(): Promise<void> {
    this.validateEnvironment();
    this.logger.log('Dropping existing database schema...');
    await this.dataSource.dropDatabase();
    this.logger.log('Re-creating the schema from migrations...');
    await this.dataSource.runMigrations();
  }

  async run(
    options: SeedOptions,
  ): Promise<{ adminUser: UserEntity; regularUser: UserEntity }> {
    this.validateEnvironment();
    this.logger.log(`Starting database seed in ${options.environment} environment...`);

    await this.dropSchema();

    return await this.dataSource.transaction(async (manager) => {
      this.logger.log('Seeding initial users...');
      const userRepo = manager.getRepository(UserEntity);

      // 1. Seed Admin User
      const adminUser = new UserEntity();
      adminUser.firstName = 'Admin';
      adminUser.lastName = 'User';
      adminUser.email = options.adminEmail;
      adminUser.passwordHash = await this.cryptoService.hash(options.adminPassword);
      adminUser.status = AccountStatus.Active;
      adminUser.authProvider = AuthProvider.Local;
      adminUser.resetTokenVersion = 1;
      adminUser.profilePicKey = null;

      await userRepo.save(adminUser);
      this.logger.log(`Admin user seeded: ${adminUser.email}`);

      // 2. Seed Regular User
      const regularEmail = buildEmail(options.environment, 'user');
      const regularPassword = buildPassword(options.environment, 'user');

      const regularUser = new UserEntity();
      regularUser.firstName = 'John';
      regularUser.lastName = 'Doe';
      regularUser.email = regularEmail;
      regularUser.passwordHash = await this.cryptoService.hash(regularPassword);
      regularUser.status = AccountStatus.Active;
      regularUser.authProvider = AuthProvider.Local;
      regularUser.resetTokenVersion = 1;
      regularUser.profilePicKey = null;

      await userRepo.save(regularUser);
      this.logger.log(`Regular user seeded: ${regularUser.email}`);

      this.logger.log('Database seeding completed successfully.');
      return { adminUser, regularUser };
    });
  }
}
