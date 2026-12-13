import { createHmac } from 'node:crypto';
import type { VoucherRules } from '@dineflow/voucher-core';
import type { VoucherCampaignEntity, VoucherEntity } from './entities/voucher.entities.js';

/**
 * The key a tenant's tills hash codes with (derived from the server secret, so
 * one restaurant's key says nothing about another's). Sent to that tenant's
 * tills with the offline voucher list.
 */
export function tillHashKey(secret: string, tenantId: string): string {
  return createHmac('sha256', secret).update(`voucher-till-key:${tenantId}`).digest('hex');
}

/**
 * HMAC-SHA256 of a canonical code with the tenant's till key. Tills cache
 * this instead of codes: a copied till database gives no usable codes, and a
 * till can still recognise a code the customer shows while offline.
 */
export function codeHash(secret: string, tenantId: string, code: string): string {
  return createHmac('sha256', Buffer.from(tillHashKey(secret, tenantId), 'hex')).update(code).digest('hex');
}

/** The rules voucher-core checks, from a voucher and its campaign. A voucher's own dates win. */
export function rulesOf(v: VoucherEntity, c: VoucherCampaignEntity): VoucherRules {
  return {
    code: v.code,
    kind: c.kind,
    status: v.status,
    campaignActive: c.status === 'ACTIVE' && !c.archivedAt,
    startsOn: v.startsOn ?? c.startsOn,
    expiresOn: v.expiresOn ?? c.expiresOn,
    branchIds: c.branchIds ?? [],
    productIds: c.productIds ?? [],
    categoryIds: c.categoryIds ?? [],
    minBillMinor: c.minBillMinor,
    maxPerVisitMinor: c.maxPerVisitMinor,
    partialUse: c.partialUse,
    maxUses: c.maxUses,
    usesCount: v.usesCount,
    balanceMinor: v.balanceMinor,
    customerId: v.customerId,
    lockedTerminalId: v.lockedTerminalId,
    offlinePolicy: c.offlinePolicy,
    offlineLimitMinor: c.offlineLimitMinor,
  };
}

/** Feature keys a campaign needs, by what it is. */
export function featuresFor(c: Pick<VoucherCampaignEntity, 'kind' | 'purpose'>): string[] {
  const keys = ['voucher.basic'];
  if (c.kind === 'DISCOUNT') keys.push('voucher.discount');
  else if (c.purpose === 'CORPORATE') keys.push('voucher.corporate');
  else if (c.purpose === 'EMPLOYEE') keys.push('voucher.corporate', 'voucher.employee_allocation');
  else keys.push('voucher.gift_card');
  return keys;
}

/** Status a voucher should show today (ACTIVE vouchers past their end show EXPIRED). */
export function shownStatus(v: VoucherEntity, c: VoucherCampaignEntity, today: string): string {
  if (v.status !== 'ACTIVE') return v.status;
  const ends = v.expiresOn ?? c.expiresOn;
  return ends && ends < today ? 'EXPIRED' : 'ACTIVE';
}

/** CSV cell: quotes when needed, and defuses spreadsheet formulas. */
export function csvCell(value: unknown): string {
  let s = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function minorToText(minor: number | null | undefined): string {
  if (minor === null || minor === undefined) return '';
  const neg = minor < 0;
  const abs = Math.abs(minor);
  return `${neg ? '-' : ''}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}
