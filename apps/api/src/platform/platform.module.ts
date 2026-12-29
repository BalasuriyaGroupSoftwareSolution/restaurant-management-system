import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { StorageModule } from '../storage/storage.module.js';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { PLATFORM_ENTITIES } from './entities/index.js';
import { PlatformAdminGuard } from './platform-admin.guard.js';
import { PlatformController } from './platform.controller.js';
import { PosUpdatesController } from './pos-updates.controller.js';
import { BillingController } from './billing.controller.js';
import { PlatformQueryService } from './platform-query.service.js';
import { SubscriptionService } from './subscription.service.js';
import { PlansAdminsService } from './plans-admins.service.js';
import { LifecycleService } from './lifecycle.service.js';
import { PlatformNotifier } from './platform-notifier.service.js';
import { BillingService } from './billing.service.js';
import { PosUpdatesService } from './pos-updates.service.js';
import { BackupService } from './backup.service.js';
import { PayHereService } from './payhere.service.js';

/**
 * Stage 13: the platform level. Balasuriya Group staff (platform admins) see
 * every restaurant, manage plans, suspend and reactivate, record subscription
 * payments & invoices, publish POS till updates, and manage automated backups.
 */
@Module({
  imports: [TypeOrmModule.forFeature(PLATFORM_ENTITIES), TenancyModule, StorageModule],
  controllers: [PlatformController, PosUpdatesController, BillingController],
  providers: [
    PlatformAdminGuard,
    PlatformQueryService,
    SubscriptionService,
    PlansAdminsService,
    LifecycleService,
    PlatformNotifier,
    BillingService,
    PosUpdatesService,
    BackupService,
    PayHereService,
  ],
  exports: [LifecycleService, BackupService],
})
export class PlatformModule {}
