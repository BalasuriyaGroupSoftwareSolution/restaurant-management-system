import { Test, type TestingModule } from '@nestjs/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { Job } from 'bullmq';
import { SchedulerProcessor } from './scheduler.processor.js';
import {
  SEND_EMAIL_JOB,
  CLEANUP_EXPIRED_DATA_JOB,
  SCHEDULER_HEARTBEAT_JOB,
  SUBSCRIPTION_DAILY_CHECK_JOB,
  DATABASE_BACKUP_JOB,
  CUSTOMER_INTELLIGENCE_JOB,
} from './scheduler.queue.js';
import { CustomerIntelligenceService } from '../customers/customer-intelligence.service.js';
import { RecommendationsService } from '../promotions/recommendations.service.js';
import { LoyaltyService } from '../loyalty/loyalty.service.js';
import { EmailService } from '../email/email.service.js';
import { LifecycleService } from '../platform/lifecycle.service.js';
import { BackupService } from '../platform/backup.service.js';
import type { EmailMessage } from '../email/interfaces/email-message.interface.js';
import { MarketingService } from '../marketing/marketing.service.js';
import { MealPlansService } from '../meal-plans/meal-plans.service.js';

describe('SchedulerProcessor', () => {
  let processor: SchedulerProcessor;
  let mockEmailService: {
    sendDirect: ReturnType<typeof vi.fn>;
  };
  let mockLifecycle: { runDailyCheck: ReturnType<typeof vi.fn> };
  let mockBackups: { runScheduledBackup: ReturnType<typeof vi.fn> };
  let mockCustomers: { refreshAll: ReturnType<typeof vi.fn> };
  let mockRecommendations: { generateAll: ReturnType<typeof vi.fn> };
  let mockMarketing: { dispatchDue: ReturnType<typeof vi.fn> };
  let mockMealPlans: { renewDue: ReturnType<typeof vi.fn> };

  beforeEach(async () => {
    mockEmailService = {
      sendDirect: vi.fn().mockResolvedValue(undefined),
    };
    mockLifecycle = { runDailyCheck: vi.fn().mockResolvedValue({ checked: 0, changes: [], reminders: [] }) };
    mockBackups = { runScheduledBackup: vi.fn().mockResolvedValue(null) };
    mockCustomers = { refreshAll: vi.fn().mockResolvedValue({ tenants: 1, customers: 3 }) };
    mockRecommendations = { generateAll: vi.fn().mockResolvedValue(2) };
    mockMarketing = { dispatchDue: vi.fn().mockResolvedValue({ campaigns: 1, automations: 0 }) };
    mockMealPlans = { renewDue: vi.fn().mockResolvedValue({ renewed: 1, skipped: 0 }) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SchedulerProcessor,
        { provide: EmailService, useValue: mockEmailService },
        { provide: LifecycleService, useValue: mockLifecycle },
        { provide: BackupService, useValue: mockBackups },
        { provide: CustomerIntelligenceService, useValue: mockCustomers },
        { provide: RecommendationsService, useValue: mockRecommendations },
        { provide: LoyaltyService, useValue: { refreshAllTiers: vi.fn().mockResolvedValue(undefined), expireAll: vi.fn().mockResolvedValue(0) } },
        { provide: MarketingService, useValue: mockMarketing },
        { provide: MealPlansService, useValue: mockMealPlans },
      ],
    }).compile();

    processor = module.get<SchedulerProcessor>(SchedulerProcessor);
  });

  it('should be defined', () => {
    expect(processor).toBeDefined();
  });

  it('runs the subscription daily check', async () => {
    await processor.process({ name: SUBSCRIPTION_DAILY_CHECK_JOB, id: '9', data: {} } as Job);
    expect(mockLifecycle.runDailyCheck).toHaveBeenCalledTimes(1);
  });

  it('refreshes customer figures and groups every night, then makes offer suggestions', async () => {
    await processor.process({ name: CUSTOMER_INTELLIGENCE_JOB, id: '11', data: {} } as Job);
    expect(mockCustomers.refreshAll).toHaveBeenCalledTimes(1);
    expect(mockRecommendations.generateAll).toHaveBeenCalledTimes(1);
  });

  it('sends due campaigns and runs automations', async () => {
    await processor.process({ name: 'marketing-dispatch-job', data: {} } as Job);
    expect(mockMarketing.dispatchDue).toHaveBeenCalledTimes(1);
  });

  it('sets up meal plan renewals', async () => {
    await processor.process({ name: 'meal-plan-renewal-job', data: {} } as Job);
    expect(mockMealPlans.renewDue).toHaveBeenCalledTimes(1);
  });

  it('runs the automated cloud backup job', async () => {
    await processor.process({ name: DATABASE_BACKUP_JOB, id: '10', data: {} } as Job);
    expect(mockBackups.runScheduledBackup).toHaveBeenCalledTimes(1);
  });

  it('should process send-email job by calling emailService.sendDirect', async () => {
    const message: EmailMessage = {
      recipients: ['recipient@balasuriya-software.com'],
      subject: 'Security Alert',
      text: 'Notice',
      html: '<p>Notice</p>',
    };

    const job = {
      id: 'email-1',
      name: SEND_EMAIL_JOB,
      data: message,
    } as Job;

    await processor.process(job);

    expect(mockEmailService.sendDirect).toHaveBeenCalledWith(message);
  });

  it('should process cleanup expired data job', async () => {
    const job = {
      id: 'job-1',
      name: CLEANUP_EXPIRED_DATA_JOB,
      data: {},
    } as Job;

    await expect(processor.process(job)).resolves.toBeUndefined();
  });

  it('should process heartbeat job', async () => {
    const job = {
      id: 'job-2',
      name: SCHEDULER_HEARTBEAT_JOB,
      data: {},
    } as Job;

    await expect(processor.process(job)).resolves.toBeUndefined();
  });

  it('should handle unknown job gracefully', async () => {
    const job = {
      id: 'job-3',
      name: 'nonexistent-job',
      data: {},
    } as Job;

    await expect(processor.process(job)).resolves.toBeUndefined();
  });
});
