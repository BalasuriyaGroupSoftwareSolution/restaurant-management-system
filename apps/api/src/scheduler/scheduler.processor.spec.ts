import { Test, type TestingModule } from '@nestjs/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { Job } from 'bullmq';
import { SchedulerProcessor } from './scheduler.processor.js';
import {
  SEND_EMAIL_JOB,
  CLEANUP_EXPIRED_DATA_JOB,
  SCHEDULER_HEARTBEAT_JOB,
} from './scheduler.queue.js';
import { EmailService } from '../email/email.service.js';
import type { EmailMessage } from '../email/interfaces/email-message.interface.js';

describe('SchedulerProcessor', () => {
  let processor: SchedulerProcessor;
  let mockEmailService: {
    sendDirect: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    mockEmailService = {
      sendDirect: vi.fn().mockResolvedValue(undefined),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SchedulerProcessor,
        { provide: EmailService, useValue: mockEmailService },
      ],
    }).compile();

    processor = module.get<SchedulerProcessor>(SchedulerProcessor);
  });

  it('should be defined', () => {
    expect(processor).toBeDefined();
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
