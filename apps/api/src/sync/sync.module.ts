import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { CatalogModule } from '../catalog/catalog.module.js';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import { BranchEntity } from '../tenancy/entities/branch.entity.js';
import { SyncService } from './sync.service.js';
import { SyncPushService } from './sync-push.service.js';
import {
  BranchOrdersController,
  BranchShiftsController,
  SyncController,
} from './sync.controller.js';
import { TillShiftEntity } from './entities/till-shift.entity.js';
import { SalesOrderEntity } from './entities/sales-order.entity.js';
import { SyncEventEntity } from './entities/sync-event.entity.js';
import { TaxDocumentsModule } from '../tax-documents/tax-documents.module.js';
import { BackOfficeModule } from '../back-office/back-office.module.js';
import { CustomerSyncService } from './customer-sync.service.js';
import { PromotionsModule } from '../promotions/promotions.module.js';
import { CustomersModule } from '../customers/customers.module.js';
import { LoyaltyModule } from '../loyalty/loyalty.module.js';
import { VouchersModule } from '../vouchers/vouchers.module.js';
import { StaffTimeModule } from '../staff-time/staff-time.module.js';

/** POS tills: the menu feed (/sync/pull, Stage 5) and order upload (/sync/push, Stage 7). */
@Module({
  imports: [
    TenancyModule,
    CatalogModule,
    TaxDocumentsModule,
    BackOfficeModule,
    PromotionsModule,
    CustomersModule,
    LoyaltyModule,
    VouchersModule,
    StaffTimeModule,
    TypeOrmModule.forFeature([
      TenantEntity,
      BranchEntity,
      SalesOrderEntity,
      SyncEventEntity,
      TillShiftEntity,
    ]),
  ],
  controllers: [SyncController, BranchOrdersController, BranchShiftsController],
  providers: [SyncService, SyncPushService, CustomerSyncService],
  exports: [SyncService, SyncPushService],
})
export class SyncModule {}
