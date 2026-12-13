import { Global, Module } from '@nestjs/common';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { EntitlementsModule } from '../entitlements/entitlements.module.js';
import { TablesService } from './tables.service.js';
import { TablesController } from './tables.controller.js';

/** Floor plans and tables (Phase 2). Global so the till check-in can send them. */
@Global()
@Module({
  imports: [TenancyModule, AuditModule, EntitlementsModule],
  controllers: [TablesController],
  providers: [TablesService],
  exports: [TablesService],
})
export class TablesModule {}
