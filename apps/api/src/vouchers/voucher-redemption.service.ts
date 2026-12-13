import { BadRequestException, ConflictException, HttpException, HttpStatus, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { DataSource, In, type EntityManager } from 'typeorm';
import { localMoment } from '@dineflow/promotion-core';
import { checkVoucher, formatCode, parseCode, settleRedemptions, type BillLine, type VoucherCheck } from '@dineflow/voucher-core';
import { FeatureKey, type PosOrder, type OrderVoucherUse } from '@dineflow/shared-types';
import { AuditService } from '../audit/audit.service.js';
import { EntitlementsService } from '../entitlements/entitlements.service.js';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import type { TerminalEntity } from '../tenancy/entities/terminal.entity.js';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import type { SalesOrderEntity } from '../sync/entities/sales-order.entity.js';
import { VoucherCampaignEntity, VoucherEntity, VoucherLedgerEntity, VoucherRedemptionEntity, VoucherReservationEntity } from './entities/voucher.entities.js';
import { codeHash, rulesOf, tillHashKey } from './voucher-rules.js';
import { VouchersService } from './vouchers.service.js';

/** An online hold lasts this long; the cashier normally finishes the bill well before. */
export const RESERVATION_MINUTES = 30;
/** Wrong codes one till may try in a minute before it is blocked for a while. */
const WRONG_CODE_LIMIT = 10;
const WRONG_CODE_WINDOW_MS = 60_000;
const WRONG_CODE_BLOCK_MS = 5 * 60_000;
/** Most vouchers one till keeps for offline use. */
export const TILL_VOUCHER_CACHE_MAX = 20_000;
/** Overrides a manager may give on the till. Money and validity limits are never overridable. */
export const OVERRIDABLE = new Set(['MIN_BILL', 'NOT_STARTED', 'WRONG_CUSTOMER', 'NO_ELIGIBLE_ITEMS']);
const GIVEN_BACK = new Set(['REFUNDED', 'VOIDED']);
const RESOLUTIONS = new Set(['ABSORBED', 'BILL_COMPANY', 'STAFF_FOLLOW_UP']);

export interface TillVoucherQuery {
  code: string;
  posOrderId: string;
  billTotalMinor: number;
  dueMinor: number;
  lines: BillLine[];
  customerId?: string | null;
  /** A manager PIN was entered on the till for one of OVERRIDABLE. */
  override?: { staffMemberId: string; reason: string } | null;
}

/**
 * Using vouchers: the till's online check and hold, the offline cache feed,
 * settling what tills report (in the push transaction), refunds and flagged
 * conflicts. The balance only ever changes here and in VouchersService
 * (cancel, correction), always with a ledger line.
 */
@Injectable()
export class VoucherRedemptionService {
  private readonly log = new Logger(VoucherRedemptionService.name);
  private readonly wrongCodes = new Map<string, { count: number; since: number; blockedUntil: number }>();

  constructor(
    private readonly dataSource: DataSource,
    private readonly vouchers: VouchersService,
    private readonly entitlements: EntitlementsService,
    private readonly audit: AuditService,
  ) {}

  /* -------------------------------- till: online ------------------------------- */

  private async todayFor(tenantId: string): Promise<string> {
    const t = await this.dataSource.getRepository(TenantEntity).findOneByOrFail({ id: tenantId });
    return localMoment(new Date(), t.timeZone).date;
  }

  private assertNotBlocked(terminalId: string) {
    const w = this.wrongCodes.get(terminalId);
    if (w && w.blockedUntil > Date.now()) {
      throw new HttpException({ statusCode: 429, code: 'VOUCHER_TRIES', message: 'Too many wrong voucher codes on this till. Wait a few minutes, then try again.' }, HttpStatus.TOO_MANY_REQUESTS);
    }
  }

  private noteWrongCode(terminalId: string) {
    const now = Date.now();
    const w = this.wrongCodes.get(terminalId) ?? { count: 0, since: now, blockedUntil: 0 };
    if (now - w.since > WRONG_CODE_WINDOW_MS) {
      w.count = 0;
      w.since = now;
    }
    w.count++;
    if (w.count >= WRONG_CODE_LIMIT) {
      w.blockedUntil = now + WRONG_CODE_BLOCK_MS;
      w.count = 0;
      w.since = now;
    }
    this.wrongCodes.set(terminalId, w);
  }

  /** Finds a voucher by what the cashier scanned or typed. Null when the code is not a voucher of this tenant. */
  private async findByInput(m: EntityManager, tenantId: string, input: string, lock = false): Promise<VoucherEntity | null> {
    const parsed = parseCode(input);
    if (!parsed.ok) return null;
    return m.findOne(VoucherEntity, { where: { tenantId, code: parsed.code }, ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}) });
  }

  /** Held amounts by other orders that have not run out. */
  private async heldByOthers(m: EntityManager, tenantId: string, voucherId: string, posOrderId: string): Promise<number> {
    const [r] = (await m.query(
      `SELECT coalesce(sum("amountMinor"), 0) AS held FROM voucher_reservation
        WHERE "tenantId" = $1 AND "voucherId" = $2 AND status = 'HELD' AND "expiresAt" > now() AND "posOrderId" <> $3`,
      [tenantId, voucherId, posOrderId],
    )) as { held: string }[];
    return Number(r?.held ?? 0);
  }

  /** Checks a voucher for a bill (cloud is the source of truth). Wrong codes count towards the till's limit. */
  private async evaluate(m: EntityManager, terminal: TerminalEntity, q: TillVoucherQuery, lock: boolean) {
    const today = await this.todayFor(terminal.tenantId);
    const v = await this.findByInput(m, terminal.tenantId, q.code, lock);
    const c = v ? await m.findOne(VoucherCampaignEntity, { where: { tenantId: terminal.tenantId, id: v.campaignId } }) : null;
    if (!v || !c) {
      this.noteWrongCode(terminal.id);
      const parsed = parseCode(q.code);
      // A typing mistake gets its own message, so the cashier checks the code instead of refusing the customer.
      const check: VoucherCheck = parsed.ok ? checkVoucher(null, this.ctxOf(terminal, q, today)) : { ok: false, reason: 'NOT_FOUND', message: parsed.message };
      return { v: null, c: null, check };
    }
    const rules = rulesOf(v, c);
    // Money held for other open bills is not available to this one.
    rules.balanceMinor = Math.max(0, rules.balanceMinor - (await this.heldByOthers(m, terminal.tenantId, v.id, q.posOrderId)));
    let check = checkVoucher(rules, this.ctxOf(terminal, q, today));
    if (!check.ok && q.override && OVERRIDABLE.has(check.reason)) {
      // The till checked the manager's PIN and permission; the cloud records who and why.
      check = checkVoucher(
        {
          ...rules,
          minBillMinor: check.reason === 'MIN_BILL' ? 0 : rules.minBillMinor,
          startsOn: check.reason === 'NOT_STARTED' ? null : rules.startsOn,
          customerId: check.reason === 'WRONG_CUSTOMER' ? null : rules.customerId,
          productIds: check.reason === 'NO_ELIGIBLE_ITEMS' ? [] : rules.productIds,
          categoryIds: check.reason === 'NO_ELIGIBLE_ITEMS' ? [] : rules.categoryIds,
        },
        this.ctxOf(terminal, q, today),
      );
    }
    return { v, c, check };
  }

  private ctxOf(terminal: TerminalEntity, q: TillVoucherQuery, today: string) {
    return {
      today,
      branchId: terminal.branchId,
      terminalId: terminal.id,
      customerId: q.customerId ?? null,
      billTotalMinor: q.billTotalMinor,
      dueMinor: q.dueMinor,
      lines: q.lines ?? [],
      online: true,
    };
  }

  private shown(v: VoucherEntity | null, c: VoucherCampaignEntity | null, check: VoucherCheck) {
    return {
      ...check,
      voucher: v && c
        ? {
            code: v.code,
            displayCode: formatCode(v.code),
            campaignName: c.name,
            kind: c.kind,
            promotionId: c.promotionId,
            balanceMinor: c.kind === 'STORED_VALUE' ? v.balanceMinor : null,
            expiresOn: v.expiresOn ?? c.expiresOn,
            partialUse: c.partialUse,
          }
        : null,
      overridable: !check.ok && OVERRIDABLE.has(check.reason),
    };
  }

  /** The till asks: can this voucher be used on this bill, and for how much? Nothing is held. */
  async lookup(terminal: TerminalEntity, q: TillVoucherQuery) {
    this.assertNotBlocked(terminal.id);
    await this.entitlements.assert(terminal.tenantId, FeatureKey.VOUCHER_BASIC);
    const { v, c, check } = await this.evaluate(this.dataSource.manager, terminal, q, false);
    return this.shown(v, c, check);
  }

  /**
   * Holds a stored-value amount for this bill so another till cannot spend it
   * meanwhile. Safe to send again with the same key. DISCOUNT vouchers are not
   * held (the coupon rules do that), the answer just confirms them.
   */
  async reserve(terminal: TerminalEntity, q: TillVoucherQuery & { amountMinor: number; idempotencyKey: string }) {
    this.assertNotBlocked(terminal.id);
    await this.entitlements.assert(terminal.tenantId, FeatureKey.VOUCHER_BASIC);
    if (!Number.isSafeInteger(q.amountMinor) || q.amountMinor < 0) throw new BadRequestException('Amount is not valid');
    return this.dataSource.transaction(async (m) => {
      const existing = await m.findOne(VoucherReservationEntity, { where: { tenantId: terminal.tenantId, idempotencyKey: q.idempotencyKey } });
      if (existing) {
        if (existing.terminalId !== terminal.id) throw new ConflictException('This hold belongs to another till');
        const v = await m.findOneByOrFail(VoucherEntity, { tenantId: terminal.tenantId, id: existing.voucherId });
        const c = await m.findOneByOrFail(VoucherCampaignEntity, { tenantId: terminal.tenantId, id: v.campaignId });
        return { ...this.shown(v, c, { ok: true, kind: c.kind, applyMinor: existing.amountMinor, balanceAfterMinor: Math.max(0, v.balanceMinor - existing.amountMinor), forfeitMinor: 0, mode: 'ONLINE', warnings: [] }), reservationKey: existing.idempotencyKey, expiresAt: existing.expiresAt, status: existing.status };
      }
      const { v, c, check } = await this.evaluate(m, terminal, q, true);
      if (!check.ok || !v || !c) return { ...this.shown(v, c, check), reservationKey: null };
      if (c.kind === 'DISCOUNT') return { ...this.shown(v, c, check), reservationKey: null };
      // Never hold more than the check allows; the till may ask for less (split payment).
      const amount = Math.min(q.amountMinor || check.applyMinor, check.applyMinor);
      if (amount <= 0) return { ...this.shown(v, c, check), reservationKey: null };
      // One hold per voucher and bill: a new one replaces the old.
      await m.update(VoucherReservationEntity, { tenantId: terminal.tenantId, voucherId: v.id, posOrderId: q.posOrderId, status: 'HELD' }, { status: 'RELEASED' });
      const expiresAt = new Date(Date.now() + RESERVATION_MINUTES * 60_000);
      await m.save(VoucherReservationEntity, m.create(VoucherReservationEntity, { tenantId: terminal.tenantId, voucherId: v.id, idempotencyKey: q.idempotencyKey, terminalId: terminal.id, posOrderId: q.posOrderId, amountMinor: amount, status: 'HELD', expiresAt }));
      return { ...this.shown(v, c, { ...check, applyMinor: amount, balanceAfterMinor: c.partialUse ? v.balanceMinor - amount : 0 }), reservationKey: q.idempotencyKey, expiresAt, status: 'HELD' };
    });
  }

  /** The cashier took the voucher off the bill (or the bill was cancelled). Safe to send again. */
  async release(terminal: TerminalEntity, idempotencyKey: string) {
    const r = await this.dataSource.getRepository(VoucherReservationEntity).findOne({ where: { tenantId: terminal.tenantId, idempotencyKey } });
    if (!r) return { ok: true, released: false };
    if (r.terminalId !== terminal.id) throw new ConflictException('This hold belongs to another till');
    if (r.status === 'HELD') await this.dataSource.getRepository(VoucherReservationEntity).update({ id: r.id }, { status: 'RELEASED' });
    return { ok: true, released: r.status === 'HELD' };
  }

  /* -------------------------------- till: offline ------------------------------ */

  /**
   * Vouchers this till may accept offline: active campaigns that allow it, for
   * this branch. Codes are sent as a keyed hash, so a copied till database does
   * not give away usable codes. TERMINAL_LOCKED ones only go to their till.
   */
  async tillFeed(terminal: TerminalEntity) {
    const enabled = await this.entitlements.has(terminal.tenantId, FeatureKey.VOUCHER_BASIC);
    const serverTime = new Date().toISOString();
    if (!enabled) return { enabled: false, vouchers: [], campaigns: [], truncated: false, serverTime };
    const today = await this.todayFor(terminal.tenantId);
    const campaigns = (await this.dataSource.getRepository(VoucherCampaignEntity).find({ where: { tenantId: terminal.tenantId, status: 'ACTIVE' } })).filter(
      (c) => !c.archivedAt && c.offlinePolicy !== 'ONLINE_ONLY' && (!c.branchIds?.length || c.branchIds.includes(terminal.branchId)) && (!c.expiresOn || c.expiresOn >= today),
    );
    if (!campaigns.length) return { enabled: true, hashKey: tillHashKey(this.vouchers.secret(), terminal.tenantId), vouchers: [], campaigns: [], truncated: false, serverTime };
    const rows = (await this.dataSource.query(
      `SELECT v.id, v."campaignId", v.code, v.status, v."balanceMinor"::bigint AS "balanceMinor", v."usesCount", v."customerId", v."lockedTerminalId", v."startsOn"::text AS "startsOn", v."expiresOn"::text AS "expiresOn"
         FROM voucher v JOIN voucher_campaign c ON c.id = v."campaignId"
        WHERE v."tenantId" = $1 AND v."campaignId" = ANY($2) AND v.status = 'ACTIVE'
          AND (c."offlinePolicy" <> 'TERMINAL_LOCKED' OR v."lockedTerminalId" = $3)
          AND (coalesce(v."expiresOn", c."expiresOn") IS NULL OR coalesce(v."expiresOn", c."expiresOn") >= $4)
        ORDER BY coalesce(v."expiresOn", c."expiresOn") NULLS LAST, v.id
        LIMIT $5`,
      [terminal.tenantId, campaigns.map((c) => c.id), terminal.id, today, TILL_VOUCHER_CACHE_MAX + 1],
    )) as { id: string; campaignId: string; code: string; status: string; balanceMinor: string; usesCount: number; customerId: string | null; lockedTerminalId: string | null; startsOn: string | null; expiresOn: string | null }[];
    const secret = this.vouchers.secret();
    return {
      enabled: true,
      /** The till hashes what the cashier types with this key and looks the hash up in `vouchers`. */
      hashKey: tillHashKey(this.vouchers.secret(), terminal.tenantId),
      campaigns: campaigns.map((c) => ({
        id: c.id,
        name: c.name,
        kind: c.kind,
        promotionId: c.promotionId,
        startsOn: c.startsOn,
        expiresOn: c.expiresOn,
        branchIds: c.branchIds ?? [],
        productIds: c.productIds ?? [],
        categoryIds: c.categoryIds ?? [],
        minBillMinor: c.minBillMinor,
        maxPerVisitMinor: c.maxPerVisitMinor,
        partialUse: c.partialUse,
        maxUses: c.maxUses,
        offlinePolicy: c.offlinePolicy,
        offlineLimitMinor: c.offlineLimitMinor,
      })),
      // Hashed here from the code (never sent), so the till's key and the hashes always match.
      vouchers: rows.slice(0, TILL_VOUCHER_CACHE_MAX).map(({ code, ...r }) => ({ ...r, codeHash: codeHash(secret, terminal.tenantId, code), balanceMinor: Number(r.balanceMinor) })),
      truncated: rows.length > TILL_VOUCHER_CACHE_MAX,
      serverTime,
    };
  }

  /* --------------------------- settling (push transaction) ------------------------ */

  /**
   * Runs inside the push transaction after the order row is saved. Records each
   * voucher payment and discount voucher once (keyed by order and payment), then
   * settles the voucher's balance. Never refuses: problems are flagged.
   */
  async afterOrder(m: EntityManager, row: SalesOrderEntity, order: PosOrder): Promise<void> {
    const uses = order.vouchers ?? [];
    const payments = order.payments ?? [];
    const voucherPayments = payments.filter((p) => p.method === 'VOUCHER' && p.amountMinor > 0 && (p.status === 'APPROVED' || p.status === 'REFUNDED'));
    const refundedIds = new Set(payments.filter((p) => p.amountMinor < 0 && p.refundOf && p.status === 'APPROVED').map((p) => p.refundOf!));
    const couponCodes = order.promotions?.couponCodes ?? [];
    const existing = await m.find(VoucherRedemptionEntity, { where: { tenantId: row.tenantId, salesOrderId: row.id } });
    if (!voucherPayments.length && !couponCodes.length && !existing.length) return;

    const touched = new Set<string>();
    const givenBack = GIVEN_BACK.has(order.status);
    const counted = order.status === 'PAID' || givenBack;

    // Stored value: one redemption per VOUCHER payment.
    for (const p of voucherPayments) {
      const use = uses.find((u) => u.paymentId === p.id);
      const v = await this.findByInput(m, row.tenantId, use?.code ?? p.reference ?? '', true);
      if (!v) continue; // Not a known voucher: the order's payment check shows it; nothing to settle.
      const c = await m.findOneByOrFail(VoucherCampaignEntity, { tenantId: row.tenantId, id: v.campaignId });
      if (c.kind !== 'STORED_VALUE') continue;
      const reversed = (givenBack || refundedIds.has(p.id) || p.status === 'REFUNDED') && c.reverseOnRefund;
      await this.upsertRedemption(m, row, v, c, p.id, p.amountMinor, use, p.takenAt, counted, reversed, existing);
      touched.add(v.id);
    }

    // Discount vouchers: the coupon code on the order's promotions.
    if (couponCodes.length) {
      const codes = couponCodes.map((x) => parseCode(x)).filter((x) => x.ok).map((x) => (x as { code: string }).code);
      const vs = codes.length ? await m.find(VoucherEntity, { where: { tenantId: row.tenantId, code: In(codes) } }) : [];
      for (const v of vs) {
        const c = await m.findOneByOrFail(VoucherCampaignEntity, { tenantId: row.tenantId, id: v.campaignId });
        if (c.kind !== 'DISCOUNT') continue;
        const applied = order.promotions?.applied.find((a) => a.couponCode === v.code) ?? order.promotions?.applied.find((a) => a.promotionId === c.promotionId);
        const use = uses.find((u) => u.code === v.code);
        await this.upsertRedemption(m, row, v, c, `d:${v.code}`, applied?.discountMinor ?? 0, use, use?.appliedAt ?? order.paidAt ?? order.updatedAt, counted, givenBack, existing);
        touched.add(v.id);
      }
    }

    // A payment or code taken off the order on a later version: reverse what it recorded.
    const discountKeys = new Set(couponCodes.map((x) => parseCode(x)).filter((x) => x.ok).map((x) => `d:${(x as { code: string }).code}`));
    for (const r of existing) {
      const still = r.paymentId.startsWith('d:') ? discountKeys.has(r.paymentId) : voucherPayments.some((p) => p.id === r.paymentId);
      if (!still && r.status !== 'REVERSED') {
        await m.update(VoucherRedemptionEntity, { id: r.id }, { status: 'REVERSED', flagReason: null });
        touched.add(r.voucherId);
      }
    }

    // Holds this order used are done.
    const keys = uses.map((u) => u.reservationKey).filter((k): k is string => !!k);
    if (keys.length) await m.update(VoucherReservationEntity, { tenantId: row.tenantId, idempotencyKey: In(keys), status: 'HELD' }, { status: counted ? 'CONSUMED' : 'HELD' });
    if (givenBack) await m.update(VoucherReservationEntity, { tenantId: row.tenantId, posOrderId: order.id, status: 'HELD' }, { status: 'RELEASED' });

    for (const id of touched) await this.resettle(m, row.tenantId, id);
  }

  private async upsertRedemption(
    m: EntityManager,
    row: SalesOrderEntity,
    v: VoucherEntity,
    c: VoucherCampaignEntity,
    paymentId: string,
    amountMinor: number,
    use: OrderVoucherUse | undefined,
    at: string,
    counted: boolean,
    reversed: boolean,
    existing: VoucherRedemptionEntity[],
  ) {
    const prev = existing.find((r) => r.paymentId === paymentId);
    if (!counted && !prev) return; // An open order: nothing is spent until it is paid.
    const base = {
      voucherId: v.id,
      campaignId: c.id,
      branchId: row.branchId,
      terminalId: row.terminalId,
      staffMemberId: use?.appliedBy ?? null,
      appliedMinor: amountMinor,
      redeemedAt: new Date(at),
      mode: use?.mode ?? 'OFFLINE',
      overrideBy: use?.overrideBy ?? null,
      overrideReason: use?.overrideReason ?? null,
    } as const;
    if (prev) {
      await m.update(VoucherRedemptionEntity, { id: prev.id }, { ...base, ...(reversed ? { status: 'REVERSED' as const } : prev.status === 'REVERSED' ? { status: 'VALID' as const } : {}) });
    } else {
      await m.save(VoucherRedemptionEntity, m.create(VoucherRedemptionEntity, { tenantId: row.tenantId, salesOrderId: row.id, paymentId, ...base, status: reversed ? 'REVERSED' : 'VALID' }));
    }
  }

  /**
   * Works a voucher's balance out again from all its redemptions, in till time
   * order, and writes only the differences to the ledger. Late offline sales
   * that the balance no longer covers are FLAGGED; the balance stays >= 0.
   */
  async resettle(m: EntityManager, tenantId: string, voucherId: string): Promise<void> {
    const v = await m.findOneOrFail(VoucherEntity, { where: { tenantId, id: voucherId }, lock: { mode: 'pessimistic_write' } });
    const c = await m.findOneByOrFail(VoucherCampaignEntity, { tenantId, id: v.campaignId });
    const reds = await m.find(VoucherRedemptionEntity, { where: { tenantId, voucherId }, order: { redeemedAt: 'ASC', id: 'ASC' } });
    const flagUpdate = async (r: VoucherRedemptionEntity, status: 'VALID' | 'FLAGGED' | 'REVERSED', covered: number, over: number, reason: string | null) => {
      if (r.status === status && r.coveredMinor === covered && r.overdrawnMinor === over && r.flagReason === reason) return;
      // A manager's resolution stays while the redemption is still flagged.
      const keep = status === 'FLAGGED' && r.status === 'FLAGGED';
      await m.update(VoucherRedemptionEntity, { id: r.id }, { status, coveredMinor: covered, overdrawnMinor: over, flagReason: reason, ...(keep ? {} : { resolution: null, resolutionNote: null, resolvedBy: null, resolvedAt: null }) });
    };

    if (c.kind === 'DISCOUNT') {
      // The coupon rules limit uses; here only the count and status for reports.
      const live = reds.filter((r) => r.status !== 'REVERSED');
      const max = c.maxUses ?? 1;
      for (const [i, r] of live.entries()) await flagUpdate(r, i < max ? 'VALID' : 'FLAGGED', r.appliedMinor, 0, i < max ? null : 'TOO_MANY_USES');
      v.usesCount = live.length;
      if (v.status === 'ACTIVE' || v.status === 'REDEEMED') v.status = live.length >= max ? 'REDEEMED' : 'ACTIVE';
      await m.save(v);
      return;
    }

    if (v.status === 'CANCELLED') {
      // Value cancelled earlier is gone: a sale after cancelling is flagged, a refund does not bring value back.
      const cancelledAt = v.cancelledAt?.getTime() ?? 0;
      for (const r of reds) {
        if (r.status === 'REVERSED') continue;
        if (r.redeemedAt.getTime() >= cancelledAt) await flagUpdate(r, 'FLAGGED', 0, r.appliedMinor, 'CANCELLED');
      }
      v.usesCount = reds.filter((r) => r.status !== 'REVERSED').length;
      await m.save(v);
      return;
    }

    const ledger = await m.find(VoucherLedgerEntity, { where: { tenantId, voucherId } });
    const adjust = ledger.filter((l) => l.type === 'ADJUST').reduce((s, l) => s + l.amountMinor, 0);
    const base = Math.max(0, v.initialMinor + adjust);
    const maxUses = c.partialUse ? c.maxUses : Math.min(c.maxUses ?? 1, 1);
    const settled = settleRedemptions(
      base,
      maxUses,
      reds.map((r) => ({ id: r.id, redeemedAt: r.redeemedAt.toISOString(), amountMinor: r.appliedMinor, reversed: r.status === 'REVERSED' })),
    );
    for (const s of settled.results) {
      const r = reds.find((x) => x.id === s.id)!;
      await flagUpdate(r, s.status, s.coveredMinor, s.overdrawnMinor, s.flagReason);
    }
    // Without partial use the rest is lost after the one visit (told to the cashier on the till).
    const forfeit = !c.partialUse && settled.uses > 0 ? settled.balanceMinor : 0;
    const target = Math.min(v.initialMinor, Math.max(0, settled.balanceMinor - forfeit));

    // Ledger: per redemption and for the forfeit, add only what changed.
    let balance = v.balanceMinor;
    const write = async (type: VoucherLedgerEntity['type'], amount: number, key: string, r: VoucherRedemptionEntity | null, reason: string | null) => {
      balance = Math.min(v.initialMinor, Math.max(0, balance + amount));
      await m.save(VoucherLedgerEntity, m.create(VoucherLedgerEntity, { tenantId, voucherId, type, amountMinor: amount, balanceAfterMinor: balance, key, salesOrderId: r?.salesOrderId ?? null, branchId: r?.branchId ?? null, terminalId: r?.terminalId ?? null, actor: r?.staffMemberId ?? null, occurredAt: r?.redeemedAt ?? new Date(), reason }));
    };
    for (const s of settled.results) {
      const r = reds.find((x) => x.id === s.id)!;
      const lines = ledger.filter((l) => l.key === `red:${r.id}` || l.key.startsWith(`red:${r.id}:`));
      const have = lines.reduce((sum, l) => sum + l.amountMinor, 0);
      const want = -s.coveredMinor;
      if (have !== want) await write(want < have ? 'REDEEM' : 'REVERSE', want - have, lines.length ? `red:${r.id}:${lines.length}` : `red:${r.id}`, r, s.status === 'REVERSED' ? 'Refunded or voided' : null);
    }
    const fLines = ledger.filter((l) => l.key === `forfeit:${v.id}` || l.key.startsWith(`forfeit:${v.id}:`));
    const fHave = fLines.reduce((sum, l) => sum + l.amountMinor, 0);
    if (fHave !== -forfeit) await write('FORFEIT', -forfeit - fHave, fLines.length ? `forfeit:${v.id}:${fLines.length}` : `forfeit:${v.id}`, null, forfeit ? 'Single-visit voucher: the rest of its value is lost' : 'Forfeit undone');

    v.balanceMinor = target;
    v.usesCount = settled.uses;
    if (v.status === 'ACTIVE' || v.status === 'REDEEMED') v.status = target === 0 && settled.uses > 0 ? 'REDEEMED' : 'ACTIVE';
    await m.save(v);
    await m.query(`UPDATE voucher_campaign SET "updatedAt" = now() WHERE id = $1`, [c.id]);
  }

  /* ------------------------------ back office: flags ------------------------------ */

  async listRedemptions(ctx: TenantContext, q: { status?: string; campaignId?: string; voucherId?: string; from?: string; to?: string; limit?: number; offset?: number }) {
    const qb = this.dataSource
      .getRepository(VoucherRedemptionEntity)
      .createQueryBuilder('r')
      .innerJoin(VoucherEntity, 'v', 'v.id = r."voucherId"')
      .innerJoin(VoucherCampaignEntity, 'c', 'c.id = r."campaignId"')
      .leftJoin('sales_order', 'o', 'o.id = r."salesOrderId"')
      .select(['r.*', 'v.code AS code', 'c.name AS "campaignName"', 'c.kind AS kind', 'o."receiptNo" AS "receiptNo"'])
      .where('r."tenantId" = :t', { t: ctx.tenantId });
    if (ctx.branchId) qb.andWhere('r."branchId" = :b', { b: ctx.branchId });
    if (q.status) qb.andWhere('r.status = :s', { s: q.status });
    if (q.status === 'FLAGGED') qb.andWhere('r.resolution IS NULL');
    if (q.campaignId) qb.andWhere('r."campaignId" = :c', { c: q.campaignId });
    if (q.voucherId) qb.andWhere('r."voucherId" = :v', { v: q.voucherId });
    if (q.from) qb.andWhere('r."redeemedAt" >= :from', { from: q.from });
    if (q.to) qb.andWhere(`r."redeemedAt" < (:to::date + 1)`, { to: q.to });
    const total = await qb.getCount();
    const rows = (await qb.orderBy('r."redeemedAt"', 'DESC').limit(Math.min(q.limit ?? 100, 500)).offset(q.offset ?? 0).getRawMany()) as Record<string, unknown>[];
    return {
      total,
      items: rows.map((r) => ({
        id: r.id,
        voucherId: r.voucherId,
        code: r.code,
        displayCode: formatCode(String(r.code)),
        campaignName: r.campaignName,
        kind: r.kind,
        salesOrderId: r.salesOrderId,
        receiptNo: r.receiptNo,
        branchId: r.branchId,
        terminalId: r.terminalId,
        staffMemberId: r.staffMemberId,
        appliedMinor: Number(r.appliedMinor),
        coveredMinor: Number(r.coveredMinor),
        overdrawnMinor: Number(r.overdrawnMinor),
        redeemedAt: r.redeemedAt,
        mode: r.mode,
        status: r.status,
        flagReason: r.flagReason,
        overrideBy: r.overrideBy,
        overrideReason: r.overrideReason,
        resolution: r.resolution,
        resolutionNote: r.resolutionNote,
        resolvedAt: r.resolvedAt,
      })),
    };
  }

  /** A manager decides what happens to a flagged redemption (the sale itself stands). */
  async resolve(ctx: TenantContext, id: string, resolution: string, note: string) {
    if (!RESOLUTIONS.has(resolution)) throw new BadRequestException('Choose how this was settled');
    const why = note?.trim();
    if (!why) throw new BadRequestException('Add a note');
    return this.dataSource.transaction(async (m) => {
      const r = await m.findOne(VoucherRedemptionEntity, { where: { tenantId: ctx.tenantId, id }, lock: { mode: 'pessimistic_write' } });
      if (!r || (ctx.branchId && r.branchId !== ctx.branchId)) throw new NotFoundException('Redemption not found');
      if (r.status !== 'FLAGGED') throw new ConflictException('Only flagged redemptions need a decision');
      await m.update(VoucherRedemptionEntity, { id }, { resolution, resolutionNote: why, resolvedBy: ctx.staffMemberId ?? null, resolvedAt: new Date() });
      await this.audit.record(ctx, { action: 'voucher.redemption_resolved', entityType: 'voucher_redemption', entityId: id, detail: { resolution, note: why, overdrawnMinor: r.overdrawnMinor, flagReason: r.flagReason } }, m);
      return { ok: true };
    });
  }

  /** Holds that ran out are released (also ignored by every check, so this is tidying only). */
  async releaseExpiredHolds(): Promise<number> {
    const res = (await this.dataSource.query(`UPDATE voucher_reservation SET status = 'RELEASED', "updatedAt" = now() WHERE status = 'HELD' AND "expiresAt" < now() RETURNING id`)) as unknown[];
    return Array.isArray(res[0]) ? (res[0] as unknown[]).length : res.length;
  }

  /** Hourly: vouchers past their end date expire (in each tenant's own time zone) and old holds are tidied. Safe to run twice. */
  @Interval('voucher-housekeeping', 60 * 60_000)
  async housekeeping(): Promise<{ expired: number; released: number }> {
    try {
      return { expired: await this.vouchers.expireDue(), released: await this.releaseExpiredHolds() };
    } catch (error) {
      this.log.error(`Voucher housekeeping failed: ${(error as Error).message}`);
      return { expired: 0, released: 0 };
    }
  }
}
