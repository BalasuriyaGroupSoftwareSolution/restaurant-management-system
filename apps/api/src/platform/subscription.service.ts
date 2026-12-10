import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, type EntityManager } from 'typeorm';
import { SubscriptionEventType, SubscriptionStatus } from '@dineflow/shared-types';
import { UserEntity } from '../user-domain/user/entities/user.entity.js';
import { TenantService } from '../tenancy/tenants/tenant.service.js';
import { PlanEntity } from './entities/plan.entity.js';
import { SubscriptionEntity } from './entities/subscription.entity.js';
import { SubscriptionPaymentEntity } from './entities/subscription-payment.entity.js';
import { paidPeriod, reactivationTarget, statusAfterPayment } from './lifecycle.js';
import { readPlatformSettings, type PlatformSettings } from './platform-settings.js';
import { applyStatus, logEvent, startTrial } from './subscription-writer.js';
import type { PlatformActor } from './platform-admin.guard.js';
import type { ChangePlanDto, PlatformCreateTenantDto, RecordPaymentDto } from './platform.dto.js';

/** What Balasuriya Group staff can do to a restaurant's subscription. Every change is logged. */
@Injectable()
export class SubscriptionService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly config: ConfigService,
    private readonly tenants: TenantService,
  ) {}

  settings(): PlatformSettings {
    return readPlatformSettings((key) => this.config.get<string>(key));
  }

  /** Locks and returns the restaurant's subscription, inside a transaction. */
  private async lockSubscription(manager: EntityManager, tenantId: string): Promise<SubscriptionEntity> {
    const sub = await manager.findOne(SubscriptionEntity, { where: { tenantId }, lock: { mode: 'pessimistic_write' } });
    if (!sub) {
      throw new NotFoundException('This restaurant has no subscription. Give it a plan first (Change plan).');
    }
    return sub;
  }

  private async activePlan(manager: EntityManager, code: string): Promise<PlanEntity> {
    const plan = await manager.findOne(PlanEntity, { where: { code: code.trim().toUpperCase() } });
    if (!plan || !plan.active) {
      throw new BadRequestException(`There is no active plan with the code ${code}`);
    }
    return plan;
  }

  /** Platform > New restaurant. Works in both sign-up modes. */
  async createTenant(actor: PlatformActor, dto: PlatformCreateTenantDto) {
    const { ownerEmail, planCode, trialDays, ...tenantDto } = dto;
    return this.dataSource.transaction(async (manager) => {
      const owner = await manager
        .getRepository(UserEntity)
        .createQueryBuilder('u')
        .where('lower(u.email) = lower(:email)', { email: ownerEmail.trim() })
        .getOne();
      if (!owner) {
        throw new BadRequestException(
          `No DineFlow account uses ${ownerEmail}. Ask the owner to sign up on the website first, then try again.`,
        );
      }
      const plan = await this.activePlan(manager, planCode);
      const membership = await this.tenants.createWithOwner(manager, owner.id, tenantDto);
      const subscription = await startTrial(manager, membership.tenant.id, plan, trialDays, {
        userId: actor.userId,
        reason: `Restaurant created by Balasuriya Group for ${owner.email}`,
      });
      return { tenant: membership.tenant, subscription };
    });
  }

  async suspend(actor: PlatformActor, tenantId: string, reason: string) {
    return this.dataSource.transaction(async (manager) => {
      const sub = await this.lockSubscription(manager, tenantId);
      if (sub.status === SubscriptionStatus.SUSPENDED || sub.status === SubscriptionStatus.CANCELLED) {
        throw new ConflictException(`This restaurant is already ${sub.status.toLowerCase()}`);
      }
      await applyStatus(manager, sub, SubscriptionStatus.SUSPENDED, sub.graceEndsAt, { userId: actor.userId, reason }, { manual: true });
      return sub;
    });
  }

  async reactivate(actor: PlatformActor, tenantId: string, reason: string, now = new Date()) {
    const { graceDays } = this.settings();
    return this.dataSource.transaction(async (manager) => {
      const sub = await this.lockSubscription(manager, tenantId);
      if (sub.status !== SubscriptionStatus.SUSPENDED && sub.status !== SubscriptionStatus.CANCELLED) {
        throw new ConflictException('Only a suspended or cancelled restaurant can be reactivated');
      }
      const target = reactivationTarget(sub, now, graceDays);
      await applyStatus(manager, sub, target.to, target.graceEndsAt, { userId: actor.userId, reason }, { manual: true });
      return sub;
    });
  }

  async cancel(actor: PlatformActor, tenantId: string, reason: string) {
    return this.dataSource.transaction(async (manager) => {
      const sub = await this.lockSubscription(manager, tenantId);
      if (sub.status === SubscriptionStatus.CANCELLED) {
        throw new ConflictException('This restaurant is already cancelled');
      }
      await applyStatus(manager, sub, SubscriptionStatus.CANCELLED, null, { userId: actor.userId, reason }, { manual: true });
      return sub;
    });
  }

  /**
   * Moves a restaurant to another plan, or gives a plan to one that has none.
   * A smaller plan never stops branches or tills that already run; it only
   * blocks adding more (see PlanLimitsService).
   */
  async changePlan(actor: PlatformActor, tenantId: string, dto: ChangePlanDto) {
    const { trialDays } = this.settings();
    return this.dataSource.transaction(async (manager) => {
      const plan = await this.activePlan(manager, dto.planCode);
      const existing = await manager.findOne(SubscriptionEntity, { where: { tenantId }, lock: { mode: 'pessimistic_write' } });
      if (!existing) {
        const sub = await startTrial(manager, tenantId, plan, trialDays, { userId: actor.userId, reason: dto.reason });
        sub.billingPeriod = dto.billingPeriod;
        return manager.save(sub);
      }
      const fromPlan = await manager.findOneOrFail(PlanEntity, { where: { id: existing.planId } });
      if (fromPlan.id === plan.id && existing.billingPeriod === dto.billingPeriod) {
        throw new ConflictException('The restaurant is already on this plan and billing period');
      }
      existing.planId = plan.id;
      existing.plan = plan;
      const fromPeriod = existing.billingPeriod;
      existing.billingPeriod = dto.billingPeriod;
      await manager.save(existing);
      await logEvent(manager, existing, SubscriptionEventType.PLAN_CHANGED, { userId: actor.userId, reason: dto.reason }, {
        data: { fromPlan: fromPlan.code, toPlan: plan.code, fromPeriod, toPeriod: dto.billingPeriod },
      });
      return existing;
    });
  }

  /**
   * Records a bank transfer, cheque or cash payment and extends the paid
   * period. This is Balasuriya Group's income; its invoice is issued from its
   * own accounting system (vendorInvoiceNo), never through the restaurant tax engine.
   */
  async recordPayment(actor: PlatformActor, tenantId: string, dto: RecordPaymentDto, now = new Date()) {
    const { graceDays } = this.settings();
    return this.dataSource.transaction(async (manager) => {
      const sub = await this.lockSubscription(manager, tenantId);
      const plan = await manager.findOneOrFail(PlanEntity, { where: { id: sub.planId } });
      const { start, end } = paidPeriod(sub, sub.billingPeriod, dto.periods, now);

      const payment = await manager.save(
        manager.create(SubscriptionPaymentEntity, {
          tenantId,
          subscriptionId: sub.id,
          amountMinor: dto.amountMinor,
          currencyCode: plan.currencyCode,
          paidOn: dto.paidOn,
          method: dto.method,
          reference: dto.reference?.trim() || null,
          vendorInvoiceNo: dto.vendorInvoiceNo?.trim() || null,
          periodStart: start,
          periodEnd: end,
          recordedBy: actor.userId,
          note: dto.note?.trim() || null,
        }),
      );

      sub.currentPeriodEnd = end;
      sub.reminderSentFor = null;
      await manager.save(sub);
      await logEvent(manager, sub, SubscriptionEventType.PAYMENT_RECORDED, { userId: actor.userId, reason: `Payment recorded (${dto.method})` }, {
        data: {
          paymentId: payment.id,
          amountMinor: dto.amountMinor,
          currencyCode: plan.currencyCode,
          periods: dto.periods,
          billingPeriod: sub.billingPeriod,
          periodStart: start.toISOString(),
          periodEnd: end.toISOString(),
          expectedMinor: (sub.billingPeriod === 'YEARLY' ? plan.yearlyPriceMinor : plan.monthlyPriceMinor) * dto.periods,
        },
      });
      const next = statusAfterPayment(end, now, graceDays);
      await applyStatus(manager, sub, next.to, next.graceEndsAt, { userId: actor.userId, reason: 'Payment received' }, { paymentId: payment.id });
      return { subscription: sub, payment };
    });
  }
}
