import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { FeatureKey, Permission } from '@dineflow/shared-types';
import { CurrentTenant } from '../tenancy/context/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { TenantFeature } from '../entitlements/feature.guard.js';
import { MARKET_SOURCES, type MarketSource } from './market-insight.entities.js';
import { MarketInsightService } from './market-insight.service.js';

const ID = /^[A-Za-z0-9_-]{1,40}$/;

export class CompetitorDto {
  @IsString() @MaxLength(120) name!: string;
  @IsOptional() @IsString() @MaxLength(120) area?: string | null;
  @IsOptional() @IsString() @MaxLength(80) cuisine?: string | null;
  @IsOptional() @IsString() @MaxLength(300) notes?: string | null;
  @IsOptional() @IsBoolean() active?: boolean;
}
export class MarketPriceDto {
  @Matches(ID) competitorId!: string;
  @IsString() @MaxLength(120) itemName!: string;
  @IsOptional() @Matches(ID) productId?: string | null;
  @IsInt() @Min(1) @Max(1_000_000_000) priceMinor!: number;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) observedOn!: string;
  @IsIn(MARKET_SOURCES) source!: MarketSource;
  @IsOptional() @IsString() @MaxLength(300) sourceNote?: string | null;
}

/** E8: other restaurants' public prices, entered by the owner, against our menu. */
@Controller('market')
export class MarketInsightController {
  constructor(private readonly market: MarketInsightService) {}

  @Get('competitors')
  @TenantFeature([FeatureKey.MARKET_INSIGHTS], Permission.REPORTS_VIEW)
  competitors(@CurrentTenant() ctx: TenantContext) {
    return this.market.competitors(ctx);
  }

  @Post('competitors')
  @TenantFeature([FeatureKey.MARKET_INSIGHTS], Permission.MENU_MANAGE)
  createCompetitor(@CurrentTenant() ctx: TenantContext, @Body() dto: CompetitorDto) {
    return this.market.createCompetitor(ctx, dto);
  }

  @Put('competitors/:id')
  @TenantFeature([FeatureKey.MARKET_INSIGHTS], Permission.MENU_MANAGE)
  updateCompetitor(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: CompetitorDto) {
    return this.market.updateCompetitor(ctx, id, dto);
  }

  @Get('prices')
  @TenantFeature([FeatureKey.MARKET_INSIGHTS], Permission.REPORTS_VIEW)
  prices(@CurrentTenant() ctx: TenantContext, @Query('competitorId') competitorId?: string) {
    return this.market.prices(ctx, competitorId || undefined);
  }

  @Post('prices')
  @TenantFeature([FeatureKey.MARKET_INSIGHTS], Permission.MENU_MANAGE)
  addPrice(@CurrentTenant() ctx: TenantContext, @Body() dto: MarketPriceDto) {
    return this.market.addPrice(ctx, dto);
  }

  @Delete('prices/:id')
  @HttpCode(200)
  @TenantFeature([FeatureKey.MARKET_INSIGHTS], Permission.MENU_MANAGE)
  removePrice(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.market.removePrice(ctx, id);
  }

  @Get('comparison')
  @TenantFeature([FeatureKey.MARKET_INSIGHTS], Permission.REPORTS_VIEW)
  comparison(@CurrentTenant() ctx: TenantContext) {
    return this.market.comparison(ctx);
  }
}
