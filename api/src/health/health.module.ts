import { Module } from '@nestjs/common';
import { TerminusModule } from '@nestjs/terminus';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Redis } from 'ioredis';
import { S3Client } from '@aws-sdk/client-s3';
import { HealthController } from './health.controller.js';
import { HealthService } from './health.service.js';
import { ENV_KEYS } from '../config/env.keys.js';

@Module({
  imports: [TerminusModule, ConfigModule],
  controllers: [HealthController],
  providers: [
    HealthService,
    {
      provide: 'REDIS_CLIENT',
      useFactory: (configService: ConfigService) => {
        const host = configService.get<string>(ENV_KEYS.REDIS_HOST, 'localhost');
        const port = Number(configService.get<string>(ENV_KEYS.REDIS_PORT, '6379'));
        const password = configService.get<string>(ENV_KEYS.REDIS_PASSWORD);

        return new Redis({
          host,
          port,
          ...(password && { password }),
          lazyConnect: true,
          maxRetriesPerRequest: 1,
          enableReadyCheck: true,
        });
      },
      inject: [ConfigService],
    },
    {
      provide: 'S3_CLIENT',
      useFactory: (configService: ConfigService) =>
        new S3Client({
          region: configService.getOrThrow<string>(ENV_KEYS.AWS_REGION),
          credentials: {
            accessKeyId: configService.getOrThrow<string>(ENV_KEYS.AWS_ACCESS_KEY),
            secretAccessKey: configService.getOrThrow<string>(ENV_KEYS.AWS_SECRET_KEY),
          },
          endpoint: configService.get<string>(ENV_KEYS.AWS_ENDPOINT) || undefined,
          forcePathStyle: configService.get<string>(ENV_KEYS.AWS_FORCE_PATH_STYLE) === 'true',
        }),
      inject: [ConfigService],
    },
  ],
  exports: [HealthService],
})
export class HealthModule {}

