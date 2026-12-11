import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { Permission } from '@dineflow/shared-types';
import { TenantPermission } from '../tenancy/context/tenant-scoped.decorator.js';
import { CurrentTenant } from '../tenancy/context/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { CustomerIntelligenceService } from './customer-intelligence.service.js';
import { CreateSegmentDto, UpdateSegmentDto } from './customer-segments.dto.js';

/** Customer groups (segments) and their rules. Membership is worked out from purchases, never set by hand. */
@Controller('customer-segments')
export class CustomerSegmentsController {
  constructor(private readonly intelligence: CustomerIntelligenceService) {}

  @Get()
  @TenantPermission(Permission.CUSTOMER_VIEW)
  list(@CurrentTenant() ctx: TenantContext) {
    return this.intelligence.listSegments(ctx);
  }

  @Get(':key/members')
  @TenantPermission(Permission.CUSTOMER_VIEW)
  members(@CurrentTenant() ctx: TenantContext, @Param('key') key: string, @Query('limit') limit?: string) {
    return this.intelligence.members(ctx, key.toUpperCase(), Number(limit ?? 100) || 100);
  }

  @Post()
  @TenantPermission(Permission.PROMOTION_MANAGE)
  create(@CurrentTenant() ctx: TenantContext, @Body() dto: CreateSegmentDto) {
    return this.intelligence.createSegment(ctx, dto);
  }

  @Patch(':id')
  @TenantPermission(Permission.PROMOTION_MANAGE)
  update(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: UpdateSegmentDto) {
    return this.intelligence.updateSegment(ctx, id, dto);
  }

  @Delete(':id')
  @HttpCode(204)
  @TenantPermission(Permission.PROMOTION_MANAGE)
  async archive(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    await this.intelligence.archiveSegment(ctx, id);
  }

  /** Work out everyone's figures and groups now (otherwise this happens every night and after each order). */
  @Post('refresh')
  @TenantPermission(Permission.PROMOTION_MANAGE)
  async refresh(@CurrentTenant() ctx: TenantContext) {
    return { customers: await this.intelligence.refreshTenant(ctx.tenantId) };
  }
}
