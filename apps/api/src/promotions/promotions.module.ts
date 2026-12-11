import { Module } from '@nestjs/common';
import { CustomersModule } from '../customers/customers.module.js';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { CatalogModule } from '../catalog/catalog.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { PromotionsController } from './promotions.controller.js';
import { PromotionsService } from './promotions.service.js';
import { PromotionCheckService } from './promotion-check.service.js';
import { RecommendationsService } from './recommendations.service.js';
import { RecommendationsController } from './recommendations.controller.js';

@Module({
  imports: [TenancyModule, CatalogModule, AuditModule, CustomersModule],
  controllers: [PromotionsController, RecommendationsController],
  providers: [PromotionsService, PromotionCheckService, RecommendationsService],
  exports: [PromotionsService, PromotionCheckService, RecommendationsService],
})
export class PromotionsModule {}
