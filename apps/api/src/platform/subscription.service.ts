import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, type EntityManager } from 'typeorm';
import { PayHereSubscriptionState, SubscriptionEventType, SubscriptionInvoiceStatus, SubscriptionStatus } from '@dineflow/shared-types';
import { UserEntity } from '../user-domain/user/entities/user.entity.js';
import { TenantService } from '../tenancy/tenants/tenant.service.js';
import { PlanEntity } from './entities/plan.entity.js';
import { SubscriptionEntity } from './entities/subscription.entity.js';
import { SubscriptionPaymentEntity } from './entities/subscription-payment.entity.js';
import { SubscriptionInvoiceEntity } from './entities/subscription-invoice.entity.js';
import { paidPeriod, reactivationTarget, statusAfterPayment } from './lifecycle.js';
import { readPlatformSettings, type PlatformSettings } from './platform-settings.js';
import { applyStatus, logEvent, startTrial } from './subscription-writer.js';
import type { PlatformActor } from './platform-admin.guard.js';
import type { ChangePlanDto, IssueInvoiceDto, PlatformCreateTenantDto, RecordPaymentDto } from './platform.dto.js';

/** Generates a unique human-readable Balasuriya Group subscription invoice number. */
async function nextInvoiceNo(manager: EntityManager, now: Date): Promise<string> {
  const year = now.getUTCFullYear();
  const count = await manager.count(SubscriptionInvoiceEntity);
  return `BG-${year}-${String(count + 1).padStart(4, '0')}-${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
}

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
      if (sub.payhereSubscriptionId) sub.payhereSubscriptionState = PayHereSubscriptionState.STOPPED;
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

  /** Issues an open B2B subscription invoice to a restaurant for upcoming or overdue service. */
  async issueInvoice(actor: PlatformActor, tenantId: string, dto: IssueInvoiceDto, now = new Date()): Promise<SubscriptionInvoiceEntity> {
    return this.dataSource.transaction(async (manager) => {
      const sub = await this.lockSubscription(manager, tenantId);
      const plan = await manager.findOneOrFail(PlanEntity, { where: { id: sub.planId } });
      const { start, end } = paidPeriod(sub, sub.billingPeriod, dto.periods, now);
      const unitMinor = sub.billingPeriod === 'YEARLY' ? plan.yearlyPriceMinor : plan.monthlyPriceMinor;
      const amountMinor = dto.amountMinor ?? unitMinor * dto.periods;
      if (amountMinor <= 0) {
        throw new BadRequestException('Invoice amount must be greater than zero');
      }
      const invoiceNo = await nextInvoiceNo(manager, now);
      const invoice = await manager.save(
        manager.create(SubscriptionInvoiceEntity, {
          tenantId,
          subscriptionId: sub.id,
          invoiceNo,
          vendorInvoiceNo: dto.vendorInvoiceNo?.trim() || null,
          amountMinor,
          currencyCode: plan.currencyCode,
          periods: dto.periods,
          billingPeriod: sub.billingPeriod,
          periodStart: start,
          periodEnd: end,
          dueDate: dto.dueDate,
          issuedAt: now,
          paidAt: null,
          status: SubscriptionInvoiceStatus.OPEN,
          paymentId: null,
          issuedBy: actor.userId,
          note: dto.note?.trim() || null,
        }),
      );
      await logEvent(manager, sub, SubscriptionEventType.INVOICE_ISSUED, { userId: actor.userId, reason: `Invoice ${invoice.invoiceNo} issued` }, {
        data: { invoiceId: invoice.id, invoiceNo: invoice.invoiceNo, amountMinor: invoice.amountMinor, dueDate: invoice.dueDate },
      });
      return invoice;
    });
  }

  async voidInvoice(actor: PlatformActor, tenantId: string, invoiceId: string, reason: string): Promise<SubscriptionInvoiceEntity> {
    return this.dataSource.transaction(async (manager) => {
      const sub = await this.lockSubscription(manager, tenantId);
      const invoice = await manager.findOne(SubscriptionInvoiceEntity, { where: { id: invoiceId, tenantId }, lock: { mode: 'pessimistic_write' } });
      if (!invoice) throw new NotFoundException('Invoice not found');
      if (invoice.status !== SubscriptionInvoiceStatus.OPEN) {
        throw new ConflictException(`Cannot void an invoice that is ${invoice.status.toLowerCase()}`);
      }
      invoice.status = SubscriptionInvoiceStatus.VOID;
      await manager.save(invoice);
      await logEvent(manager, sub, SubscriptionEventType.INVOICE_VOIDED, { userId: actor.userId, reason }, {
        data: { invoiceId: invoice.id, invoiceNo: invoice.invoiceNo },
      });
      return invoice;
    });
  }

  /**
   * Records a bank transfer, cheque or cash payment and extends the paid
   * period. Settles an open subscription_invoice (if invoiceId is given) or
   * records a paid subscription_invoice automatically.
   */
  async recordPayment(actor: PlatformActor, tenantId: string, dto: RecordPaymentDto, now = new Date()) {
    const { graceDays } = this.settings();
    return this.dataSource.transaction(async (manager) => {
      const sub = await this.lockSubscription(manager, tenantId);
      const plan = await manager.findOneOrFail(PlanEntity, { where: { id: sub.planId } });
      const { start, end } = paidPeriod(sub, sub.billingPeriod, dto.periods, now);

      let targetInvoice: SubscriptionInvoiceEntity | null = null;
      if (dto.invoiceId) {
        targetInvoice = await manager.findOne(SubscriptionInvoiceEntity, { where: { id: dto.invoiceId, tenantId }, lock: { mode: 'pessimistic_write' } });
        if (!targetInvoice) throw new NotFoundException('Subscription invoice not found');
        if (targetInvoice.status !== SubscriptionInvoiceStatus.OPEN) {
          throw new ConflictException(`Invoice ${targetInvoice.invoiceNo} is already ${targetInvoice.status.toLowerCase()}`);
        }
      }

      const payment = await manager.save(
        manager.create(SubscriptionPaymentEntity, {
          tenantId,
          subscriptionId: sub.id,
          amountMinor: dto.amountMinor,
          currencyCode: plan.currencyCode,
          paidOn: dto.paidOn,
          method: dto.method,
          reference: dto.reference?.trim() || null,
          vendorInvoiceNo: dto.vendorInvoiceNo?.trim() || targetInvoice?.vendorInvoiceNo || null,
          invoiceId: targetInvoice?.id ?? null,
          periodStart: start,
          periodEnd: end,
          recordedBy: actor.userId,
          note: dto.note?.trim() || null,
        }),
      );

      if (targetInvoice) {
        targetInvoice.status = SubscriptionInvoiceStatus.PAID;
        targetInvoice.paidAt = now;
        targetInvoice.paymentId = payment.id;
        if (dto.vendorInvoiceNo?.trim()) targetInvoice.vendorInvoiceNo = dto.vendorInvoiceNo.trim();
        targetInvoice = await manager.save(targetInvoice);
      } else {
        const invoiceNo = await nextInvoiceNo(manager, now);
        targetInvoice = await manager.save(
          manager.create(SubscriptionInvoiceEntity, {
            tenantId,
            subscriptionId: sub.id,
            invoiceNo,
            vendorInvoiceNo: dto.vendorInvoiceNo?.trim() || null,
            amountMinor: dto.amountMinor,
            currencyCode: plan.currencyCode,
            periods: dto.periods,
            billingPeriod: sub.billingPeriod,
            periodStart: start,
            periodEnd: end,
            dueDate: dto.paidOn,
            issuedAt: now,
            paidAt: now,
            status: SubscriptionInvoiceStatus.PAID,
            paymentId: payment.id,
            issuedBy: actor.userId,
            note: dto.note?.trim() || null,
          }),
        );
        payment.invoiceId = targetInvoice.id;
        await manager.save(payment);
      }

      sub.currentPeriodEnd = end;
      sub.reminderSentFor = null;
      await manager.save(sub);
      await logEvent(manager, sub, SubscriptionEventType.PAYMENT_RECORDED, { userId: actor.userId, reason: `Payment recorded (${dto.method})` }, {
        data: {
          paymentId: payment.id,
          invoiceId: targetInvoice.id,
          invoiceNo: targetInvoice.invoiceNo,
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
      return { subscription: sub, payment, invoice: targetInvoice };
    });
  }
}
