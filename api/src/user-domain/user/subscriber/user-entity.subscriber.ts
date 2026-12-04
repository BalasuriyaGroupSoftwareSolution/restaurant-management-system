import { type EntitySubscriberInterface, EventSubscriber } from 'typeorm';
import { Injectable } from '@nestjs/common';
import { UserEntity } from '../entities/user.entity.js';
import { StorageService } from '../../../storage/storage.service.js';

@Injectable()
@EventSubscriber()
export class UserEntitySubscriber
  implements EntitySubscriberInterface<UserEntity>
{
  constructor(private readonly storageService: StorageService) {}

  listenTo() {
    return UserEntity;
  }

  async afterLoad(entity: UserEntity): Promise<void> {
    if (entity.profilePicKey) {
      entity.profilePicUrl = await this.storageService.generateSignedUrl(
        entity.profilePicKey,
      );
    }
  }
}
