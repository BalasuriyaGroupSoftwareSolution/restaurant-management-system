import type { CacheModuleOptions } from '@nestjs/cache-manager';
import type { ThrottlerModuleOptions } from '@nestjs/throttler';
import type { ConfigService } from '@nestjs/config';
import type { ConnectionOptions as BullConnectionOptions } from 'bullmq';
import KeyvRedis from '@keyv/redis';
import { Keyv } from 'keyv';
import { ThrottlerStorageRedisService } from '@nest-lab/throttler-storage-redis';
import { Redis } from 'ioredis';
import { ENV_KEYS } from './env.keys.js';

export function getRedisUrl(configService: ConfigService): string {
  const host = configService.get<string>(ENV_KEYS.REDIS_HOST, 'localhost');
  const port = configService.get<string>(ENV_KEYS.REDIS_PORT, '6379');
  const password = configService.get<string>(ENV_KEYS.REDIS_PASSWORD);

  if (password) {
    return `redis://default:${encodeURIComponent(password)}@${host}:${port}`;
  }

  return `redis://${host}:${port}`;
}

export function createCacheConfig(configService: ConfigService): CacheModuleOptions {
  const host = configService.get<string>(ENV_KEYS.REDIS_HOST);
  const isTest = configService.get<string>(ENV_KEYS.NODE_ENV) === 'test';

  if (!host || isTest) {
    return { ttl: 60000 };
  }

  const redisUrl = getRedisUrl(configService);
  // cache-manager 7 needs a Keyv instance: given the bare KeyvRedis store, set()
  // reports success but nothing is saved (sessions vanished, refresh always failed).
  const store = new Keyv({ store: new KeyvRedis(redisUrl, { connectionTimeout: 5000 }) });

  return {
    stores: [store],
    ttl: 60000,
  };
}

export function createThrottlerConfig(configService: ConfigService): ThrottlerModuleOptions {
  const host = configService.get<string>(ENV_KEYS.REDIS_HOST);
  const isTest = configService.get<string>(ENV_KEYS.NODE_ENV) === 'test';

  if (!host || isTest) {
    return [
      {
        ttl: 60000,
        limit: 10,
      },
    ];
  }

  const port = Number(configService.get<string>(ENV_KEYS.REDIS_PORT, '6379'));
  const password = configService.get<string>(ENV_KEYS.REDIS_PASSWORD);

  const redis = new Redis({
    host,
    port,
    ...(password && { password }),
    lazyConnect: true,
    maxRetriesPerRequest: 3,
    enableReadyCheck: true,
  });

  return {
    throttlers: [
      {
        ttl: 60000,
        limit: 10,
      },
    ],
    storage: new ThrottlerStorageRedisService(redis),
  };
}

export function createBullmqConnection(configService: ConfigService): BullConnectionOptions {
  const host = configService.get<string>(ENV_KEYS.REDIS_HOST, 'localhost');
  const port = Number(configService.get<string>(ENV_KEYS.REDIS_PORT, '6379'));
  const password = configService.get<string>(ENV_KEYS.REDIS_PASSWORD);

  return {
    host,
    port,
    ...(password && { password }),
    maxRetriesPerRequest: null,
  };
}

export function getBullQueuePrefix(
  configService: ConfigService,
  queueName: string,
): string | undefined {
  const isK8s = configService.get<string>(ENV_KEYS.KUBERNETES_ENABLED) === 'true';
  return isK8s ? `{${queueName}}` : undefined;
}
