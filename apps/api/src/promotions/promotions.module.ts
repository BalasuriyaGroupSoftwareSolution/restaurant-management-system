import { Module } from '@nestjs/common';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { CatalogModule } from '../catalog/catalog.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { PromotionsController } from './promotions.controller.js';
import { PromotionsService } from './promotions.service.js';
import { PromotionCheckService } from './promotion-check.service.js';

@Module({
  imports: [TenancyModule, CatalogModule, AuditModule],
  controllers: [PromotionsController],
  providers: [PromotionsService, PromotionCheckService],
  exports: [PromotionsService, PromotionCheckService],
})
export class PromotionsModule {}
