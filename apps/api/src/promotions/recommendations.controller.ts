import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { Permission } from '@dineflow/shared-types';
import { TenantPermission } from '../tenancy/context/tenant-scoped.decorator.js';
import { CurrentTenant } from '../tenancy/context/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { RecommendationsService } from './recommendations.service.js';

export class ApproveRecommendationDto {
  /** Change the discount before approving: 100 = 1%, 5000 = 50%. */
  @IsOptional()
  @IsInt()
  @Min(100)
  @Max(5000)
  percentBp?: number;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;
}

export class RejectRecommendationDto {
  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;
}

/**
 * Personal offer suggestions. Seeing them needs customer.view; approving or
 * rejecting needs promotion.approve, because approving switches on a promotion.
 */
@Controller('customer-recommendations')
export class RecommendationsController {
  constructor(private readonly service: RecommendationsService) {}

  @Get()
  @TenantPermission(Permission.CUSTOMER_VIEW)
  list(@CurrentTenant() ctx: TenantContext, @Query('status') status?: string) {
    const s = ['PENDING', 'APPROVED', 'REJECTED', 'EXPIRED', 'ALL'].includes(status ?? '') ? status : 'PENDING';
    return this.service.list(ctx, s);
  }

  @Get('summary')
  @TenantPermission(Permission.CUSTOMER_VIEW)
  summary(@CurrentTenant() ctx: TenantContext) {
    return this.service.summary(ctx);
  }

  /** Look for new suggestions now (otherwise every night). */
  @Post('generate')
  @TenantPermission(Permission.PROMOTION_MANAGE)
  async generate(@CurrentTenant() ctx: TenantContext) {
    return { created: await this.service.generate(ctx.tenantId) };
  }

  @Post(':id/approve')
  @TenantPermission(Permission.PROMOTION_APPROVE)
  approve(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: ApproveRecommendationDto) {
    return this.service.approve(ctx, id, dto);
  }

  @Post(':id/reject')
  @TenantPermission(Permission.PROMOTION_APPROVE)
  reject(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: RejectRecommendationDto) {
    return this.service.reject(ctx, id, dto.note);
  }
}
