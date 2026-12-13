/** Voucher shapes the cloud and the tills share (voucher module). Money in minor units. */

export type TillOfflinePolicy = 'ONLINE_ONLY' | 'TERMINAL_LOCKED' | 'LIMITED' | 'TRUST';

/** A campaign's rules, as a till needs them to check a voucher offline. */
export interface TillVoucherCampaign {
  id: string;
  name: string;
  kind: 'DISCOUNT' | 'STORED_VALUE';
  promotionId: string | null;
  startsOn: string | null;
  expiresOn: string | null;
  branchIds: string[];
  productIds: string[];
  categoryIds: string[];
  minBillMinor: number;
  maxPerVisitMinor: number | null;
  partialUse: boolean;
  maxUses: number | null;
  offlinePolicy: TillOfflinePolicy;
  offlineLimitMinor: number;
}

/** One voucher in a till's offline list. The code itself is never sent: only its keyed hash. */
export interface TillVoucherEntry {
  id: string;
  campaignId: string;
  codeHash: string;
  status: string;
  balanceMinor: number;
  usesCount: number;
  customerId: string | null;
  lockedTerminalId: string | null;
  startsOn: string | null;
  expiresOn: string | null;
}

/** GET /sync/vouchers. */
export interface TillVoucherFeed {
  /** False: the restaurant's plan has no vouchers; the till hides voucher payments. */
  enabled: boolean;
  /** HMAC key (hex) the till hashes typed codes with before looking them up. */
  hashKey?: string;
  campaigns: TillVoucherCampaign[];
  vouchers: TillVoucherEntry[];
  /** More vouchers than a till keeps; the rest need the internet. */
  truncated: boolean;
  serverTime: string;
  /** Gift voucher campaigns this till may sell (online only). Missing on older servers. */
  saleCampaigns?: TillVoucherSaleCampaign[];
}

/** A gift voucher campaign a till may sell. faceValueMinor null: the cashier enters the amount. */
export interface TillVoucherSaleCampaign {
  id: string;
  name: string;
  faceValueMinor: number | null;
  expiresOn: string | null;
  partialUse: boolean;
}

/** What the Cloud answers when a till sells a gift voucher (the same answer if it is sent again). */
export interface TillVoucherSale {
  saleId: string;
  status: 'VALID' | 'VOIDED';
  voucherId: string;
  code: string;
  displayCode: string;
  qrPayload: string;
  campaignName: string;
  amountMinor: number;
  balanceMinor: number;
  expiresOn: string | null;
  partialUse: boolean;
}

/** What the cloud says about a voucher for a bill (POST /sync/vouchers/lookup and /reserve). */
export type TillVoucherAnswer = (
  | { ok: true; kind: 'DISCOUNT' | 'STORED_VALUE'; applyMinor: number; balanceAfterMinor: number; forfeitMinor: number; mode: 'ONLINE' | 'OFFLINE'; warnings: string[] }
  | { ok: false; reason: string; message: string }
) & {
  voucher: { code: string; displayCode: string; campaignName: string; kind: 'DISCOUNT' | 'STORED_VALUE'; promotionId: string | null; balanceMinor: number | null; expiresOn: string | null; partialUse: boolean } | null;
  overridable: boolean;
  reservationKey?: string | null;
};
