import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { PlatformAdminEntity } from '../platform/entities/platform-admin.entity.js';
import { PlatformAdminGuard } from '../platform/platform-admin.guard.js';
import { ENTITLEMENT_ENTITIES } from './entities/entitlement.entities.js';
import { EntitlementsService } from './entitlements.service.js';
import { FeatureGuard } from './feature.guard.js';
import { PlatformFeaturesController, TenantFeaturesController } from './entitlements.controller.js';

/**
 * Feature entitlements: the one service that says whether a restaurant may
 * use a paid feature (plan, add-on, trial or grant), with limits and usage.
 * Global, so any module can use @TenantFeature / FeatureGuard.
 */
@Global()
@Module({
  imports: [TypeOrmModule.forFeature([...ENTITLEMENT_ENTITIES, PlatformAdminEntity]), TenancyModule],
  controllers: [TenantFeaturesController, PlatformFeaturesController],
  providers: [EntitlementsService, FeatureGuard, PlatformAdminGuard],
  exports: [EntitlementsService, FeatureGuard],
})
export class EntitlementsModule {}
