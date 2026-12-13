import type { TillVoucherSale, TillVoucherSaleCampaign } from '@dineflow/shared-types';

/** What the till keeps about a gift voucher it sold. The full code is only on the printed slip. */
export interface LocalVoucherSale {
  id: string;
  shiftId: string;
  campaignId: string;
  campaignName: string;
  amountMinor: number;
  method: 'CASH' | 'CARD';
  status: 'PENDING' | 'SOLD' | 'VOIDED' | 'ABANDONED';
  voucherId: string | null;
  codeLast4: string | null;
  expiresOn: string | null;
  soldBy: string;
  createdAt: string;
  voidedAt: string | null;
  voidReason: string | null;
}

export interface SellVoucherInput {
  campaignId: string;
  amountMinor: number;
  method: 'CASH' | 'CARD';
  issuedTo?: string | null;
  /** Send a PENDING sale again (same id, so the Cloud gives the same voucher). */
  retrySaleId?: string;
}

/** A sale the Cloud confirmed: the till prints the slip from this. */
export interface SoldVoucher {
  sale: LocalVoucherSale;
  voucher: TillVoucherSale;
}

export interface GiftVoucherSaleStatus {
  enabled: boolean;
  canSell: boolean;
  campaigns: TillVoucherSaleCampaign[];
}

/** The Sell gift voucher dialog's answer. pendingSaleId: not confirmed, try again or cancel. */
export type SellGiftVoucherResult =
  | ({ ok: true; printed: boolean; printMessage: string | null } & SoldVoucher)
  | { ok: false; message: string; pendingSaleId: string | null };

export type GiftVoucherVoidResult = { ok: true; sale: LocalVoucherSale } | { ok: false; message: string; needsApproval: boolean };
