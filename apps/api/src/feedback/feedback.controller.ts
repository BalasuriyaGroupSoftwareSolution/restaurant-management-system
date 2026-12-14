import { applyDecorators, Body, Controller, Get, Param, Patch, Post, Query, SetMetadata, UseGuards } from '@nestjs/common';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { Throttle } from '@nestjs/throttler';
import { BRANCH_MANAGER_ROLES, FeatureKey, StaffRole } from '@dineflow/shared-types';
import { CurrentTenant } from '../tenancy/context/current-tenant.decorator.js';
import { TENANT_ROLES_KEY, type TenantContext } from '../tenancy/context/tenant-context.js';
import { TenantContextGuard } from '../tenancy/context/tenant-context.guard.js';
import { FeatureGuard, REQUIRED_FEATURES_KEY } from '../entitlements/feature.guard.js';
import { Public } from '../auth/decorators/public.decorator.js';
import { ActorThrottlerGuard } from '../common/throttle/actor-throttler.guard.js';
import { CaptchaGuard } from '../captcha/captcha.guard.js';
import { FEEDBACK_TOPICS, type FeedbackStatus, type FeedbackTopic } from './feedback.entities.js';
import { FeedbackService } from './feedback.service.js';

const Managers = (...extra: StaffRole[]) =>
  applyDecorators(SetMetadata(TENANT_ROLES_KEY, [...BRANCH_MANAGER_ROLES, ...extra]), SetMetadata(REQUIRED_FEATURES_KEY, [FeatureKey.FEEDBACK]), UseGuards(TenantContextGuard, FeatureGuard));

export class PublicFeedbackDto {
  @IsInt() @Min(1) @Max(5) rating!: number;
  @IsOptional() @IsIn(FEEDBACK_TOPICS) topic?: FeedbackTopic | null;
  @IsOptional() @IsString() @MaxLength(1000) comment?: string | null;
  @IsOptional() @IsString() @MaxLength(120) guestName?: string | null;
  @IsOptional() @IsString() @MaxLength(30) guestPhone?: string | null;
  @IsOptional() @IsBoolean() mayContact?: boolean;
  @IsOptional() @IsString() @MaxLength(32) receiptNo?: string | null;
  /** Left empty by people; bots fill every field. */
  @IsOptional() @IsString() @MaxLength(200) website?: string;
  @IsOptional() @IsString() @MaxLength(4096) captchaToken?: string;
}
export class FeedbackUpdateDto {
  @IsIn(['NEW', 'IN_PROGRESS', 'RESOLVED']) status!: FeedbackStatus;
  @IsOptional() @IsString() @MaxLength(500) followUp?: string | null;
}

/** Managers read feedback and follow up complaints; the accountant may read. */
@Controller()
export class FeedbackController {
  constructor(private readonly feedback: FeedbackService) {}

  @Get('branches/:branchId/feedback')
  @Managers(StaffRole.ACCOUNTANT)
  list(@CurrentTenant() ctx: TenantContext, @Param('branchId') branchId: string, @Query('from') from?: string, @Query('to') to?: string, @Query('status') status?: string) {
    return this.feedback.list(ctx, branchId, from, to, status);
  }

  @Patch('feedback/:id')
  @Managers()
  update(@CurrentTenant() ctx: TenantContext, @Param('id') id: string, @Body() dto: FeedbackUpdateDto) {
    return this.feedback.update(ctx, id, dto.status, dto.followUp);
  }
}

/** The guest's form, reached from the QR code on a receipt or the restaurant's link. */
@Controller('public/feedback/:slug/:branchCode')
@Public()
@UseGuards(ActorThrottlerGuard)
export class PublicFeedbackController {
  constructor(private readonly feedback: FeedbackService) {}

  @Get()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  info(@Param('slug') slug: string, @Param('branchCode') branchCode: string) {
    return this.feedback.publicInfo(slug, branchCode);
  }

  @Post()
  @UseGuards(CaptchaGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  async submit(@Param('slug') slug: string, @Param('branchCode') branchCode: string, @Body() dto: PublicFeedbackDto) {
    // A filled hidden field means a bot: say thanks and keep nothing.
    if (dto.website) return { ok: true };
    return this.feedback.publicSubmit(slug, branchCode, dto);
  }
}
