import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { FeatureKey, Permission } from '@dineflow/shared-types';
import { CurrentTenant } from '../tenancy/context/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { TenantFeature } from '../entitlements/feature.guard.js';
import { AssistantService } from './assistant.service.js';

export class AskDto {
  @IsString() @MaxLength(500) question!: string;
  /** The asker's local date, so "yesterday" means their yesterday. */
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) today?: string;
}

@Controller('assistant')
export class AssistantController {
  constructor(private readonly assistant: AssistantService) {}

  @Get('status')
  @TenantFeature([FeatureKey.AI_ASSISTANT], Permission.REPORTS_VIEW)
  status() {
    return this.assistant.status();
  }

  @Post('ask')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @TenantFeature([FeatureKey.AI_ASSISTANT], Permission.REPORTS_VIEW)
  ask(@CurrentTenant() ctx: TenantContext, @Body() dto: AskDto) {
    return this.assistant.ask(ctx, dto.question, dto.today ?? new Date().toISOString().slice(0, 10));
  }
}
