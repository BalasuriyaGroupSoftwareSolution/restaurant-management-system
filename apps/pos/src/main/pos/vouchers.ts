import { createHmac } from 'node:crypto';
import { checkVoucher, formatCode, parseCode, type BillLine, type VoucherRules } from '@dineflow/voucher-core';
import type { TillVoucherAnswer, TillVoucherCampaign, TillVoucherEntry, TillVoucherFeed } from '@dineflow/shared-types';
import { getMeta, setMeta, type PosDatabase } from '../db/database.js';
import { localDate } from '../ids.js';
import type { CloudClient, DeviceCredentials } from '../cloud/cloud-client.js';
import type { PosOrder } from '../../shared/orders.js';

/** What the till keeps from the cloud's voucher list. */
export interface CachedVoucher {
  entry: TillVoucherEntry;
  campaign: TillVoucherCampaign;
}

/** The answer the cashier sees, online or offline. */
export type VoucherAnswer = TillVoucherAnswer & { mode: 'ONLINE' | 'OFFLINE' };

/**
 * The till's offline copy of the vouchers it may accept. The whole list is
 * replaced in one transaction. Codes are looked up by their keyed hash.
 */
export class VoucherCache {
  constructor(
    private readonly db: PosDatabase,
    private readonly cloud: CloudClient,
  ) {}

  async pull(creds: DeviceCredentials, now: Date): Promise<void> {
    this.save(await this.cloud.vouchers(creds), now);
  }

  save(feed: TillVoucherFeed, now: Date): void {
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM voucher_cache').run();
      this.db.prepare('DELETE FROM voucher_campaign_cache').run();
      const c = this.db.prepare('INSERT INTO voucher_campaign_cache (id, data) VALUES (?, ?)');
      for (const x of feed.campaigns) c.run(x.id, JSON.stringify(x));
      const v = this.db.prepare('INSERT OR REPLACE INTO voucher_cache (code_hash, id, campaign_id, data) VALUES (?, ?, ?, ?)');
      for (const x of feed.vouchers) v.run(x.codeHash, x.id, x.campaignId, JSON.stringify(x));
      setMeta(this.db, 'vouchers_enabled', feed.enabled ? '1' : '0');
      setMeta(this.db, 'vouchers_hash_key', feed.hashKey ?? null);
      setMeta(this.db, 'vouchers_pulled_at', now.toISOString());
      setMeta(this.db, 'voucher_sale_campaigns', JSON.stringify(feed.saleCampaigns ?? []));
      // The cloud's balances now include every use whose order it has received.
      this.db
        .prepare(`DELETE FROM voucher_local_use WHERE order_id NOT IN (SELECT aggregate_id FROM outbox WHERE status = 'PENDING')`)
        .run();
    })();
  }

  enabled(): boolean {
    return getMeta(this.db, 'vouchers_enabled') === '1';
  }

  pulledAt(): string | null {
    return getMeta(this.db, 'vouchers_pulled_at');
  }

  find(code: string): CachedVoucher | null {
    const key = getMeta(this.db, 'vouchers_hash_key');
    if (!key) return null;
    const hash = createHmac('sha256', Buffer.from(key, 'hex')).update(code).digest('hex');
    const row = this.db.prepare('SELECT data, campaign_id FROM voucher_cache WHERE code_hash = ?').get(hash) as { data: string; campaign_id: string } | undefined;
    if (!row) return null;
    const camp = this.db.prepare('SELECT data FROM voucher_campaign_cache WHERE id = ?').get(row.campaign_id) as { data: string } | undefined;
    if (!camp) return null;
    return { entry: JSON.parse(row.data) as TillVoucherEntry, campaign: JSON.parse(camp.data) as TillVoucherCampaign };
  }

  /** What this till took from a voucher that the cloud does not know about yet. */
  localUse(voucherId: string, exceptOrderId?: string): { amountMinor: number; uses: number } {
    const r = this.db
      .prepare(`SELECT coalesce(sum(amount_minor), 0) AS a, count(*) AS n FROM voucher_local_use WHERE voucher_id = ? AND order_id <> ?`)
      .get(voucherId, exceptOrderId ?? '') as { a: number; n: number };
    return { amountMinor: r.a, uses: r.n };
  }

  addLocalUse(voucherId: string, orderId: string, paymentId: string, amountMinor: number, at: string): void {
    this.db.prepare('INSERT OR REPLACE INTO voucher_local_use (payment_id, voucher_id, order_id, amount_minor, created_at) VALUES (?, ?, ?, ?, ?)').run(paymentId, voucherId, orderId, amountMinor, at);
  }

  /** A refund or void gives the value back. */
  removeLocalUses(orderId: string): void {
    this.db.prepare('DELETE FROM voucher_local_use WHERE order_id = ?').run(orderId);
  }
}

/** The bill lines a voucher check needs (category from the menu; amount as the customer pays it). */
export function billLines(order: PosOrder, categoryOf: (productId: string) => string | null): BillLine[] {
  return order.lines.filter((l) => !l.voidedAt).map((l) => ({ productId: l.productId, categoryId: categoryOf(l.productId), amountMinor: l.totalMinor }));
}

/** The rules voucher-core checks, from the till's cached copy. */
export function cachedRules(v: CachedVoucher, code: string): VoucherRules {
  const c = v.campaign;
  const e = v.entry;
  return {
    code,
    kind: c.kind,
    status: e.status as VoucherRules['status'],
    campaignActive: true,
    startsOn: e.startsOn ?? c.startsOn,
    expiresOn: e.expiresOn ?? c.expiresOn,
    branchIds: c.branchIds,
    productIds: c.productIds,
    categoryIds: c.categoryIds,
    minBillMinor: c.minBillMinor,
    maxPerVisitMinor: c.maxPerVisitMinor,
    partialUse: c.partialUse,
    maxUses: c.maxUses,
    usesCount: e.usesCount,
    balanceMinor: e.balanceMinor,
    customerId: e.customerId,
    lockedTerminalId: e.lockedTerminalId,
    offlinePolicy: c.offlinePolicy,
    offlineLimitMinor: c.offlineLimitMinor,
  };
}

/**
 * Checks a voucher against the till's cache when the cloud cannot be reached.
 * A voucher not in the cache (online-only, too new, or wrong) needs the
 * internet: the till never guesses.
 */
export function offlineAnswer(
  cache: VoucherCache,
  input: { code: string; order: PosOrder; dueMinor: number; lines: BillLine[]; branchId: string; terminalId: string; timeZone: string; now: number; ignoreRules?: string | null },
): VoucherAnswer {
  const parsed = parseCode(input.code);
  if (!parsed.ok) return { ok: false, reason: 'NOT_FOUND', message: parsed.message, voucher: null, overridable: false, mode: 'OFFLINE' };
  const v = cache.find(parsed.code);
  if (!v) {
    return { ok: false, reason: 'NEEDS_ONLINE', message: 'This voucher needs the internet to check it. Try again when online, or take another payment.', voucher: null, overridable: false, mode: 'OFFLINE' };
  }
  const local = cache.localUse(v.entry.id, input.order.id);
  let rules = cachedRules(v, parsed.code);
  if (input.ignoreRules) rules = relax(rules, input.ignoreRules);
  const answer = checkVoucher(rules, {
    today: localDate(new Date(input.now), input.timeZone),
    branchId: input.branchId,
    terminalId: input.terminalId,
    customerId: input.order.customerId ?? null,
    billTotalMinor: input.order.totalMinor,
    dueMinor: input.dueMinor,
    lines: input.lines,
    online: false,
    localUsedMinor: local.amountMinor,
    localUses: local.uses,
    cachePulledAt: cache.pulledAt(),
    nowMs: input.now,
  });
  return {
    ...answer,
    voucher: {
      code: parsed.code,
      displayCode: formatCode(parsed.code),
      campaignName: v.campaign.name,
      kind: v.campaign.kind,
      promotionId: v.campaign.promotionId,
      balanceMinor: v.campaign.kind === 'STORED_VALUE' ? Math.max(0, v.entry.balanceMinor - local.amountMinor) : null,
      expiresOn: v.entry.expiresOn ?? v.campaign.expiresOn,
      partialUse: v.campaign.partialUse,
    },
    overridable: !answer.ok && OVERRIDABLE.has(answer.reason),
    mode: 'OFFLINE',
  };
}

/** Restrictions a manager may override with their PIN (the same list as the cloud). */
export const OVERRIDABLE = new Set(['MIN_BILL', 'NOT_STARTED', 'WRONG_CUSTOMER', 'NO_ELIGIBLE_ITEMS']);

function relax(rules: VoucherRules, reason: string): VoucherRules {
  if (!OVERRIDABLE.has(reason)) return rules;
  return {
    ...rules,
    minBillMinor: reason === 'MIN_BILL' ? 0 : rules.minBillMinor,
    startsOn: reason === 'NOT_STARTED' ? null : rules.startsOn,
    customerId: reason === 'WRONG_CUSTOMER' ? null : rules.customerId,
    productIds: reason === 'NO_ELIGIBLE_ITEMS' ? [] : rules.productIds,
    categoryIds: reason === 'NO_ELIGIBLE_ITEMS' ? [] : rules.categoryIds,
  };
}
