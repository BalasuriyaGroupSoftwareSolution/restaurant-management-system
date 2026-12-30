import type { PosOrder } from '@dineflow/shared-types';
import type { CustomerDisplayConfig, CustomerDisplayStage, CustomerView } from '../../shared/customer-display.js';

export interface CustomerViewContext {
  businessName: string | null;
  branchName: string | null;
  currencyCode: string;
}

const isBeingSold = (o: PosOrder) => o.status === 'OPEN' || o.status === 'SENT_TO_KITCHEN';

/**
 * What the customer sees for the order on the till. Anything that is not
 * being sold right now (a voided order, or an old sale the cashier opened to
 * reprint or refund) shows the welcome screen instead.
 */
export function customerView(order: PosOrder | null, stage: CustomerDisplayStage, ctx: CustomerViewContext): CustomerView {
  const names = { businessName: ctx.businessName, branchName: ctx.branchName };
  const lines = order?.lines.filter((l) => !l.voidedAt) ?? [];
  const wanted = order && (stage === 'PAID' ? order.status === 'PAID' : isBeingSold(order));
  if (!order || !wanted || lines.length === 0) return { kind: 'IDLE', ...names };

  const approved = order.payments.filter((p) => p.status === 'APPROVED');
  const sum = (values: number[]) => values.reduce((s, n) => s + n, 0);
  const paidMinor = sum(approved.map((p) => p.amountMinor));
  const grossMinor = sum(lines.map((l) => l.quantity * l.unitPriceMinor));
  const serviceChargeMinor = order.serviceCharge?.totalMinor ?? 0;
  return {
    kind: stage,
    ...names,
    currencyCode: ctx.currencyCode,
    receiptNo: order.receiptNo,
    lines: lines.map((l) => ({
      id: l.id,
      quantity: l.quantity,
      name: l.name,
      detail: [l.variantName, ...l.modifiers.map((m) => `+ ${m.name}`)].filter(Boolean).join(', '),
      free: !!l.rewardOf,
      amountMinor: l.quantity * l.unitPriceMinor,
    })),
    itemCount: sum(lines.map((l) => l.quantity)),
    discountMinor: order.discountMinor,
    taxAddedMinor: order.totalMinor - serviceChargeMinor - (grossMinor - order.discountMinor),
    serviceChargeMinor,
    serviceChargeBasisPoints: order.serviceCharge?.basisPoints ?? 0,
    totalMinor: order.totalMinor,
    paidMinor,
    dueMinor: order.totalMinor - paidMinor,
    cashReceivedMinor: sum(approved.filter((p) => p.method === 'CASH').map((p) => p.tenderedMinor ?? p.amountMinor)),
    changeMinor: sum(approved.map((p) => p.changeMinor)),
  };
}

export const CUSTOMER_DISPLAY_OFF: CustomerDisplayConfig = { enabled: false, displayId: null };

export function validCustomerDisplayConfig(input: unknown): CustomerDisplayConfig {
  const v = input as Partial<CustomerDisplayConfig> | null;
  if (typeof v !== 'object' || v === null || typeof v.enabled !== 'boolean') throw new Error('Invalid customer display settings');
  const displayId = v.displayId ?? null;
  if (displayId !== null && !Number.isSafeInteger(displayId)) throw new Error('Invalid customer display settings');
  return { enabled: v.enabled, displayId };
}

/**
 * Which monitor to use. Never the one the till is on: the customer display
 * covers its whole monitor and would hide the till. If the chosen monitor is
 * gone, the only other one is used; with several others it shows nothing
 * rather than cover, say, the kitchen screen.
 */
export function pickCustomerScreen(screenIds: number[], tillScreenId: number, config: CustomerDisplayConfig): number | null {
  if (!config.enabled) return null;
  const others = screenIds.filter((id) => id !== tillScreenId);
  if (config.displayId === null) return others[0] ?? null;
  if (others.includes(config.displayId)) return config.displayId;
  return others.length === 1 && !screenIds.includes(config.displayId) ? others[0]! : null;
}
