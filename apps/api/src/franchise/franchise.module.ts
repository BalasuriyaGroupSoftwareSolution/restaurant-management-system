import { Module } from '@nestjs/common';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { EntitlementsModule } from '../entitlements/entitlements.module.js';
import { FranchiseService } from './franchise.service.js';
import { FranchiseController } from './franchise.controller.js';
import { FranchiseMenuService } from './franchise-menu.service.js';
import { CatalogModule } from '../catalog/catalog.module.js';

/** Franchise agreements and royalty statements (Phase 7). */
@Module({
  imports: [TenancyModule, AuditModule, EntitlementsModule, CatalogModule],
  controllers: [FranchiseController],
  providers: [FranchiseService, FranchiseMenuService],
})
export class FranchiseModule {}
