import { Module } from '@nestjs/common';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { EntitlementsModule } from '../entitlements/entitlements.module.js';
import { FranchiseService } from './franchise.service.js';
import { FranchiseController } from './franchise.controller.js';

/** Franchise agreements and royalty statements (Phase 7). */
@Module({
  imports: [TenancyModule, AuditModule, EntitlementsModule],
  controllers: [FranchiseController],
  providers: [FranchiseService],
})
export class FranchiseModule {}
