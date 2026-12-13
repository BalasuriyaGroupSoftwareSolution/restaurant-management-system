import { TENANT_HEADER } from '@dineflow/shared-types';
import { API_URL } from '../../../constants';
import { APIMethods } from '../../../API/ApiMethods';

/** Shapes the voucher and corporate API returns (money in minor units). */

export type VoucherKind = 'DISCOUNT' | 'STORED_VALUE';
export type CampaignStatus = 'DRAFT' | 'ACTIVE' | 'PAUSED' | 'ENDED';
export type OfflinePolicy = 'ONLINE_ONLY' | 'TERMINAL_LOCKED' | 'LIMITED' | 'TRUST';

export interface CampaignCounts {
  issued: number;
  unused: number;
  used: number;
  usedUp: number;
  cancelled: number;
  expired: number;
  faceValueMinor: number;
  outstandingMinor: number;
}

export interface Campaign {
  id: string;
  name: string;
  description: string | null;
  kind: VoucherKind;
  purpose: 'GENERAL' | 'GIFT' | 'PROMOTION' | 'CORPORATE' | 'EMPLOYEE';
  funding: 'FREE' | 'PREPAID' | 'POSTPAID';
  status: CampaignStatus;
  promotionId: string | null;
  agreementId: string | null;
  faceValueMinor: number | null;
  branchIds: string[];
  productIds: string[];
  categoryIds: string[];
  minBillMinor: number;
  maxPerVisitMinor: number | null;
  partialUse: boolean;
  maxUses: number | null;
  startsOn: string | null;
  expiresOn: string | null;
  offlinePolicy: OfflinePolicy;
  offlineLimitMinor: number;
  taxTiming: 'REDEMPTION' | 'SALE';
  reverseOnRefund: boolean;
  tillSale?: boolean;
  codePrefix: string | null;
  archivedAt: string | null;
  createdAt: string;
  counts: CampaignCounts;
}

export interface CampaignDetail extends Campaign {
  batches: { id: string; label: string | null; count: number; generated: number; status: string; valueMinor: number | null; expiresOn: string | null; createdAt: string }[];
  promotion: { id: string; name: string; status: string; type: string } | null;
  agreement: { id: string; name: string; model: string; accountName: string | null } | null;
}

export interface Voucher {
  id: string;
  code: string;
  displayCode: string;
  qrPayload: string;
  campaignId: string;
  campaignName: string;
  kind: VoucherKind;
  status: string;
  initialMinor: number;
  balanceMinor: number;
  usesCount: number;
  maxUses: number | null;
  customerId: string | null;
  employeeId: string | null;
  startsOn: string | null;
  expiresOn: string | null;
  issuedTo: string | null;
  note: string | null;
  batchId: string | null;
  cancelReason: string | null;
  createdAt: string;
}

export interface VoucherDetail extends Voucher {
  ledger: { id: string; type: string; amountMinor: number; balanceAfterMinor: number; occurredAt: string; note: string | null; salesOrderId: string | null }[];
  redemptions: { id: string; appliedMinor: number; coveredMinor: number; status: string; mode: string; redeemedAt: string; flagReason: string | null }[];
  discountUses: { salesOrderId: string; businessDate: string; discountMinor: string; status: string }[];
}

export interface Redemption {
  id: string;
  voucherId: string;
  displayCode: string;
  campaignName: string;
  kind: VoucherKind;
  receiptNo: string | null;
  appliedMinor: number;
  coveredMinor: number;
  overdrawnMinor: number;
  redeemedAt: string;
  mode: 'ONLINE' | 'OFFLINE';
  status: string;
  flagReason: string | null;
  overrideBy: string | null;
  overrideReason: string | null;
  resolution: string | null;
  resolutionNote: string | null;
}

/** Badge colour for a campaign status. */
export const STATUS_TONE: Record<string, 'neutral' | 'success' | 'warning'> = { DRAFT: 'neutral', ACTIVE: 'success', PAUSED: 'warning', ENDED: 'neutral' };

export const KIND_TEXT: Record<VoucherKind, string> = { DISCOUNT: 'Discount voucher', STORED_VALUE: 'Gift / money voucher' };
export const OFFLINE_TEXT: Record<OfflinePolicy, string> = {
  ONLINE_ONLY: 'Only when the till is online',
  TERMINAL_LOCKED: 'Offline on one chosen till',
  LIMITED: 'Offline up to a limit per till',
  TRUST: 'Offline with no limit (not recommended)',
};
export const FLAG_TEXT: Record<string, string> = {
  OVERDRAWN: 'Used for more than was left (two tills spent it at the same time)',
  CANCELLED: 'Used after it was cancelled',
  EXPIRED: 'Used after it expired',
  USED_UP: 'Used more times than allowed',
};

/** Downloads a CSV the API sends (with the restaurant header and the login cookie). */
export async function downloadCsv(path: string, tenantId: string, fallbackName: string): Promise<void> {
  const response = await APIMethods.get(`${API_URL}${path}`, { [TENANT_HEADER]: tenantId });
  const text = await response.text();
  if (!response.ok) {
    let message = response.statusText;
    try {
      message = (JSON.parse(text) as { message?: string }).message ?? message;
    } catch {
      /* not JSON */
    }
    throw new Error(message);
  }
  const name = /filename="?([^";]+)"?/.exec(response.headers.get('content-disposition') ?? '')?.[1] ?? fallbackName;
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

/** Today in Sri Lanka, YYYY-MM-DD. */
export function todayLocal(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' });
}
