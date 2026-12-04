import { Test, type TestingModule } from '@nestjs/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { getQueueToken } from '@nestjs/bullmq';
import { SchedulerService } from './scheduler.service.js';
import { SCHEDULER_QUEUE } from './scheduler.queue.js';

describe('SchedulerService', () => {
  let service: SchedulerService;
  let mockQueue: {
    upsertJobScheduler: ReturnType<typeof vi.fn>;
  };

  beforeEach(async () => {
    mockQueue = {
      upsertJobScheduler: vi.fn().mockResolvedValue({}),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SchedulerService,
        {
          provide: getQueueToken(SCHEDULER_QUEUE),
          useValue: mockQueue,
        },
      ],
    }).compile();

    service = module.get<SchedulerService>(SchedulerService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('should configure repeatable jobs on module init', async () => {
    await service.onModuleInit();
    expect(mockQueue.upsertJobScheduler).toHaveBeenCalledTimes(2);
  });
});
