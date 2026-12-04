import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { EmailService } from './email.service.js';
import { MailCheckService } from './mail-check.service.js';
import { EmailPreviewController } from './email-preview.controller.js';
import { DevOnlyGuard } from '../common/dev-only.guard.js';
import { SCHEDULER_QUEUE } from '../scheduler/scheduler.queue.js';
import { getBullQueuePrefix } from '../config/redis.config.js';

@Module({
  imports: [
    BullModule.registerQueueAsync({
      name: SCHEDULER_QUEUE,
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        prefix: getBullQueuePrefix(configService, SCHEDULER_QUEUE),
      }),
    }),
  ],
  controllers: [EmailPreviewController],
  providers: [EmailService, MailCheckService, DevOnlyGuard],
  exports: [EmailService, MailCheckService],
})
export class EmailModule {}
