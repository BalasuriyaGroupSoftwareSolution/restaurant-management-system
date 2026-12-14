import { Module } from '@nestjs/common';
import { BullModule } from '@nestjs/bullmq';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { SchedulerService } from './scheduler.service.js';
import { SchedulerProcessor } from './scheduler.processor.js';
import { SCHEDULER_QUEUE } from './scheduler.queue.js';
import { getBullQueuePrefix } from '../config/redis.config.js';
import { EmailModule } from '../email/email.module.js';
import { PlatformModule } from '../platform/platform.module.js';
import { CustomersModule } from '../customers/customers.module.js';
import { PromotionsModule } from '../promotions/promotions.module.js';
import { LoyaltyModule } from '../loyalty/loyalty.module.js';
import { MarketingModule } from '../marketing/marketing.module.js';
import { MealPlansModule } from '../meal-plans/meal-plans.module.js';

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
    EmailModule,
    PlatformModule,
    CustomersModule,
    PromotionsModule,
    LoyaltyModule,
    MarketingModule,
    MealPlansModule,
  ],
  providers: [SchedulerService, SchedulerProcessor],
  exports: [SchedulerService],
})
export class SchedulerModule {}
