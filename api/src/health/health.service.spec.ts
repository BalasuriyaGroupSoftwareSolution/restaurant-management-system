import { describe, it, expect, beforeEach, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import { HealthIndicatorService } from '@nestjs/terminus';
import type { S3Client } from '@aws-sdk/client-s3';
import type { Redis } from 'ioredis';
import { HealthService } from './health.service.js';

describe('HealthService', () => {
  let service: HealthService;
  let mockRedis: Redis;
  let mockS3: S3Client;
  let mockConfigService: ConfigService;
  let healthIndicatorService: HealthIndicatorService;

  beforeEach(() => {
    mockRedis = {
      ping: vi.fn(),
    } as unknown as Redis;

    mockS3 = {
      send: vi.fn(),
    } as unknown as S3Client;

    mockConfigService = {
      getOrThrow: vi.fn().mockReturnValue('test-bucket'),
    } as unknown as ConfigService;

    healthIndicatorService = new HealthIndicatorService();

    service = new HealthService(
      mockRedis,
      mockS3,
      mockConfigService,
      healthIndicatorService,
    );
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  describe('checkRedis', () => {
    it('should report redis up when ping succeeds', async () => {
      vi.mocked(mockRedis.ping).mockResolvedValueOnce('PONG');

      const result = await service.checkRedis();
      expect(result).toEqual({ redis: { status: 'up' } });
      expect(mockRedis.ping).toHaveBeenCalledTimes(1);
    });

    it('should report redis down when ping fails', async () => {
      vi.mocked(mockRedis.ping).mockRejectedValueOnce(new Error('Connection refused'));

      const result = await service.checkRedis();
      expect(result).toEqual({ redis: { status: 'down' } });
    });
  });

  describe('checkS3', () => {
    it('should report s3 up when HeadBucketCommand succeeds', async () => {
      vi.mocked(mockS3.send).mockResolvedValueOnce({} as never);

      const result = await service.checkS3();
      expect(result).toEqual({ s3: { status: 'up' } });
      expect(mockS3.send).toHaveBeenCalledTimes(1);
    });

    it('should report s3 down when HeadBucketCommand fails', async () => {
      vi.mocked(mockS3.send).mockRejectedValueOnce(new Error('Bucket not found'));

      const result = await service.checkS3();
      expect(result).toEqual({ s3: { status: 'down' } });
    });
  });
});

