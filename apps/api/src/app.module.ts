import { Module, type NestModule, type MiddlewareConsumer } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BullModule } from '@nestjs/bullmq';
import { ScheduleModule } from '@nestjs/schedule';
import { createBullmqConnection } from './config/redis.config.js';
import { buildDataSourceOptions } from './database/data-source.options.js';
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
import { TenancyModule } from './tenancy/tenancy.module.js';
import { CatalogModule } from './catalog/catalog.module.js';
import { MenuImageModule } from './catalog/images/menu-image.module.js';
import { SyncModule } from './sync/sync.module.js';
import { TaxDocumentsModule } from './tax-documents/tax-documents.module.js';
import { BackOfficeModule } from './back-office/back-office.module.js';
import { EntitlementsModule } from './entitlements/entitlements.module.js';
import { VouchersModule } from './vouchers/vouchers.module.js';
import { CorporateModule } from './corporate/corporate.module.js';
import { VoucherReportsModule } from './voucher-reports/voucher-reports.module.js';
import { PlatformModule } from './platform/platform.module.js';
import { AuditModule } from './audit/audit.module.js';
import { CustomersModule } from './customers/customers.module.js';
import { LoyaltyModule } from './loyalty/loyalty.module.js';
import { KitchenModule } from './kitchen/kitchen.module.js';
import { CustomerDisplayModule } from './customer-display/customer-display.module.js';
import { TablesModule } from './tables/tables.module.js';
import { ReservationsModule } from './reservations/reservations.module.js';
import { PurchasingModule } from './purchasing/purchasing.module.js';
import { StockInsightModule } from './stock-insight/stock-insight.module.js';
import { StaffTimeModule } from './staff-time/staff-time.module.js';
import { FinanceModule } from './finance/finance.module.js';
import { OrderingModule } from './ordering/ordering.module.js';
import { InsightModule } from './insight/insight.module.js';
import { FeedbackModule } from './feedback/feedback.module.js';
import { MarketingModule } from './marketing/marketing.module.js';
import { AccountingModule } from './accounting/accounting.module.js';
import { MealPlansModule } from './meal-plans/meal-plans.module.js';
import { CateringModule } from './catering/catering.module.js';
import { FranchiseModule } from './franchise/franchise.module.js';
import { MarketInsightModule } from './market-insight/market-insight.module.js';
import { AssistantModule } from './assistant/assistant.module.js';
import { StockAdvancedModule } from './stock-advanced/stock-advanced.module.js';
import { PromotionsModule } from './promotions/promotions.module.js';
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
      useFactory: (configService: ConfigService) =>
        buildDataSourceOptions((key) => configService.get<string>(key)),
    }),
    MigrationRunnerModule,
    LoggerModule,
    CryptoModule,
    AuthModule,
    UserModule,
    TenancyModule,
    CatalogModule,
    MenuImageModule,
    SyncModule,
    TaxDocumentsModule,
    BackOfficeModule,
    PlatformModule,
    EntitlementsModule,
    VouchersModule,
    CorporateModule,
    VoucherReportsModule,
    AuditModule,
    CustomersModule,
    LoyaltyModule,
    KitchenModule,
    CustomerDisplayModule,
    TablesModule,
    ReservationsModule,
    PurchasingModule,
    StockInsightModule,
    StaffTimeModule,
    FinanceModule,
    OrderingModule,
    InsightModule,
    FeedbackModule,
    MarketingModule,
    AccountingModule,
    MealPlansModule,
    CateringModule,
    FranchiseModule,
    MarketInsightModule,
    AssistantModule,
    StockAdvancedModule,
    PromotionsModule,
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
