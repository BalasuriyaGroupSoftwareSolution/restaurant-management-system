import { Body, Controller, ForbiddenException, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OmitType } from '@nestjs/mapped-types';
import { CurrentPlatformActor } from './current-platform-actor.decorator.js';
import { PlatformScoped, SuperAdminOnly, type PlatformActor } from './platform-admin.guard.js';
import {
  AddPlatformAdminDto,
  ChangePlanDto,
  ListTenantsQuery,
  PlanDto,
  PlatformCreateTenantDto,
  ReasonDto,
  RecordPaymentDto,
  RunDailyCheckDto,
  UpdatePlatformAdminDto,
} from './platform.dto.js';
import { PlatformQueryService } from './platform-query.service.js';
import { SubscriptionService } from './subscription.service.js';
import { PlansAdminsService } from './plans-admins.service.js';
import { LifecycleService } from './lifecycle.service.js';
import { PlatformNotifier } from './platform-notifier.service.js';
import type { SubscriptionEntity } from './entities/subscription.entity.js';

class UpdatePlanDto extends OmitType(PlanDto, ['code'] as const) {}

/**
 * Balasuriya Group's Platform area. Every route needs an active platform
 * admin; routes that change something need a SUPER admin. There are no
 * routes here that read or change a restaurant's sales or tax documents.
 */
@Controller('platform')
@PlatformScoped()
export class PlatformController {
  constructor(
    private readonly query: PlatformQueryService,
    private readonly subscriptions: SubscriptionService,
    private readonly plansAdmins: PlansAdminsService,
    private readonly lifecycle: LifecycleService,
    private readonly notifier: PlatformNotifier,
    private readonly config: ConfigService,
  ) {}

  /** Who am I here? The website calls this to decide whether to show the Platform menu. */
  @Get('me')
  me(@CurrentPlatformActor() actor: PlatformActor) {
    return { ...actor, settings: this.subscriptions.settings() };
  }

  @Get('tenants')
  listTenants(@Query() q: ListTenantsQuery) {
    return this.query.listTenants(q.search, q.status);
  }

  @Get('tenants/:id')
  getTenant(@Param('id') id: string) {
    return this.query.getTenant(id);
  }

  @Post('tenants')
  @SuperAdminOnly()
  createTenant(@CurrentPlatformActor() actor: PlatformActor, @Body() dto: PlatformCreateTenantDto) {
    return this.subscriptions.createTenant(actor, dto);
  }

  private async tellOwner(sub: SubscriptionEntity, from: string): Promise<SubscriptionEntity> {
    if (sub.status !== from) await this.notifier.statusChanged(sub.tenantId, sub.status, sub.graceEndsAt);
    return sub;
  }

  @Post('tenants/:id/suspend')
  @HttpCode(200)
  @SuperAdminOnly()
  async suspend(@CurrentPlatformActor() actor: PlatformActor, @Param('id') id: string, @Body() dto: ReasonDto) {
    return this.tellOwner(await this.subscriptions.suspend(actor, id, dto.reason), 'none');
  }

  @Post('tenants/:id/reactivate')
  @HttpCode(200)
  @SuperAdminOnly()
  async reactivate(@CurrentPlatformActor() actor: PlatformActor, @Param('id') id: string, @Body() dto: ReasonDto) {
    return this.tellOwner(await this.subscriptions.reactivate(actor, id, dto.reason), 'none');
  }

  @Post('tenants/:id/cancel')
  @HttpCode(200)
  @SuperAdminOnly()
  async cancel(@CurrentPlatformActor() actor: PlatformActor, @Param('id') id: string, @Body() dto: ReasonDto) {
    return this.tellOwner(await this.subscriptions.cancel(actor, id, dto.reason), 'none');
  }

  @Post('tenants/:id/plan')
  @HttpCode(200)
  @SuperAdminOnly()
  changePlan(@CurrentPlatformActor() actor: PlatformActor, @Param('id') id: string, @Body() dto: ChangePlanDto) {
    return this.subscriptions.changePlan(actor, id, dto);
  }

  @Post('tenants/:id/payments')
  @SuperAdminOnly()
  async recordPayment(@CurrentPlatformActor() actor: PlatformActor, @Param('id') id: string, @Body() dto: RecordPaymentDto) {
    const before = (await this.query.getTenant(id)).subscription?.status ?? 'none';
    const result = await this.subscriptions.recordPayment(actor, id, dto);
    await this.tellOwner(result.subscription, before);
    return result;
  }

  @Get('plans')
  listPlans() {
    return this.plansAdmins.listPlans();
  }

  @Post('plans')
  @SuperAdminOnly()
  createPlan(@Body() dto: PlanDto) {
    return this.plansAdmins.createPlan(dto);
  }

  @Patch('plans/:id')
  @SuperAdminOnly()
  updatePlan(@Param('id') id: string, @Body() dto: UpdatePlanDto) {
    return this.plansAdmins.updatePlan(id, dto);
  }

  @Get('admins')
  listAdmins() {
    return this.plansAdmins.listAdmins();
  }

  @Post('admins')
  @SuperAdminOnly()
  addAdmin(@CurrentPlatformActor() actor: PlatformActor, @Body() dto: AddPlatformAdminDto) {
    return this.plansAdmins.addAdmin(actor, dto);
  }

  @Patch('admins/:id')
  @SuperAdminOnly()
  updateAdmin(@CurrentPlatformActor() actor: PlatformActor, @Param('id') id: string, @Body() dto: UpdatePlatformAdminDto) {
    return this.plansAdmins.updateAdmin(actor, id, dto);
  }

  /** Runs the daily status check now (it also runs by itself every night). */
  @Post('daily-check')
  @HttpCode(200)
  @SuperAdminOnly()
  dailyCheck(@Body() dto: RunDailyCheckDto) {
    if (dto.now && this.config.get<string>('NODE_ENV') === 'production') {
      throw new ForbiddenException('Pretending another date is only allowed outside production');
    }
    return this.lifecycle.runDailyCheck(dto.now ? new Date(dto.now) : new Date());
  }
}
