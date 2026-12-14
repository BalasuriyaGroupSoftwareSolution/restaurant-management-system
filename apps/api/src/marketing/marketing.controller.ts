import { Body, Controller, Get, HttpCode, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { IsBoolean, IsIn, IsInt, IsISO8601, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { Throttle } from '@nestjs/throttler';
import { Permission } from '@dineflow/shared-types';
import { CurrentTenant } from '../tenancy/context/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { TenantFeatureAny } from '../entitlements/feature.guard.js';
import { Public } from '../auth/decorators/public.decorator.js';
import { ActorThrottlerGuard } from '../common/throttle/actor-throttler.guard.js';
import { CAMPAIGN_CHANNELS, type AutomationKind, type CampaignChannel } from './marketing.entities.js';
import { MarketingService } from './marketing.service.js';

export class CampaignDto {
  @IsString() @MaxLength(80) name!: string;
  @IsIn(CAMPAIGN_CHANNELS) channel!: CampaignChannel;
  @IsOptional() @Matches(/^[A-Z0-9_]{1,24}$/) segmentKey?: string | null;
  @IsOptional() @IsString() @MaxLength(150) subject?: string | null;
  @IsString() @MaxLength(4000) body!: string;
}

/**
 * Campaigns. The route needs any of the three marketing modules; the
 * service checks the module of the channel each campaign uses.
 */
const Marketing = () => TenantFeatureAny([], Permission.PROMOTION_MANAGE);

export class SendDto {
  @IsOptional() @IsISO8601() at?: string | null;
}
export class AutomationDto {
  @IsBoolean() active!: boolean;
  @IsString() @MaxLength(150) subject!: string;
  @IsString() @MaxLength(4000) body!: string;
  @IsOptional() @IsInt() @Min(14) @Max(365) inactiveDays?: number;
}

@Controller('campaigns')
export class MarketingController {
  constructor(private readonly marketing: MarketingService) {}

  @Get()
  @Marketing()
  list(@CurrentTenant() ctx: TenantContext) {
    return this.marketing.list(ctx);
  }

  @Get('audience')
  @Marketing()
  audience(@CurrentTenant() ctx: TenantContext, @Query('channel') channel = 'EMAIL', @Query('segmentKey') segmentKey?: string) {
    return this.marketing.preview(ctx, (CAMPAIGN_CHANNELS as readonly string[]).includes(channel) ? (channel as CampaignChannel) : 'EMAIL', segmentKey?.toUpperCase() || null);
  }

  @Post()
  @Marketing()
  create(@CurrentTenant() ctx: TenantContext, @Body() dto: CampaignDto) {
    return this.marketing.save(ctx, null, dto);
  }

  @Put(':id')
  @Marketing()
  update(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: CampaignDto) {
    return this.marketing.save(ctx, id, dto);
  }

  @Post(':id/send')
  @HttpCode(200)
  @Marketing()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  send(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto?: SendDto) {
    return this.marketing.send(ctx, id, dto?.at ?? null);
  }

  @Get('automations')
  @Marketing()
  automations(@CurrentTenant() ctx: TenantContext) {
    return this.marketing.automations(ctx);
  }

  @Put('automations/:kind')
  @Marketing()
  saveAutomation(@CurrentTenant() ctx: TenantContext, @Param('kind') kind: string, @Body() dto: AutomationDto) {
    return this.marketing.saveAutomation(ctx, kind as AutomationKind, dto);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @Marketing()
  cancel(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.marketing.cancel(ctx, id);
  }
}

/** The link at the bottom of every campaign email. */
@Controller('public/unsubscribe/:token')
@Public()
@UseGuards(ActorThrottlerGuard)
export class UnsubscribeController {
  constructor(private readonly marketing: MarketingService) {}

  @Get()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  info(@Param('token') token: string) {
    return this.marketing.unsubscribeInfo(token);
  }

  @Post()
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  unsubscribe(@Param('token') token: string) {
    return this.marketing.unsubscribe(token);
  }
}
