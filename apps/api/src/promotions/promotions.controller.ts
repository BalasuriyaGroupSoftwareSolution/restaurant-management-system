import { Body, Controller, Get, Param, Post, Put, Query } from '@nestjs/common';
import { Permission } from '@dineflow/shared-types';
import { TenantPermission } from '../tenancy/context/tenant-scoped.decorator.js';
import { CurrentTenant } from '../tenancy/context/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { PromotionsService } from './promotions.service.js';
import { ListPromotionsQueryDto, PreviewPromotionDto, PromotionInputDto, RejectPromotionDto } from './promotions.dto.js';

/**
 * Promotions in the back office. promotion.manage: see, create, edit, send
 * for approval, pause, end, archive. promotion.approve: switch on (approve),
 * reject, resume. Every step goes to the audit log.
 */
@Controller('promotions')
export class PromotionsController {
  constructor(private readonly service: PromotionsService) {}

  @Get()
  @TenantPermission(Permission.PROMOTION_MANAGE)
  list(@CurrentTenant() ctx: TenantContext, @Query() q: ListPromotionsQueryDto) {
    return this.service.list(ctx, q);
  }

  @Get('summary')
  @TenantPermission(Permission.PROMOTION_MANAGE)
  summary(@CurrentTenant() ctx: TenantContext) {
    return this.service.summary(ctx);
  }

  /** What this person may do, so the pages show the right buttons. */
  @Get('access')
  @TenantPermission(Permission.PROMOTION_MANAGE)
  async access(@CurrentTenant() ctx: TenantContext) {
    return { canApprove: await this.service.canApprove(ctx) };
  }

  @Post('preview')
  @TenantPermission(Permission.PROMOTION_MANAGE)
  preview(@CurrentTenant() ctx: TenantContext, @Body() dto: PreviewPromotionDto) {
    return this.service.preview(ctx, dto);
  }

  @Get(':id')
  @TenantPermission(Permission.PROMOTION_MANAGE)
  get(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.service.get(ctx, id);
  }

  @Post()
  @TenantPermission(Permission.PROMOTION_MANAGE)
  create(@CurrentTenant() ctx: TenantContext, @Body() dto: PromotionInputDto) {
    return this.service.create(ctx, dto);
  }

  @Put(':id')
  @TenantPermission(Permission.PROMOTION_MANAGE)
  update(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: PromotionInputDto) {
    return this.service.update(ctx, id, dto);
  }

  @Post(':id/submit')
  @TenantPermission(Permission.PROMOTION_MANAGE)
  submit(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.service.submit(ctx, id);
  }

  @Post(':id/approve')
  @TenantPermission(Permission.PROMOTION_APPROVE)
  approve(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.service.approve(ctx, id);
  }

  @Post(':id/reject')
  @TenantPermission(Permission.PROMOTION_APPROVE)
  reject(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: RejectPromotionDto) {
    return this.service.reject(ctx, id, dto.reason);
  }

  @Post(':id/pause')
  @TenantPermission(Permission.PROMOTION_MANAGE)
  pause(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.service.pause(ctx, id);
  }

  @Post(':id/resume')
  @TenantPermission(Permission.PROMOTION_APPROVE)
  resume(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.service.resume(ctx, id);
  }

  @Post(':id/end')
  @TenantPermission(Permission.PROMOTION_MANAGE)
  end(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.service.end(ctx, id);
  }

  @Post(':id/archive')
  @TenantPermission(Permission.PROMOTION_MANAGE)
  archive(@CurrentTenant() ctx: TenantContext, @Param('id') id: string) {
    return this.service.archive(ctx, id);
  }
}
