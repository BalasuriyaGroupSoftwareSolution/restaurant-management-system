import { Body, Controller, Get, Param, Patch, Post, Put, Query } from '@nestjs/common';
import { OmitType } from '@nestjs/mapped-types';
import { StaffRole } from '@dineflow/shared-types';
import { AllowWhenSuspended, TenantScoped } from '../tenancy/context/tenant-scoped.decorator.js';
import { CurrentTenant } from '../tenancy/context/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { PlatformScoped, SuperAdminOnly, type PlatformActor } from '../platform/platform-admin.guard.js';
import { CurrentPlatformActor } from '../platform/current-platform-actor.decorator.js';
import { EntitlementsService } from './entitlements.service.js';
import { ChangeTenantFeatureDto, DecideRequestDto, FeatureDto, FeatureRequestDto, ListRequestsQuery, SetPlanFeaturesDto, UsageQuery } from './entitlements.dto.js';

class UpdateFeatureDto extends OmitType(FeatureDto, ['key'] as const) {}

/** The restaurant's side: which features are on, and asking for add-ons (Billing > Add-ons). */
@Controller('billing')
export class TenantFeaturesController {
  constructor(private readonly entitlements: EntitlementsService) {}

  /** Feature keys that are on, for every staff member's website (menus hide what is off). */
  @Get('entitlements')
  @TenantScoped()
  @AllowWhenSuspended()
  async enabled(@CurrentTenant() ctx: TenantContext) {
    return { features: await this.entitlements.enabledKeys(ctx.tenantId) };
  }

  @Get('features')
  @TenantScoped(StaffRole.OWNER, StaffRole.ADMIN)
  @AllowWhenSuspended()
  offers(@CurrentTenant() ctx: TenantContext) {
    return this.entitlements.offers(ctx.tenantId);
  }

  @Get('feature-requests')
  @TenantScoped(StaffRole.OWNER, StaffRole.ADMIN)
  @AllowWhenSuspended()
  requests(@CurrentTenant() ctx: TenantContext) {
    return this.entitlements.requestsForTenant(ctx.tenantId);
  }

  @Post('feature-requests')
  @TenantScoped(StaffRole.OWNER, StaffRole.ADMIN)
  request(@CurrentTenant() ctx: TenantContext, @Body() dto: FeatureRequestDto) {
    return this.entitlements.request(ctx.tenantId, ctx.userId, dto.featureKey, dto.note ?? null);
  }

  @Post('feature-requests/:id/cancel')
  @TenantScoped(StaffRole.OWNER, StaffRole.ADMIN)
  cancel(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.entitlements.cancelRequest(ctx.tenantId, ctx.userId, id);
  }
}

/** Balasuriya Group's side: features, plan contents, add-on approval and usage. */
@Controller('platform')
@PlatformScoped()
export class PlatformFeaturesController {
  constructor(private readonly entitlements: EntitlementsService) {}

  @Get('features')
  features() {
    return this.entitlements.listFeatures();
  }

  @Post('features')
  @SuperAdminOnly()
  createFeature(@CurrentPlatformActor() actor: PlatformActor, @Body() dto: FeatureDto) {
    return this.entitlements.saveFeature(actor.userId, dto, true);
  }

  @Patch('features/:key')
  @SuperAdminOnly()
  updateFeature(@CurrentPlatformActor() actor: PlatformActor, @Param('key') key: string, @Body() dto: UpdateFeatureDto) {
    return this.entitlements.saveFeature(actor.userId, { ...dto, key, name: dto.name }, false);
  }

  @Get('plans/:id/features')
  planFeatures(@Param('id') id: string) {
    return this.entitlements.planFeatures(id);
  }

  @Put('plans/:id/features')
  @SuperAdminOnly()
  setPlanFeatures(@CurrentPlatformActor() actor: PlatformActor, @Param('id') id: string, @Body() dto: SetPlanFeaturesDto) {
    return this.entitlements.setPlanFeatures(actor.userId, id, dto.features);
  }

  @Get('feature-requests')
  requests(@Query() q: ListRequestsQuery) {
    return this.entitlements.listRequests(q.status);
  }

  @Post('feature-requests/:id/decide')
  @SuperAdminOnly()
  decide(@CurrentPlatformActor() actor: PlatformActor, @Param('id') id: string, @Body() dto: DecideRequestDto) {
    return this.entitlements.decideRequest(actor.userId, id, dto.approve, dto);
  }

  @Get('tenants/:id/features')
  tenantFeatures(@Param('id') id: string) {
    return this.entitlements.tenantFeatures(id);
  }

  @Put('tenants/:id/features/:key')
  @SuperAdminOnly()
  changeTenantFeature(@CurrentPlatformActor() actor: PlatformActor, @Param('id') id: string, @Param('key') key: string, @Body() dto: ChangeTenantFeatureDto) {
    return this.entitlements.changeTenantFeature(actor.userId, id, key, dto);
  }

  @Get('feature-usage')
  usage(@Query() q: UsageQuery) {
    return this.entitlements.usageOverview(q.period);
  }

  @Post('feature-expiry-check')
  @SuperAdminOnly()
  async expire() {
    return { expired: await this.entitlements.expireDue() };
  }
}
