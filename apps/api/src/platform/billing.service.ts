import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { PlanSummary, TenantBilling } from '@dineflow/shared-types';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import { PlanLimitsService } from './plan-limits.service.js';
import { SubscriptionEntity } from './entities/subscription.entity.js';
import { SubscriptionPaymentEntity } from './entities/subscription-payment.entity.js';
import type { PlanEntity } from './entities/plan.entity.js';
import { SubscriptionService } from './subscription.service.js';

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

export function planSummary(p: PlanEntity): PlanSummary {
  return {
    id: p.id,
    code: p.code,
    name: p.name,
    currencyCode: p.currencyCode,
    monthlyPriceMinor: p.monthlyPriceMinor,
    yearlyPriceMinor: p.yearlyPriceMinor,
    maxBranches: p.maxBranches,
    maxTerminals: p.maxTerminals,
    features: p.features,
    active: p.active,
    sortOrder: p.sortOrder,
  };
}

/** The restaurant's own view of its subscription (Billing page). Read only. */
@Injectable()
export class BillingService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly limits: PlanLimitsService,
    private readonly subscriptions: SubscriptionService,
  ) {}

  async forTenant(tenantId: string, withPayments: boolean): Promise<TenantBilling> {
    const [tenant, sub, usage] = await Promise.all([
      this.dataSource.getRepository(TenantEntity).findOneOrFail({ where: { id: tenantId } }),
      this.dataSource.getRepository(SubscriptionEntity).findOne({ where: { tenantId }, relations: { plan: true } }),
      this.limits.usage(tenantId),
    ]);
    const payments = withPayments
      ? await this.dataSource.getRepository(SubscriptionPaymentEntity).find({ where: { tenantId }, order: { paidOn: 'DESC', createdAt: 'DESC' } })
      : [];
    return {
      tenantId,
      tenantName: tenant.name,
      status: sub?.status ?? null,
      plan: sub?.plan ? planSummary(sub.plan) : null,
      billingPeriod: sub?.billingPeriod ?? null,
      trialEndsAt: iso(sub?.trialEndsAt),
      currentPeriodEnd: iso(sub?.currentPeriodEnd),
      graceEndsAt: iso(sub?.graceEndsAt),
      usage,
      payments: payments.map((p) => ({
        id: p.id,
        paidOn: p.paidOn,
        amountMinor: p.amountMinor,
        currencyCode: p.currencyCode,
        method: p.method,
        reference: p.reference,
        vendorInvoiceNo: p.vendorInvoiceNo,
        periodStart: p.periodStart.toISOString(),
        periodEnd: p.periodEnd.toISOString(),
      })),
      paymentInstructions: withPayments ? this.subscriptions.settings().paymentInstructions : null,
    };
  }
}
