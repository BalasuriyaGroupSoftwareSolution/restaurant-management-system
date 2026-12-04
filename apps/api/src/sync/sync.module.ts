import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { CatalogModule } from '../catalog/catalog.module.js';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import { SyncService } from './sync.service.js';
import { SyncController } from './sync.controller.js';

/** Stage 5: the menu feed for POS tills (/sync/pull). Stage 7 adds /sync/push. */
@Module({
  imports: [TenancyModule, CatalogModule, TypeOrmModule.forFeature([TenantEntity])],
  controllers: [SyncController],
  providers: [SyncService],
  exports: [SyncService],
})
export class SyncModule {}
