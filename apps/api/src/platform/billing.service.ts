import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { PayHereSubscriptionState, type PlanSummary, type SubscriptionInvoiceSummary, type TenantBilling } from '@dineflow/shared-types';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import { PlanLimitsService } from './plan-limits.service.js';
import { SubscriptionEntity } from './entities/subscription.entity.js';
import { SubscriptionPaymentEntity } from './entities/subscription-payment.entity.js';
import { SubscriptionInvoiceEntity } from './entities/subscription-invoice.entity.js';
import type { PlanEntity } from './entities/plan.entity.js';
import { SubscriptionService } from './subscription.service.js';
import { PayHereService } from './payhere.service.js';

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

export function invoiceSummary(inv: SubscriptionInvoiceEntity): SubscriptionInvoiceSummary {
  return {
    id: inv.id,
    invoiceNo: inv.invoiceNo,
    vendorInvoiceNo: inv.vendorInvoiceNo,
    tenantId: inv.tenantId,
    subscriptionId: inv.subscriptionId,
    amountMinor: inv.amountMinor,
    currencyCode: inv.currencyCode,
    periods: inv.periods,
    billingPeriod: inv.billingPeriod,
    periodStart: inv.periodStart.toISOString(),
    periodEnd: inv.periodEnd.toISOString(),
    dueDate: inv.dueDate,
    issuedAt: inv.issuedAt.toISOString(),
    paidAt: iso(inv.paidAt),
    status: inv.status,
    note: inv.note,
    paymentId: inv.paymentId,
  };
}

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
    private readonly payhere: PayHereService,
  ) {}

  async forTenant(tenantId: string, withPayments: boolean): Promise<TenantBilling> {
    const [tenant, sub, usage] = await Promise.all([
      this.dataSource.getRepository(TenantEntity).findOneOrFail({ where: { id: tenantId } }),
      this.dataSource.getRepository(SubscriptionEntity).findOne({ where: { tenantId }, relations: { plan: true } }),
      this.limits.usage(tenantId),
    ]);
    const [payments, invoices] = withPayments
      ? await Promise.all([
          this.dataSource.getRepository(SubscriptionPaymentEntity).find({ where: { tenantId }, order: { paidOn: 'DESC', createdAt: 'DESC' } }),
          this.dataSource.getRepository(SubscriptionInvoiceEntity).find({ where: { tenantId }, order: { issuedAt: 'DESC', createdAt: 'DESC' } }),
        ])
      : [[], []];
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
      invoices: invoices.map(invoiceSummary),
      payments: payments.map((p) => ({
        id: p.id,
        paidOn: p.paidOn,
        amountMinor: p.amountMinor,
        currencyCode: p.currencyCode,
        method: p.method,
        status: p.status,
        reference: p.reference,
        vendorInvoiceNo: p.vendorInvoiceNo,
        invoiceId: p.invoiceId,
        periodStart: p.periodStart.toISOString(),
        periodEnd: p.periodEnd.toISOString(),
      })),
      paymentInstructions: withPayments ? this.subscriptions.settings().paymentInstructions : null,
      payHereAvailable: withPayments && this.payhere.isConfigured(),
      hasPayHereSubscription: sub?.payhereSubscriptionState === PayHereSubscriptionState.ACTIVE,
    };
  }
}
