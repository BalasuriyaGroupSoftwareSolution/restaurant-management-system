import { Injectable, type OnModuleInit, Logger } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { CronExpression } from '@nestjs/schedule';
import {
  SCHEDULER_QUEUE,
  CLEANUP_EXPIRED_DATA_JOB,
  SCHEDULER_HEARTBEAT_JOB,
  SUBSCRIPTION_DAILY_CHECK_JOB,
  DATABASE_BACKUP_JOB,
  CUSTOMER_INTELLIGENCE_JOB,
  MARKETING_DISPATCH_JOB,
  MEAL_PLAN_RENEWAL_JOB,
} from './scheduler.queue.js';

/**
 * Registers the repeatable cron jobs of the API in the BullMQ scheduler queue.
 *
 * Registration happens on every application start through `upsertJobScheduler`,
 * so changing a schedule here takes effect on the next deploy and each job exists
 * once in Redis even with several API instances. All cron patterns run in UTC. Jobs
 * carry no data and keep failed runs (up to 1000); no retry option is set, so a
 * failed run is not retried before the next tick. `SchedulerProcessor` executes them.
 */
@Injectable()
export class SchedulerService implements OnModuleInit {
  private readonly logger = new Logger(SchedulerService.name);
  private readonly TIMEZONE = 'UTC';

  constructor(
    @InjectQueue(SCHEDULER_QUEUE) private readonly schedulerQueue: Queue,
  ) {}

  /**
   * NestJS lifecycle hook that runs on module initialization.
   * Triggers the setup of repeatable jobs; a Redis failure here fails startup.
   */
  async onModuleInit(): Promise<void> {
    await this.setupRepeatableJobs();
  }

  /**
   * Configures all repeatable jobs (Cron jobs) in the BullMQ queue.
   * Each job is registered with an upsert, ensuring that existing schedules are updated
   * if the configuration changes.
   */
  private async setupRepeatableJobs(): Promise<void> {
    this.logger.log('Setting up repeatable jobs...');

    // Job: Cleanup expired data (Daily at midnight)
    await this.schedulerQueue.upsertJobScheduler(
      CLEANUP_EXPIRED_DATA_JOB,
      {
        pattern: CronExpression.EVERY_DAY_AT_MIDNIGHT,
        tz: this.TIMEZONE,
      },
      {
        name: CLEANUP_EXPIRED_DATA_JOB,
        data: {},
        opts: {
          removeOnComplete: true,
          removeOnFail: 1000,
        },
      },
    );
    this.logger.log('Cleanup expired data job scheduled successfully.');

    // Job: Scheduler heartbeat (Every hour)
    await this.schedulerQueue.upsertJobScheduler(
      SCHEDULER_HEARTBEAT_JOB,
      {
        pattern: CronExpression.EVERY_HOUR,
        tz: this.TIMEZONE,
      },
      {
        name: SCHEDULER_HEARTBEAT_JOB,
        data: {},
        opts: {
          removeOnComplete: true,
          removeOnFail: 1000,
        },
      },
    );
    this.logger.log('Heartbeat monitor job scheduled successfully.');

    // Job: Subscription status check (daily at 00:30 Asia/Colombo, after restaurants close)
    await this.schedulerQueue.upsertJobScheduler(
      SUBSCRIPTION_DAILY_CHECK_JOB,
      {
        pattern: '30 0 * * *',
        tz: 'Asia/Colombo',
      },
      {
        name: SUBSCRIPTION_DAILY_CHECK_JOB,
        data: {},
        opts: {
          removeOnComplete: true,
          removeOnFail: 1000,
        },
      },
    );
    this.logger.log('Subscription daily check job scheduled successfully.');

    // Job: Automated daily cloud database + tax document backup (daily at 01:00 Asia/Colombo)
    await this.schedulerQueue.upsertJobScheduler(
      DATABASE_BACKUP_JOB,
      {
        pattern: '0 1 * * *',
        tz: 'Asia/Colombo',
      },
      {
        name: DATABASE_BACKUP_JOB,
        data: {},
        opts: {
          removeOnComplete: true,
          removeOnFail: 1000,
        },
      },
    );
    this.logger.log('Automated cloud backup job scheduled successfully.');

    // Job: Customer figures and groups (daily at 02:00 Asia/Colombo)
    await this.schedulerQueue.upsertJobScheduler(
      CUSTOMER_INTELLIGENCE_JOB,
      {
        pattern: '0 2 * * *',
        tz: 'Asia/Colombo',
      },
      {
        name: CUSTOMER_INTELLIGENCE_JOB,
        data: {},
        opts: {
          removeOnComplete: true,
          removeOnFail: 1000,
        },
      },
    );
    this.logger.log('Customer intelligence job scheduled successfully.');

    // Job: Marketing sends and automations (every 10 minutes)
    await this.schedulerQueue.upsertJobScheduler(
      MARKETING_DISPATCH_JOB,
      {
        pattern: '*/10 * * * *',
        tz: this.TIMEZONE,
      },
      {
        name: MARKETING_DISPATCH_JOB,
        data: {},
        opts: {
          removeOnComplete: true,
          removeOnFail: 1000,
        },
      },
    );
    this.logger.log('Marketing dispatch job scheduled successfully.');

    // Job: Meal plan renewals (hourly)
    await this.schedulerQueue.upsertJobScheduler(
      MEAL_PLAN_RENEWAL_JOB,
      { pattern: '20 * * * *', tz: this.TIMEZONE },
      { name: MEAL_PLAN_RENEWAL_JOB, data: {}, opts: { removeOnComplete: true, removeOnFail: 1000 } },
    );

    // 3) Add the relevant job name to the scheduler's queue as above (using upsertJobScheduler)
    // [Find 2) step in scheduler.processor.ts]
  }
}
