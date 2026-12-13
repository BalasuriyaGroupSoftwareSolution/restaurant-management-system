import { OfflinePolicy, RefusalReason, VoucherKind, VoucherStatus, type BillLine, type RedemptionContext, type VoucherCheck, type VoucherRules } from './types.js';

/** A till's voucher cache stops working after this long without a pull (same as promotions). */
export const VOUCHER_CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

const MESSAGES: Record<RefusalReason, string> = {
  NOT_FOUND: 'Voucher not found. Check the code, or ask the customer for another voucher.',
  CAMPAIGN_INACTIVE: 'This voucher cannot be used at the moment (its campaign is paused or has ended).',
  CANCELLED: 'This voucher has been cancelled.',
  USED_UP: 'This voucher has already been used.',
  EXPIRED: 'This voucher has expired.',
  NOT_STARTED: 'This voucher cannot be used yet.',
  WRONG_BRANCH: 'This voucher cannot be used at this branch.',
  WRONG_CUSTOMER: 'This voucher belongs to another customer. Select the right customer first.',
  OTHER_TERMINAL: 'This voucher can only be used on the till it was issued to.',
  MIN_BILL: 'The bill is below this voucher’s minimum.',
  NO_ELIGIBLE_ITEMS: 'Nothing on this bill can be paid with this voucher.',
  NOTHING_DUE: 'Nothing is left to pay on this bill.',
  NEEDS_ONLINE: 'This voucher needs the internet to check it. Try again when online, or take another payment.',
  OFFLINE_LIMIT_REACHED: 'This till cannot take more from this voucher while offline. Try again when online.',
};

function refuse(reason: RefusalReason, detail?: string): VoucherCheck {
  return { ok: false, reason, message: detail ? `${MESSAGES[reason]} ${detail}` : MESSAGES[reason] };
}

/** The part of the bill a voucher with product or category limits may pay. */
export function eligibleAmount(lines: BillLine[], rules: Pick<VoucherRules, 'productIds' | 'categoryIds'>): number {
  if (rules.productIds.length === 0 && rules.categoryIds.length === 0) return lines.reduce((s, l) => s + Math.max(0, l.amountMinor), 0);
  const products = new Set(rules.productIds);
  const categories = new Set(rules.categoryIds);
  return lines.filter((l) => products.has(l.productId) || (l.categoryId !== null && categories.has(l.categoryId))).reduce((s, l) => s + Math.max(0, l.amountMinor), 0);
}

export interface OfflineDecision {
  allowed: boolean;
  /** Most the till may take offline now. */
  maxMinor: number;
  reason?: RefusalReason;
}

/** Whether a till may accept this voucher without the cloud, and up to how much. */
export function offlineDecision(rules: VoucherRules, ctx: RedemptionContext): OfflineDecision {
  const pulled = ctx.cachePulledAt ? Date.parse(ctx.cachePulledAt) : NaN;
  if (!Number.isFinite(pulled) || ctx.nowMs === undefined || ctx.nowMs - pulled > VOUCHER_CACHE_MAX_AGE_MS) {
    return { allowed: false, maxMinor: 0, reason: RefusalReason.NeedsOnline };
  }
  const left = Math.max(0, rules.balanceMinor - (ctx.localUsedMinor ?? 0));
  switch (rules.offlinePolicy) {
    case OfflinePolicy.OnlineOnly:
      return { allowed: false, maxMinor: 0, reason: RefusalReason.NeedsOnline };
    case OfflinePolicy.TerminalLocked:
      if (rules.lockedTerminalId !== ctx.terminalId) return { allowed: false, maxMinor: 0, reason: rules.lockedTerminalId ? RefusalReason.OtherTerminal : RefusalReason.NeedsOnline };
      return { allowed: true, maxMinor: left };
    case OfflinePolicy.Limited: {
      const room = Math.max(0, rules.offlineLimitMinor - (ctx.localUsedMinor ?? 0));
      if (room === 0) return { allowed: false, maxMinor: 0, reason: RefusalReason.OfflineLimitReached };
      return { allowed: true, maxMinor: Math.min(left, room) };
    }
    case OfflinePolicy.Trust:
      return { allowed: true, maxMinor: left };
  }
}

/**
 * Checks a voucher against a bill and works out what to take.
 *
 * The cloud runs it on the authoritative voucher row; a till runs it on its
 * cache only when offline (then `offlineDecision` also applies). Order of
 * checks matters: the cashier sees the most useful reason first.
 */
export function checkVoucher(rules: VoucherRules | null, ctx: RedemptionContext): VoucherCheck {
  if (!rules) return refuse(RefusalReason.NotFound);
  if (rules.status === VoucherStatus.Cancelled) return refuse(RefusalReason.Cancelled);
  if (rules.status === VoucherStatus.Redeemed) return refuse(RefusalReason.UsedUp);
  if (rules.status === VoucherStatus.Expired || (rules.expiresOn !== null && ctx.today > rules.expiresOn)) {
    return refuse(RefusalReason.Expired, rules.expiresOn ? `It expired on ${rules.expiresOn}.` : undefined);
  }
  if (!rules.campaignActive) return refuse(RefusalReason.CampaignInactive);
  if (rules.startsOn !== null && ctx.today < rules.startsOn) return refuse(RefusalReason.NotStarted, `It can be used from ${rules.startsOn}.`);
  if (rules.branchIds.length > 0 && !rules.branchIds.includes(ctx.branchId)) return refuse(RefusalReason.WrongBranch);
  if (rules.customerId !== null && rules.customerId !== ctx.customerId) return refuse(RefusalReason.WrongCustomer);
  if (rules.lockedTerminalId !== null && rules.lockedTerminalId !== ctx.terminalId) return refuse(RefusalReason.OtherTerminal);
  const uses = rules.usesCount + (ctx.online ? 0 : (ctx.localUses ?? 0));
  if (rules.maxUses !== null && uses >= rules.maxUses) return refuse(RefusalReason.UsedUp);
  if (ctx.billTotalMinor < rules.minBillMinor) return refuse(RefusalReason.MinBill);

  const warnings: string[] = [];
  let offlineMax = Number.POSITIVE_INFINITY;
  if (!ctx.online) {
    const d = offlineDecision(rules, ctx);
    if (!d.allowed) return refuse(d.reason ?? RefusalReason.NeedsOnline);
    offlineMax = d.maxMinor;
    warnings.push('Checked offline: the cloud will confirm this voucher when the till is back online.');
  }

  if (rules.kind === VoucherKind.Discount) {
    // The promotion engine works out the discount; here only whether it may be used.
    return { ok: true, kind: rules.kind, applyMinor: 0, balanceAfterMinor: 0, forfeitMinor: 0, mode: ctx.online ? 'ONLINE' : 'OFFLINE', warnings };
  }

  const balance = Math.max(0, rules.balanceMinor - (ctx.online ? 0 : (ctx.localUsedMinor ?? 0)));
  if (balance <= 0) return refuse(RefusalReason.UsedUp);
  if (ctx.dueMinor <= 0) return refuse(RefusalReason.NothingDue);
  const eligible = eligibleAmount(ctx.lines, rules);
  if (eligible <= 0) return refuse(RefusalReason.NoEligibleItems);

  const cap = rules.maxPerVisitMinor ?? Number.POSITIVE_INFINITY;
  const apply = Math.min(balance, ctx.dueMinor, eligible, cap, offlineMax);
  if (apply <= 0) return refuse(RefusalReason.OfflineLimitReached);
  if (!ctx.online && apply < Math.min(balance, ctx.dueMinor, eligible, cap)) {
    warnings.push('Only part of the voucher can be used while offline.');
  }

  // Without partial use, whatever is left after this visit is lost; tell the cashier.
  const left = balance - apply;
  const forfeit = rules.partialUse ? 0 : left;
  if (forfeit > 0) warnings.push('This voucher must be used in one visit: the rest of its value will be lost. No change is given.');
  return { ok: true, kind: rules.kind, applyMinor: apply, balanceAfterMinor: rules.partialUse ? left : 0, forfeitMinor: forfeit, mode: ctx.online ? 'ONLINE' : 'OFFLINE', warnings };
}
