import { Test, type TestingModule } from '@nestjs/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { ConfigService } from '@nestjs/config';
import { getQueueToken } from '@nestjs/bullmq';
import { EmailService } from './email.service.js';
import { AppLogger } from '../logger/app-logger.service.js';
import { SCHEDULER_QUEUE, SEND_EMAIL_JOB } from '../scheduler/scheduler.queue.js';
import { ENV_KEYS } from '../config/env.keys.js';

describe('EmailService', () => {
  let service: EmailService;
  let mockQueue: {
    add: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    mockQueue = {
      add: vi.fn().mockResolvedValue({ id: 'job-1' }),
    };

    const mockConfigService = {
      getOrThrow: vi.fn((key: string) => {
        switch (key) {
          case ENV_KEYS.EMAIL_HOST:
            return 'smtp.mailtrap.io';
          case ENV_KEYS.EMAIL_PORT:
            return '2525';
          case ENV_KEYS.EMAIL_USER:
            return 'user';
          case ENV_KEYS.EMAIL_PASSWORD:
            return 'pass';
          case ENV_KEYS.PRODUCT_NAME:
            return 'Test App';
          case ENV_KEYS.EMAIL_FROM:
            return 'noreply@balasuriya-software.com';
          default:
            return 'test';
        }
      }),
      get: vi.fn().mockReturnValue('test'),
    };

    const mockLogger = {
      info: vi.fn(),
      error: vi.fn(),
      warn: vi.fn(),
      debug: vi.fn(),
      log: vi.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        EmailService,
        { provide: ConfigService, useValue: mockConfigService },
        { provide: AppLogger, useValue: mockLogger },
        { provide: getQueueToken(SCHEDULER_QUEUE), useValue: mockQueue },
      ],
    }).compile();

    service = module.get<EmailService>(EmailService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should enqueue email job when scheduler queue is available', async () => {
    const message = {
      recipients: ['user@balasuriya-software.com'],
      subject: 'Welcome',
      html: '<p>Welcome</p>',
    };

    await service.send(message);

    expect(mockQueue.add).toHaveBeenCalledWith(
      SEND_EMAIL_JOB,
      message,
      expect.objectContaining({
        attempts: 3,
        backoff: { type: 'exponential', delay: 1000 },
        removeOnComplete: true,
      }),
    );
  });
});
