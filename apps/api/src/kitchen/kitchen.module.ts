import { Global, Module } from '@nestjs/common';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { EntitlementsModule } from '../entitlements/entitlements.module.js';
import { KitchenService } from './kitchen.service.js';
import { KitchenController } from './kitchen.controller.js';
import { KitchenRelayService } from './kitchen-relay.service.js';
import { KitchenRelayController } from './kitchen-relay.controller.js';

/** Kitchen stations and the kitchen performance report (Phase 2, KDS). */
@Global()
@Module({
  imports: [TenancyModule, AuditModule, EntitlementsModule],
  controllers: [KitchenController, KitchenRelayController],
  providers: [KitchenService, KitchenRelayService],
  exports: [KitchenService],
})
export class KitchenModule {}
