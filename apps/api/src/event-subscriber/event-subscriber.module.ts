import { Module } from '@nestjs/common';
import { SubscriberRegistrar } from './subscriber-registrar.js';
import { UserModule } from '../user-domain/user/user.module.js';

@Module({
  imports: [UserModule],
  providers: [SubscriberRegistrar],
})
export class EventSubscriberModule {}
