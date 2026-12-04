import { Module, type NestModule, type MiddlewareConsumer } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BullModule } from '@nestjs/bullmq';
import { ScheduleModule } from '@nestjs/schedule';
import { ENV_KEYS } from './config/env.keys.js';
import { createBullmqConnection } from './config/redis.config.js';
import { UserEntity } from './user-domain/user/entities/user.entity.js';
import { MediaAssetEntity } from './media/entities/media-asset.entity.js';
import { MigrationRunnerModule } from './database/migration-runner.module.js';
import { AuthModule } from './auth/auth.module.js';
import { SchedulerModule } from './scheduler/scheduler.module.js';
import { StorageModule } from './storage/storage.module.js';
import { MediaModule } from './media/media.module.js';
import { CaptchaModule } from './captcha/captcha.module.js';
import { EventSubscriberModule } from './event-subscriber/event-subscriber.module.js';
import { LoggerModule } from './logger/logger.module.js';
import { LoggerMiddleware } from './logger/logger.middleware.js';
import { CryptoModule } from './crypto/crypto.module.js';
import { SeedModule } from './seed/seed.module.js';
import { UserModule } from './user-domain/user/user.module.js';
import { RoleModule } from './user-domain/role/role.module.js';
import { RequestContextMiddleware } from './common/request-context.middleware.js';
import { EnrichContextGuard } from './common/enrich-context.guard.js';
import { EmailModule } from './email/email.module.js';
import { RoutingModule } from './routing/routing.module.js';
import { HealthModule } from './health/health.module.js';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    BullModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        connection: createBullmqConnection(configService),
      }),
    }),
    ScheduleModule.forRoot(),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        type: 'postgres',
        host: configService.getOrThrow<string>(ENV_KEYS.DB_HOST),
        port: Number(configService.getOrThrow<string>(ENV_KEYS.DB_PORT)),
        username: configService.getOrThrow<string>(ENV_KEYS.DB_USERNAME),
        password: configService.getOrThrow<string>(ENV_KEYS.DB_PASSWORD),
        database: configService.getOrThrow<string>(ENV_KEYS.DB_NAME),
        ssl: false,
        timezone: configService.get<string>(ENV_KEYS.DB_TIMEZONE),
        entities: [UserEntity, MediaAssetEntity],
        synchronize:
          configService.getOrThrow<string>(ENV_KEYS.NODE_ENV) === 'development',
        migrations: [],
        migrationsRun: false,
      }),
    }),
    MigrationRunnerModule,
    LoggerModule,
    CryptoModule,
    AuthModule,
    UserModule,
    RoleModule,
    SeedModule,
    StorageModule,
    MediaModule,
    CaptchaModule,
    EventSubscriberModule,
    ...(process.env.SEED_DB === 'true' ? [] : [SchedulerModule]),
    EmailModule,
    RoutingModule,
    HealthModule,
  ],
  controllers: [],
  providers: [
    {
      provide: APP_GUARD,
      useClass: EnrichContextGuard,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer
      .apply(RequestContextMiddleware)
      .forRoutes('*')
      .apply(LoggerMiddleware)
      .forRoutes('*');
  }
}
