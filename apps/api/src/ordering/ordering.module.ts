import { Module } from '@nestjs/common';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { EntitlementsModule } from '../entitlements/entitlements.module.js';
import { CatalogModule } from '../catalog/catalog.module.js';
import { CaptchaModule } from '../captcha/captcha.module.js';
import { OrderingService } from './ordering.service.js';
import { DeliveryService } from './delivery.service.js';
import { CustomerAccountService } from './customer-account.service.js';
import { DeliveryController, OrderingAdminController, OrderingDeviceController, PublicOrderingController, TillIncomingController } from './ordering.controller.js';

/** Phase 6: online store, kiosks, waiter phones, the till inbox and delivery. */
@Module({
  imports: [TenancyModule, AuditModule, EntitlementsModule, CatalogModule, CaptchaModule],
  controllers: [OrderingAdminController, TillIncomingController, PublicOrderingController, OrderingDeviceController, DeliveryController],
  providers: [OrderingService, DeliveryService, CustomerAccountService],
  exports: [OrderingService],
})
export class OrderingModule {}
