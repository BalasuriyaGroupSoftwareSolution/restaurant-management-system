import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UserService } from './user.service.js';
import { UserController } from './user.controller.js';
import { UserEntity } from './entities/user.entity.js';

import { StorageModule } from '../../storage/storage.module.js';
import { UserEntitySubscriber } from './subscriber/user-entity.subscriber.js';

@Module({
  imports: [TypeOrmModule.forFeature([UserEntity]), StorageModule],
  controllers: [UserController],
  providers: [UserService, UserEntitySubscriber],
  exports: [UserService, UserEntitySubscriber],
})
export class UserModule {}
