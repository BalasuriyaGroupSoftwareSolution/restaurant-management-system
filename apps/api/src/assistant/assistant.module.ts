import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Anthropic from '@anthropic-ai/sdk';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TenancyModule } from '../tenancy/tenancy.module.js';
import { AuditModule } from '../audit/audit.module.js';
import { EntitlementsModule } from '../entitlements/entitlements.module.js';
import { InsightModule } from '../insight/insight.module.js';
import { RolePermissionsEntity } from '../tenancy/entities/role-permissions.entity.js';
import { AssistantTools } from './assistant-tools.js';
import { AssistantService } from './assistant.service.js';
import { AssistantController } from './assistant.controller.js';
import { CLAUDE_ASSISTANT_MODEL } from './assistant-model.js';
import { ClaudeAssistantModel, DEFAULT_CLAUDE_MODEL } from './claude-model.js';
import { ENV_KEYS } from '../config/env.keys.js';

/**
 * AI assistant (Phase 7). Connected to Claude when ANTHROPIC_API_KEY is
 * set (ASSISTANT_MODEL_ID picks another model); without a key the
 * assistant reports that it is not connected.
 */
@Module({
  imports: [TenancyModule, AuditModule, EntitlementsModule, InsightModule, TypeOrmModule.forFeature([RolePermissionsEntity])],
  controllers: [AssistantController],
  providers: [
    AssistantTools,
    AssistantService,
    {
      provide: CLAUDE_ASSISTANT_MODEL,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const key = config.get<string>(ENV_KEYS.ANTHROPIC_API_KEY)?.trim();
        if (!key) return null;
        return new ClaudeAssistantModel(new Anthropic({ apiKey: key, maxRetries: 2, timeout: 120_000 }), config.get<string>(ENV_KEYS.ASSISTANT_MODEL_ID)?.trim() || DEFAULT_CLAUDE_MODEL);
      },
    },
  ],
})
export class AssistantModule {}
