import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule } from '@nestjs/config';
import { SeedService } from './seed.service.js';
import { UserEntity } from '../user-domain/user/entities/user.entity.js';
import { CryptoModule } from '../crypto/crypto.module.js';
import { MenuImageModule } from '../catalog/images/menu-image.module.js';

@Module({
  imports: [
    TypeOrmModule.forFeature([UserEntity]),
    CryptoModule,
    ConfigModule,
    MenuImageModule,
  ],
  providers: [SeedService],
  exports: [SeedService],
})
export class SeedModule {}
