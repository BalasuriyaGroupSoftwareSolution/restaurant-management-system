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
import { CouponsService } from './coupons.service.js';
import { CouponsController } from './coupons.controller.js';
import { LoyaltyModule } from '../loyalty/loyalty.module.js';

@Module({
  imports: [TenancyModule, CatalogModule, AuditModule, CustomersModule, LoyaltyModule],
  controllers: [PromotionsController, RecommendationsController, CouponsController],
  providers: [PromotionsService, PromotionCheckService, RecommendationsService, CouponsService],
  exports: [PromotionsService, PromotionCheckService, RecommendationsService, CouponsService],
})
export class PromotionsModule {}
