/**
 * How a voucher affects the bill.
 * - DISCOUNT: a free promotional voucher. The promotion engine takes it off the
 *   price, so the taxable amount goes down (like promotions today).
 * - STORED_VALUE: a gift or corporate voucher that was paid for (or will be
 *   billed to a company). It is a way of paying; the bill is taxed as normal.
 */
export const VoucherKind = {
  Discount: 'DISCOUNT',
  StoredValue: 'STORED_VALUE',
} as const;
export type VoucherKind = (typeof VoucherKind)[keyof typeof VoucherKind];

export const VoucherStatus = {
  Active: 'ACTIVE',
  /** Used up: no balance or no uses left. */
  Redeemed: 'REDEEMED',
  Cancelled: 'CANCELLED',
  Expired: 'EXPIRED',
} as const;
export type VoucherStatus = (typeof VoucherStatus)[keyof typeof VoucherStatus];

/**
 * What a till may do with a voucher when it cannot reach the cloud.
 * - ONLINE_ONLY: never offline.
 * - TERMINAL_LOCKED: only on the one till the voucher is locked to; single use is really enforced.
 * - LIMITED: up to `offlineLimitMinor` per till; a second till may also take it, and the cloud flags that.
 * - TRUST: any cached voucher, conflicts flagged later. For free low-value promotions only.
 */
export const OfflinePolicy = {
  OnlineOnly: 'ONLINE_ONLY',
  TerminalLocked: 'TERMINAL_LOCKED',
  Limited: 'LIMITED',
  Trust: 'TRUST',
} as const;
export type OfflinePolicy = (typeof OfflinePolicy)[keyof typeof OfflinePolicy];

/** A voucher and its campaign's rules, as the cloud or a till's cache holds them. Money in minor units. */
export interface VoucherRules {
  code: string;
  kind: VoucherKind;
  status: VoucherStatus;
  /** Campaign is live (not draft, paused or ended). */
  campaignActive: boolean;
  /** Branch-local dates, YYYY-MM-DD. Null = no limit. */
  startsOn: string | null;
  expiresOn: string | null;
  /** Empty = every branch. */
  branchIds: string[];
  /** Empty = every item. A line counts if its product OR its category is listed. */
  productIds: string[];
  categoryIds: string[];
  /** The bill (before vouchers) must be at least this. 0 = none. */
  minBillMinor: number;
  /** Most that can be taken in one visit. Null = no cap. */
  maxPerVisitMinor: number | null;
  /** STORED_VALUE: whether what is left stays on the voucher (true) or is lost (false). */
  partialUse: boolean;
  /** Times it may be used. Null = until the balance runs out. */
  maxUses: number | null;
  usesCount: number;
  /** STORED_VALUE: what is left. DISCOUNT: 0. */
  balanceMinor: number;
  /** Only this customer may use it. */
  customerId: string | null;
  /** Only this till may use it (set for TERMINAL_LOCKED). */
  lockedTerminalId: string | null;
  offlinePolicy: OfflinePolicy;
  /** LIMITED: most one till may take from it offline. */
  offlineLimitMinor: number;
}

/** One bill line, enough to tell which lines a restricted voucher may pay for. */
export interface BillLine {
  productId: string;
  categoryId: string | null;
  /** What the line costs after its discounts (tax included as the customer pays it). */
  amountMinor: number;
}

export interface RedemptionContext {
  /** Branch-local date, YYYY-MM-DD. */
  today: string;
  branchId: string;
  terminalId: string;
  customerId: string | null;
  /** Bill total before any voucher. */
  billTotalMinor: number;
  /** What is still to pay now (after other payments and vouchers). */
  dueMinor: number;
  lines: BillLine[];
  /** True when the cloud is checking (or the till got an online answer). */
  online: boolean;
  /** Offline only: what this till has already taken from this voucher since its last pull. */
  localUsedMinor?: number;
  localUses?: number;
  /** Offline only: when the till last pulled vouchers (ISO) and the time now (ms). */
  cachePulledAt?: string | null;
  nowMs?: number;
}

export const RefusalReason = {
  NotFound: 'NOT_FOUND',
  CampaignInactive: 'CAMPAIGN_INACTIVE',
  Cancelled: 'CANCELLED',
  UsedUp: 'USED_UP',
  Expired: 'EXPIRED',
  NotStarted: 'NOT_STARTED',
  WrongBranch: 'WRONG_BRANCH',
  WrongCustomer: 'WRONG_CUSTOMER',
  OtherTerminal: 'OTHER_TERMINAL',
  MinBill: 'MIN_BILL',
  NoEligibleItems: 'NO_ELIGIBLE_ITEMS',
  NothingDue: 'NOTHING_DUE',
  NeedsOnline: 'NEEDS_ONLINE',
  OfflineLimitReached: 'OFFLINE_LIMIT_REACHED',
} as const;
export type RefusalReason = (typeof RefusalReason)[keyof typeof RefusalReason];

export type VoucherCheck =
  | {
      ok: true;
      kind: VoucherKind;
      /** STORED_VALUE: amount to take as a VOUCHER payment. DISCOUNT: 0 (the promotion engine works it out). */
      applyMinor: number;
      /** STORED_VALUE: balance left after this visit. */
      balanceAfterMinor: number;
      /** STORED_VALUE without partial use: value that is lost because the bill is smaller. */
      forfeitMinor: number;
      mode: 'ONLINE' | 'OFFLINE';
      /** Things the cashier must see, e.g. "Checked offline". */
      warnings: string[];
    }
  | { ok: false; reason: RefusalReason; message: string };
