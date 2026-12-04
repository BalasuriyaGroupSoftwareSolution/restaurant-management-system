import { describe, it, expect, beforeEach, vi } from 'vitest';
import type {
  DiskHealthIndicator,
  HealthCheckService,
  MemoryHealthIndicator,
  TypeOrmHealthIndicator,
} from '@nestjs/terminus';
import { HealthController } from './health.controller.js';
import type { HealthService } from './health.service.js';

describe('HealthController', () => {
  let controller: HealthController;
  let mockTypeOrmHealthIndicator: TypeOrmHealthIndicator;
  let mockHealthCheckService: HealthCheckService;
  let mockMemoryHealthIndicator: MemoryHealthIndicator;
  let mockDiskHealthIndicator: DiskHealthIndicator;
  let mockHealthService: HealthService;

  beforeEach(() => {
    mockHealthCheckService = {
      check: vi.fn().mockImplementation((checks: Array<() => unknown>) => {
        return Promise.all(checks.map((check) => check()));
      }),
    } as unknown as HealthCheckService;

    mockTypeOrmHealthIndicator = {
      pingCheck: vi.fn().mockResolvedValue({ database: { status: 'up' } }),
    } as unknown as TypeOrmHealthIndicator;

    mockMemoryHealthIndicator = {
      checkHeap: vi.fn().mockResolvedValue({ memory_heap: { status: 'up' } }),
    } as unknown as MemoryHealthIndicator;

    mockDiskHealthIndicator = {
      checkStorage: vi.fn().mockResolvedValue({ storage: { status: 'up' } }),
    } as unknown as DiskHealthIndicator;

    mockHealthService = {
      checkRedis: vi.fn().mockResolvedValue({ redis: { status: 'up' } }),
      checkS3: vi.fn().mockResolvedValue({ s3: { status: 'up' } }),
    } as unknown as HealthService;

    controller = new HealthController(
      mockTypeOrmHealthIndicator,
      mockHealthCheckService,
      mockMemoryHealthIndicator,
      mockDiskHealthIndicator,
      mockHealthService,
    );
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('should run all health indicators and return overall check status', async () => {
    const result = await controller.check();

    expect(mockHealthCheckService.check).toHaveBeenCalledTimes(1);
    expect(result).toBeDefined();
    expect(result).toEqual([
      { database: { status: 'up' } },
      { memory_heap: { status: 'up' } },
      { storage: { status: 'up' } },
      { redis: { status: 'up' } },
      { s3: { status: 'up' } },
    ]);
  });
});
