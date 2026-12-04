import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { UserEntitySubscriber } from '../user-domain/user/subscriber/user-entity.subscriber.js';

@Injectable()
export class SubscriberRegistrar implements OnApplicationBootstrap {
  constructor(
    private readonly dataSource: DataSource,
    private readonly userEntitySubscriber: UserEntitySubscriber,
  ) {}

  onApplicationBootstrap(): void {
    this.dataSource.subscribers.push(this.userEntitySubscriber);
  }
}
