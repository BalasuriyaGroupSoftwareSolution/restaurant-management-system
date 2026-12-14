import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { EntitlementsModule } from '../entitlements/entitlements.module.js';
import { InsightModule } from '../insight/insight.module.js';
import { RolePermissionsEntity } from '../tenancy/entities/role-permissions.entity.js';
import { AssistantTools } from './assistant-tools.js';
import { AssistantService } from './assistant.service.js';
import { AssistantController } from './assistant.controller.js';

/**
 * AI assistant (Phase 7). No model is provided here: until one is bound to
 * ASSISTANT_MODEL the assistant reports that it is not connected.
 */
@Module({
  imports: [TenancyModule, AuditModule, EntitlementsModule, InsightModule, TypeOrmModule.forFeature([RolePermissionsEntity])],
  controllers: [AssistantController],
  providers: [AssistantTools, AssistantService],
})
export class AssistantModule {}
