import { Processor, WorkerHost } from '@nestjs/bullmq';
import type { Job } from 'bullmq';
import { Logger } from '@nestjs/common';
import { EmailService } from '../email/email.service.js';
import type { EmailMessage } from '../email/interfaces/email-message.interface.js';
import {
  SCHEDULER_QUEUE,
  SEND_EMAIL_JOB,
  CLEANUP_EXPIRED_DATA_JOB,
  SCHEDULER_HEARTBEAT_JOB,
  SUBSCRIPTION_DAILY_CHECK_JOB,
  DATABASE_BACKUP_JOB,
  CUSTOMER_INTELLIGENCE_JOB,
  MARKETING_DISPATCH_JOB,
  MEAL_PLAN_RENEWAL_JOB,
} from './scheduler.queue.js';
import { MealPlansService } from '../meal-plans/meal-plans.service.js';
import { MarketingService } from '../marketing/marketing.service.js';
import { CustomerIntelligenceService } from '../customers/customer-intelligence.service.js';
import { RecommendationsService } from '../promotions/recommendations.service.js';
import { LoyaltyService } from '../loyalty/loyalty.service.js';
import { LifecycleService } from '../platform/lifecycle.service.js';
import { BackupService } from '../platform/backup.service.js';

/**
 * Worker class that processes jobs from the scheduler queue.
 * It routes each job to its corresponding handler method or domain service.
 *
 * Handlers are thin: the business logic lives in domain services.
 * See `SchedulerService` for when each job runs.
 */
@Processor(SCHEDULER_QUEUE)
export class SchedulerProcessor extends WorkerHost {
  private readonly logger = new Logger(SchedulerProcessor.name);

  constructor(
    private readonly emailService: EmailService,
    private readonly lifecycle: LifecycleService,
    private readonly backups: BackupService,
    private readonly customers: CustomerIntelligenceService,
    private readonly recommendations: RecommendationsService,
    private readonly loyalty: LoyaltyService,
    private readonly marketing: MarketingService,
    private readonly mealPlans: MealPlansService,
  ) {
    super();
  }

  /**
   * Main entry point for processing jobs from the queue.
   *
   * Dispatches on `job.name`. An unknown name is logged as a warning and the job
   * still counts as completed. Any error is logged and rethrown so BullMQ marks the
   * job failed.
   *
   * @param job - The BullMQ job being processed.
   * @throws Error whatever the handler threw, after logging.
   */
  async process(job: Job): Promise<void> {
    const startTime = Date.now();
    this.logger.log(`Job started: ${job.name} (id: ${job.id})`);

    try {
      // 2) Add job name switch case here [Find 1) step in scheduler.queue.ts]
      // Then define the relevant job handler method
      switch (job.name) {
        case SEND_EMAIL_JOB:
          await this.emailService.sendDirect(job.data as EmailMessage);
          break;
        case CLEANUP_EXPIRED_DATA_JOB:
          await this.handleCleanupExpiredData();
          break;
        case SCHEDULER_HEARTBEAT_JOB:
          await this.handleHeartbeat();
          break;
        case SUBSCRIPTION_DAILY_CHECK_JOB:
          await this.lifecycle.runDailyCheck();
          break;
        case DATABASE_BACKUP_JOB:
          await this.backups.runScheduledBackup();
          break;
        case CUSTOMER_INTELLIGENCE_JOB: {
          const done = await this.customers.refreshAll();
          this.logger.log(`Customer figures refreshed: ${done.customers} customers in ${done.tenants} tenants`);
          // Loyalty tiers follow the last 365 days of spending.
          await this.loyalty.refreshAllTiers();
          // Then points older than each restaurant's expiry setting expire (oldest first).
          const expired = await this.loyalty.expireAll();
          if (expired) this.logger.log(`Loyalty points expired: ${expired}`);
          // Then offer suggestions from the fresh figures; managers approve them in the back office.
          const suggested = await this.recommendations.generateAll();
          this.logger.log(`New offer suggestions: ${suggested}`);
          break;
        }
        case MARKETING_DISPATCH_JOB: {
          const r = await this.marketing.dispatchDue();
          if (r.campaigns || r.automations) this.logger.log(`Marketing: ${r.campaigns} campaigns sent, ${r.automations} automations run`);
          break;
        }
        case MEAL_PLAN_RENEWAL_JOB: {
          const r = await this.mealPlans.renewDue();
          if (r.renewed || r.skipped) this.logger.log(`Meal plans: ${r.renewed} renewals set up, ${r.skipped} skipped (plan no longer sold)`);
          break;
        }
        default:
          this.logger.warn(`Unknown job name: ${job.name}`);
      }

      const duration = Date.now() - startTime;
      this.logger.log(`Job completed: ${job.name} in ${duration}ms`);
    } catch (error) {
      const err = error as Error;
      this.logger.error(
        `Critical error executing job ${job.name}: ${err?.message}`,
        err?.stack,
      );
      throw error;
    }
  }

  private async handleCleanupExpiredData(): Promise<void> {
    this.logger.log('Executing daily cleanup of expired data...');
  }

  private async handleHeartbeat(): Promise<void> {
    this.logger.log('Scheduler heartbeat tick executed successfully.');
  }
}
