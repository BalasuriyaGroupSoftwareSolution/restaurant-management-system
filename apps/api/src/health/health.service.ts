import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  type HealthIndicatorResult,
  HealthIndicatorService,
} from '@nestjs/terminus';
import { ListObjectsV2Command, S3Client } from '@aws-sdk/client-s3';
import type { Redis } from 'ioredis';
import { ENV_KEYS } from '../config/env.keys.js';

@Injectable()
export class HealthService {
  constructor(
    @Inject('REDIS_CLIENT') private readonly redis: Redis,
    @Inject('S3_CLIENT') private readonly s3: S3Client,
    private readonly configService: ConfigService,
    private readonly healthIndicatorService: HealthIndicatorService,
  ) {}

  async checkRedis(): Promise<HealthIndicatorResult> {
    const indicator = this.healthIndicatorService.check('redis');
    try {
      await this.redis.ping();
      return indicator.up();
    } catch {
      return indicator.down();
    }
  }

  async checkS3(): Promise<HealthIndicatorResult> {
    const indicator = this.healthIndicatorService.check('s3');
    try {
      await this.s3.send(
        // Listing works with a key that may only use the objects of one bucket.
        new ListObjectsV2Command({
          MaxKeys: 1,
          Bucket: this.configService.getOrThrow<string>(
            ENV_KEYS.AWS_BUCKET_NAME,
          ),
        }),
      );
      return indicator.up();
    } catch {
      return indicator.down();
    }
  }
}

