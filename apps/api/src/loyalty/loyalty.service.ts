import { EntitlementsService } from '../entitlements/entitlements.service.js';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, In, IsNull, type EntityManager } from 'typeorm';
import { FeatureKey, type LoyaltyRewardForTill, type LoyaltyRules, type PosOrder } from '@dineflow/shared-types';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { CustomerEntity } from '../tenancy/entities/customer.entity.js';
import type { SalesOrderEntity } from '../sync/entities/sales-order.entity.js';
import { CustomerStatsEntity } from '../customers/entities/customer-stats.entity.js';
import { AuditService } from '../audit/audit.service.js';
import { generateShortId } from '../utils/id-generator.util.js';
import { birthdayYear, calculateEarn, expiryCutoff, pointsToExpire, ruleProblems, LoyaltyRuleKind, type EarnLine, type LoyaltyRule } from '@dineflow/loyalty-core';
import { VouchersService } from '../vouchers/vouchers.service.js';
import { VoucherCampaignEntity, VoucherEntity, VoucherLedgerEntity } from '../vouchers/entities/voucher.entities.js';
import { LoyaltyAccountEntity, LoyaltyAdjustmentEntity, LoyaltyKind, LoyaltyRewardEntity, LoyaltyProgramEntity, LoyaltyRuleEntity, LoyaltyTransactionEntity, type LoyaltyTier } from './entities/loyalty.entities.js';

export interface LoyaltyProgramInput {
  enabled: boolean;
  spendPerPointMinor: number;
  pointValueMinor: number;
  minRedeemPoints: number;
  maxRedeemBp: number;
  tiers: LoyaltyTier[];
  /** Loyalty v2. Optional on input: missing means "keep the saved value". */
  includeTax?: boolean;
  excludeVoucherPaid?: boolean;
  combine?: 'HIGHEST' | 'ADD';
  maxBonusPerOrder?: number | null;
  expiryMonths?: number | null;
  adjustApprovalPoints?: number | null;
  /** Voucher balance to points: value share in basis points (10000 = same value); null = off. */
  voucherConvertBp?: number | null;
}

export type LoyaltyProgram = Required<LoyaltyProgramInput>;

const DEFAULTS: LoyaltyProgram = {
  enabled: false,
  spendPerPointMinor: 10000,
  pointValueMinor: 100,
  minRedeemPoints: 100,
  maxRedeemBp: 5000,
  tiers: [],
  includeTax: true,
  excludeVoucherPaid: true,
  combine: 'HIGHEST',
  maxBonusPerOrder: null,
  expiryMonths: null,
  adjustApprovalPoints: null,
  voucherConvertBp: null,
};

/** Reasons a manual change can be given, shown in the back office. */
export const ADJUST_REASONS = ['GOODWILL', 'CORRECTION', 'COMPLAINT', 'MIGRATION', 'STAFF_ERROR', 'OTHER'] as const;
const REASON_LABEL: Record<string, string> = { GOODWILL: 'Goodwill', CORRECTION: 'Correction', COMPLAINT: 'Complaint', MIGRATION: 'Moved from old system', STAFF_ERROR: 'Staff error', OTHER: 'Other' };

function reasonText(code: string | null, reason: string): string {
  const label = code ? REASON_LABEL[code] : null;
  return (label ? `${label}: ${reason.trim()}` : reason.trim()).slice(0, 300);
}

export type LoyaltyRewardInput = {
  name: string;
  description?: string;
  kind: 'FREE_ITEM' | 'AMOUNT_OFF';
  pointsCost: number;
  productId?: string | null;
  amountMinor?: number | null;
  branchIds?: string[];
  tierKeys?: string[];
  active?: boolean;
  sortOrder?: number;
};
export type LoyaltyRewardView = LoyaltyRewardForTill & { description: string; active: boolean; sortOrder: number };

const whole = (v: unknown, min: number, max: number) => typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max;

function toTillReward(r: LoyaltyRewardEntity): LoyaltyRewardForTill {
  return { id: r.id, name: r.name, kind: r.kind, pointsCost: r.pointsCost, productId: r.productId, amountMinor: r.amountMinor, branchIds: r.branchIds, tierKeys: r.tierKeys };
}

/** A bonus rule as the API takes it. */
export type LoyaltyRuleInput = Omit<LoyaltyRule, 'id' | 'active'> & { active?: boolean };

function toRule(r: LoyaltyRuleEntity): LoyaltyRule {
  return {
    id: r.id,
    name: r.name,
    kind: r.kind,
    active: r.active,
    multiplierBp: r.multiplierBp,
    bonusPoints: r.bonusPoints,
    productIds: r.productIds ?? [],
    categoryIds: r.categoryIds ?? [],
    branchIds: r.branchIds ?? [],
    tierKeys: r.tierKeys ?? [],
    startsOn: r.startsOn,
    endsOn: r.endsOn,
    days: (r.days ?? []).map(Number),
    windowDays: r.windowDays,
    minSpendMinor: r.minSpendMinor,
  };
}

/** Day of the week (0 = Sunday) of a YYYY-MM-DD business date. */
function weekdayOf(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay();
}

/** Points earned on a paid order: whole points only, times the tier's rate. */
export function pointsEarned(paidMinor: number, spendPerPointMinor: number, earnBp = 10000): number {
  if (paidMinor <= 0) return 0;
  return Math.floor((Math.floor(paidMinor / spendPerPointMinor) * earnBp) / 10000);
}

/** The highest tier whose spend the customer reached, or null. */
export function tierFor(tiers: LoyaltyTier[], spend365Minor: number): LoyaltyTier | null {
  return [...tiers].sort((a, b) => b.minSpendMinor - a.minSpendMinor).find((t) => spend365Minor >= t.minSpendMinor) ?? null;
}

export function loyaltyProblems(p: LoyaltyProgramInput): string[] {
  const out: string[] = [];
  if (!whole(p.spendPerPointMinor, 1, 100_000_000)) out.push('Spend for one point must be more than 0');
  if (!whole(p.pointValueMinor, 1, 100_000_000)) out.push('Value of one point must be more than 0');
  if (!whole(p.minRedeemPoints, 1, 1_000_000)) out.push('Fewest points to use must be 1 or more');
  if (!whole(p.maxRedeemBp, 100, 10_000)) out.push('Share of an order payable by points must be 1% to 100%');
  if (p.combine !== undefined && p.combine !== 'HIGHEST' && p.combine !== 'ADD') out.push('Bonus rules combine as HIGHEST or ADD');
  if (p.maxBonusPerOrder !== undefined && p.maxBonusPerOrder !== null && !whole(p.maxBonusPerOrder, 0, 1_000_000)) out.push('Most bonus points per order must be 0 or more');
  if (p.expiryMonths !== undefined && p.expiryMonths !== null && !whole(p.expiryMonths, 1, 120)) out.push('Points expire after 1 to 120 months, or never');
  if (p.adjustApprovalPoints !== undefined && p.adjustApprovalPoints !== null && !whole(p.adjustApprovalPoints, 1, 1_000_000)) out.push('Approval is needed from 1 point or more, or never');
  if (p.voucherConvertBp !== undefined && p.voucherConvertBp !== null && !whole(p.voucherConvertBp, 100, 30000)) out.push('Voucher to points must give 1% to 300% of the value, or be off');
  if (!Array.isArray(p.tiers) || p.tiers.length > 10) out.push('Up to 10 tiers');
  else {
    const keys = new Set<string>();
    for (const t of p.tiers) {
      if (!t || typeof t.name !== 'string' || !t.name.trim() || t.name.length > 40) out.push('Each tier needs a name (up to 40 letters)');
      if (!/^[A-Z][A-Z0-9_]{1,23}$/.test(String(t?.key ?? ''))) out.push(`Tier code ${String(t?.key)}: capital letters, digits and _`);
      if (keys.has(t?.key)) out.push(`Tier code ${t.key} is used twice`);
      keys.add(t?.key);
      if (!whole(t?.minSpendMinor, 0, 1_000_000_000_00)) out.push(`Tier ${t?.name}: spend must be 0 or more`);
      if (!whole(t?.earnBp, 10000, 50000)) out.push(`Tier ${t?.name}: points rate must be x1 to x5`);
    }
  }
  return out;
}

/**
 * Loyalty points (Stage 10). Optional: nothing happens until a manager
 * switches the programme on.
 *
 * Every change to a balance is a loyalty_transaction with a unique key per
 * tenant (order:<id>:earn, order:<id>:redeem, order:<id>:reverse-earn, ...).
 * The row is inserted first with ON CONFLICT DO NOTHING; only a new row moves
 * the balance, under a row lock on the account, in the same database
 * transaction as the order. So an order processed twice, or by two API
 * servers at once, gives points once.
 */
@Injectable()
export class LoyaltyService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly entitlements: EntitlementsService,
    private readonly vouchers: VouchersService,
  ) {}

  /* --------------------------------- programme -------------------------------- */

  async program(tenantId: string, m: EntityManager = this.dataSource.manager): Promise<LoyaltyProgram> {
    const row = await m.findOne(LoyaltyProgramEntity, { where: { tenantId } });
    return row
      ? {
          enabled: row.enabled,
          spendPerPointMinor: row.spendPerPointMinor,
          pointValueMinor: row.pointValueMinor,
          minRedeemPoints: row.minRedeemPoints,
          maxRedeemBp: row.maxRedeemBp,
          tiers: row.tiers,
          includeTax: row.includeTax,
          excludeVoucherPaid: row.excludeVoucherPaid,
          combine: row.combine,
          maxBonusPerOrder: row.maxBonusPerOrder,
          expiryMonths: row.expiryMonths,
          adjustApprovalPoints: row.adjustApprovalPoints,
          voucherConvertBp: row.voucherConvertBp,
        }
      : { ...DEFAULTS };
  }

  /** What a till needs; null when the programme is off. */
  async rulesForTill(tenantId: string): Promise<LoyaltyRules | null> {
    const p = await this.program(tenantId);
    if (!p.enabled) return null;
    // Rewards reach the till only while the restaurant has Advanced loyalty.
    const rewards = (await this.entitlements.has(tenantId, FeatureKey.LOYALTY_ADVANCED_REWARDS))
      ? (await this.dataSource.getRepository(LoyaltyRewardEntity).find({ where: { tenantId, active: true, archivedAt: IsNull() }, order: { sortOrder: 'ASC', pointsCost: 'ASC' } })).map(toTillReward)
      : [];
    return { enabled: true, spendPerPointMinor: p.spendPerPointMinor, pointValueMinor: p.pointValueMinor, minRedeemPoints: p.minRedeemPoints, maxRedeemBp: p.maxRedeemBp, ...(rewards.length ? { rewards } : {}) };
  }

  async saveProgram(ctx: TenantContext, input: LoyaltyProgramInput): Promise<LoyaltyProgram> {
    const saved = await this.program(ctx.tenantId);
    const clean: LoyaltyProgram = {
      enabled: !!input.enabled,
      spendPerPointMinor: input.spendPerPointMinor,
      pointValueMinor: input.pointValueMinor,
      minRedeemPoints: input.minRedeemPoints,
      maxRedeemBp: input.maxRedeemBp,
      tiers: (input.tiers ?? []).map((t) => ({ key: String(t.key ?? '').trim().toUpperCase(), name: String(t.name ?? '').trim(), minSpendMinor: t.minSpendMinor, earnBp: t.earnBp })),
      includeTax: input.includeTax ?? saved.includeTax,
      excludeVoucherPaid: input.excludeVoucherPaid ?? saved.excludeVoucherPaid,
      combine: input.combine ?? saved.combine,
      maxBonusPerOrder: input.maxBonusPerOrder === undefined ? saved.maxBonusPerOrder : input.maxBonusPerOrder,
      expiryMonths: input.expiryMonths === undefined ? saved.expiryMonths : input.expiryMonths,
      adjustApprovalPoints: input.adjustApprovalPoints === undefined ? saved.adjustApprovalPoints : input.adjustApprovalPoints,
      voucherConvertBp: input.voucherConvertBp === undefined ? saved.voucherConvertBp : input.voucherConvertBp,
    };
    const problems = loyaltyProblems(clean);
    if (problems.length) throw new BadRequestException(problems.join('. '));
    await this.dataSource.transaction(async (m) => {
      const repo = m.getRepository(LoyaltyProgramEntity);
      const row = (await repo.findOne({ where: { tenantId: ctx.tenantId } })) ?? repo.create({ tenantId: ctx.tenantId });
      const before = row.id ? { enabled: row.enabled, spendPerPointMinor: row.spendPerPointMinor, pointValueMinor: row.pointValueMinor } : null;
      Object.assign(row, clean, { updatedBy: ctx.staffMemberId });
      await repo.save(row);
      await this.audit.record(ctx, { action: 'loyalty.settings', entityType: 'loyalty_program', entityId: row.id, detail: { before, after: clean } }, m);
    });
    await this.refreshTiers(ctx.tenantId);
    return this.program(ctx.tenantId);
  }

  /* ------------------------------ orders from tills ------------------------------ */

  /**
   * Called inside the order's sync transaction. PAID: take the points used
   * and give the points earned. REFUNDED or VOIDED: give back what this order
   * took and take back what it gave.
   */
  async afterOrder(m: EntityManager, row: SalesOrderEntity, order: PosOrder): Promise<void> {
    const key = (what: string) => `order:${row.id}:${what}`;
    if (row.status === 'REFUNDED' || row.status === 'VOIDED') {
      const done = await m.find(LoyaltyTransactionEntity, { where: { tenantId: row.tenantId, salesOrderId: row.id } });
      for (const t of done) {
        if (t.kind !== LoyaltyKind.Earn && t.kind !== LoyaltyKind.Redeem) continue;
        // The base lines keep the stage 10 keys, so an order reversed before v2 is never reversed twice.
        const what = t.key === key('earn') ? 'reverse-earn' : t.key === key('redeem') ? 'reverse-redeem' : `reverse-${t.key.startsWith(`order:${row.id}:`) ? t.key.slice(`order:${row.id}:`.length) : t.key}`;
        await this.apply(m, row.tenantId, t.customerId, LoyaltyKind.Reverse, -t.points, key(what), row.id, row.status === 'REFUNDED' ? 'Order refunded' : 'Order voided', null);
      }
      return;
    }
    if (row.status !== 'PAID') return;

    const used = order.loyalty;
    if (used && used.points > 0) {
      // Points belong to the customer the till took them from.
      const owner = await m.findOne(CustomerEntity, { where: { tenantId: row.tenantId, id: used.customerId }, select: { id: true } });
      const customerId = owner?.id ?? row.customerId;
      if (customerId) {
        // The order check refuses a discount worth more than the points.
        await this.apply(m, row.tenantId, customerId, LoyaltyKind.Redeem, -used.points, key('redeem'), row.id, used.rewardName ? `Reward: ${used.rewardName}`.slice(0, 300) : null, null);
      }
    }

    const program = await this.program(row.tenantId, m);
    if (!program.enabled || !row.customerId) return;
    const customerId = row.customerId;
    const account = await m.findOne(LoyaltyAccountEntity, { where: { tenantId: row.tenantId, customerId } });
    const tier = account?.tier ? program.tiers.find((t) => t.key === account.tier) : null;
    // Bonus rules need the Advanced loyalty module; without it only the base rate applies.
    const rulesOn = await this.entitlements.has(row.tenantId, FeatureKey.LOYALTY_ADVANCED_REWARDS);
    const rules = !rulesOn ? [] : (await m.find(LoyaltyRuleEntity, { where: { tenantId: row.tenantId, active: true, archivedAt: IsNull() }, order: { sortOrder: 'ASC', createdAt: 'ASC' } })).map(toRule);

    const customer = await m.findOne(CustomerEntity, { where: { tenantId: row.tenantId, id: customerId }, select: { id: true, dateOfBirth: true } });
    const birthday = customer?.dateOfBirth ? String(customer.dateOfBirth).slice(5, 10) : null;
    const businessDate = String(row.businessDate).slice(0, 10);
    const birthdayKey = birthday ? `birthday:${customerId}:${birthdayYear(businessDate, birthday)}` : null;
    const needs = (kind: LoyaltyRuleKind) => rules.some((r) => r.kind === kind);
    const firstPurchase = needs(LoyaltyRuleKind.FIRST_PURCHASE)
      ? !(await m.exists(LoyaltyTransactionEntity, { where: { tenantId: row.tenantId, customerId, kind: LoyaltyKind.Earn } })) &&
        Number(((await m.query(`SELECT count(*)::int AS n FROM sales_order WHERE "tenantId" = $1 AND "customerId" = $2 AND status = 'PAID' AND id <> $3`, [row.tenantId, customerId, row.id])) as { n: number }[])[0]?.n ?? 0) === 0
      : false;
    const birthdayBonusTaken = birthdayKey && needs(LoyaltyRuleKind.BIRTHDAY) ? await m.exists(LoyaltyTransactionEntity, { where: { tenantId: row.tenantId, key: birthdayKey } }) : false;

    // Categories come from the menu, so a rule on "Drinks" counts every drink.
    const productIds = [...new Set(order.lines.map((l) => l.productId))];
    const categories = needs(LoyaltyRuleKind.PRODUCT_BONUS) && productIds.length
      ? new Map<string, string | null>(((await m.query(`SELECT id, "categoryId" FROM product WHERE "tenantId" = $1 AND id = ANY($2)`, [row.tenantId, productIds])) as { id: string; categoryId: string | null }[]).map((p) => [p.id, p.categoryId]))
      : new Map<string, string | null>();
    const lines: EarnLine[] = order.lines.map((l) => ({ productId: l.productId, categoryId: categories.get(l.productId) ?? null, quantity: l.quantity, totalMinor: l.totalMinor, voided: !!l.voidedAt }));
    const voucherPaidMinor = (order.payments ?? []).filter((p) => (p.method as string) === 'VOUCHER' && p.amountMinor > 0).reduce((sum, p) => sum + p.amountMinor, 0);

    const result = calculateEarn(
      { branchId: row.branchId, businessDate, weekday: weekdayOf(businessDate), totalMinor: row.totalMinor, taxMinor: row.taxMinor, voucherPaidMinor, lines },
      { tierKey: tier?.key ?? null, tierEarnBp: tier?.earnBp ?? 10000, birthday, firstPurchase, birthdayBonusTaken },
      { spendPerPointMinor: program.spendPerPointMinor, includeTax: program.includeTax, excludeVoucherPaid: program.excludeVoucherPaid, combine: program.combine, maxBonusPerOrder: program.maxBonusPerOrder },
      rules,
    );
    // Points are earned on what the customer paid, after every discount.
    if (result.basePoints > 0) await this.apply(m, row.tenantId, customerId, LoyaltyKind.Earn, result.basePoints, key('earn'), row.id, tier ? `${tier.name} rate` : null, null);
    // Each bonus is its own line, so reports show which rule gave what and a refund takes each back.
    for (const b of result.bonuses) {
      const rule = rules.find((r) => r.id === b.ruleId);
      const bonusKey = rule?.kind === LoyaltyRuleKind.BIRTHDAY && birthdayKey ? birthdayKey : key(`bonus:${b.ruleId}`);
      await this.apply(m, row.tenantId, customerId, LoyaltyKind.Earn, b.points, bonusKey, row.id, `Bonus: ${b.name}`, null);
    }
  }

  /* -------------------------------- back office -------------------------------- */

  /**
   * A manual change. Below the restaurant's approval size it is applied at
   * once; at or above it, it waits for a second person (returns pending).
   * Taking away more points than the customer has is refused.
   */
  async adjust(ctx: TenantContext, customerId: string, points: number, reason: string, reasonCode: string | null = null) {
    if (!Number.isSafeInteger(points) || points === 0 || Math.abs(points) > 1_000_000) throw new BadRequestException('Enter a whole number of points, not 0');
    if (!reason?.trim()) throw new BadRequestException('Give a reason');
    const customer = await this.dataSource.getRepository(CustomerEntity).findOne({ where: { tenantId: ctx.tenantId, id: customerId } });
    if (!customer || customer.status === 'ERASED') throw new NotFoundException('Customer not found');
    await this.refuseOverdraw(this.dataSource.manager, ctx.tenantId, customerId, points);
    const program = await this.program(ctx.tenantId);
    if (program.adjustApprovalPoints !== null && Math.abs(points) >= program.adjustApprovalPoints) {
      const row = await this.dataSource.transaction(async (m) => {
        const saved = await m.save(
          LoyaltyAdjustmentEntity,
          m.create(LoyaltyAdjustmentEntity, { tenantId: ctx.tenantId, customerId, points, reason: reason.trim(), reasonCode, status: 'PENDING', requestedBy: ctx.userId }),
        );
        await this.audit.record(ctx, { action: 'loyalty.adjust_requested', entityType: 'customer', entityId: customerId, detail: { adjustmentId: saved.id, points, reasonCode, reason: reason.trim() } }, m);
        return saved;
      });
      return { ...(await this.account(ctx, customerId)), pendingAdjustment: { id: row.id, points, status: row.status } };
    }
    await this.dataSource.transaction(async (m) => {
      const done = await this.apply(m, ctx.tenantId, customerId, LoyaltyKind.Adjust, points, `adjust:${generateShortId()}`, null, reasonText(reasonCode, reason), ctx.staffMemberId);
      await this.audit.record(ctx, { action: 'loyalty.adjust', entityType: 'customer', entityId: customerId, detail: { points, reasonCode, reason: reason.trim(), balanceAfter: done?.balanceAfter } }, m);
    });
    // A new member goes straight into the tier their spending reaches.
    await this.refreshTiers(ctx.tenantId, [customerId]);
    return this.account(ctx, customerId);
  }

  /** Manual changes waiting for approval (or answered), newest first, with the customer's name. */
  async adjustments(ctx: TenantContext, status: string = 'PENDING') {
    return this.dataSource.query(
      `SELECT a.id, a."customerId", c.name AS "customerName", a.points, a."reasonCode", a.reason, a.status, a."requestedBy",
              trim(concat(ru."firstName", ' ', ru."lastName")) AS "requestedByName", a."decidedBy", a."decidedAt", a."decisionNote", a."createdAt"
         FROM loyalty_adjustment a
         JOIN customer c ON c.id = a."customerId" AND c."tenantId" = a."tenantId"
         LEFT JOIN "user" ru ON ru.id = a."requestedBy"
        WHERE a."tenantId" = $1 AND a.status = $2
        ORDER BY a."createdAt" DESC LIMIT 200`,
      [ctx.tenantId, status],
    ) as Promise<unknown[]>;
  }

  /** Approve or reject a waiting change. The person who asked cannot answer their own request. */
  async decideAdjustment(ctx: TenantContext, id: string, approve: boolean, note: string | null) {
    const done = await this.dataSource.transaction(async (m) => {
      const row = await m.findOne(LoyaltyAdjustmentEntity, { where: { tenantId: ctx.tenantId, id }, lock: { mode: 'pessimistic_write' } });
      if (!row) throw new NotFoundException('Request not found');
      if (row.status !== 'PENDING') throw new ConflictException('This request has already been answered');
      if (row.requestedBy === ctx.userId) throw new ForbiddenException('Someone else must approve a change you asked for');
      if (approve) await this.refuseOverdraw(m, ctx.tenantId, row.customerId, row.points);
      Object.assign(row, { status: approve ? 'APPROVED' : 'REJECTED', decidedBy: ctx.userId, decidedAt: new Date(), decisionNote: note?.trim() || null });
      await m.save(row);
      let balanceAfter: number | null = null;
      if (approve) {
        const applied = await this.apply(m, ctx.tenantId, row.customerId, LoyaltyKind.Adjust, row.points, `adjust:${row.id}`, null, reasonText(row.reasonCode, row.reason), ctx.staffMemberId);
        balanceAfter = applied?.balanceAfter ?? null;
      }
      await this.audit.record(ctx, { action: approve ? 'loyalty.adjust_approved' : 'loyalty.adjust_rejected', entityType: 'customer', entityId: row.customerId, detail: { adjustmentId: row.id, points: row.points, note: row.decisionNote, balanceAfter } }, m);
      return row;
    });
    if (approve) await this.refreshTiers(ctx.tenantId, [done.customerId]);
    return { id: done.id, status: done.status };
  }

  /** The person who asked takes the request back. */
  async cancelAdjustment(ctx: TenantContext, id: string) {
    const row = await this.dataSource.getRepository(LoyaltyAdjustmentEntity).findOne({ where: { tenantId: ctx.tenantId, id } });
    if (!row) throw new NotFoundException('Request not found');
    if (row.status !== 'PENDING') throw new ConflictException('This request has already been answered');
    if (row.requestedBy !== ctx.userId) throw new ForbiddenException('Only the person who asked can cancel it');
    await this.dataSource.getRepository(LoyaltyAdjustmentEntity).update({ id, status: 'PENDING' }, { status: 'CANCELLED', decidedBy: ctx.userId, decidedAt: new Date() });
    return { id, status: 'CANCELLED' };
  }

  private async refuseOverdraw(m: EntityManager, tenantId: string, customerId: string, points: number) {
    if (points >= 0) return;
    const account = await m.findOne(LoyaltyAccountEntity, { where: { tenantId, customerId } });
    const balance = account?.points ?? 0;
    if (balance + points < 0) throw new BadRequestException(`The customer has only ${balance} points; you cannot take away ${-points}`);
  }

  async account(ctx: TenantContext, customerId: string) {
    const program = await this.program(ctx.tenantId);
    const account = await this.dataSource.getRepository(LoyaltyAccountEntity).findOne({ where: { tenantId: ctx.tenantId, customerId } });
    const history = await this.dataSource.getRepository(LoyaltyTransactionEntity).find({ where: { tenantId: ctx.tenantId, customerId }, order: { createdAt: 'DESC', id: 'DESC' }, take: 50 });
    const orderIds = [...new Set(history.map((h) => h.salesOrderId).filter((x): x is string => !!x))];
    const receipts = orderIds.length ? new Map<string, string>(((await this.dataSource.query(`SELECT id, "receiptNo" FROM sales_order WHERE id = ANY($1)`, [orderIds])) as { id: string; receiptNo: string }[]).map((r) => [r.id, r.receiptNo])) : new Map<string, string>();
    const tier = account?.tier ? (program.tiers.find((t) => t.key === account.tier) ?? null) : null;
    return {
      enabled: program.enabled,
      member: !!account,
      points: account?.points ?? 0,
      valueMinor: (account?.points ?? 0) * program.pointValueMinor,
      lifetimeEarned: account?.lifetimeEarned ?? 0,
      lifetimeRedeemed: account?.lifetimeRedeemed ?? 0,
      lifetimeExpired: account?.lifetimeExpired ?? 0,
      expiring: account && program.expiryMonths ? await this.expiringSoon(ctx.tenantId, customerId, program.expiryMonths, account.points) : null,
      tier: tier ? { key: tier.key, name: tier.name } : null,
      history: history.map((h) => ({ id: h.id, at: h.createdAt.toISOString(), kind: h.kind, points: h.points, balanceAfter: h.balanceAfter, receiptNo: h.salesOrderId ? (receipts.get(h.salesOrderId) ?? null) : null, note: h.note })),
    };
  }

  /** Totals for the loyalty page. Points not used yet are a cost the restaurant still owes. */
  async report(ctx: TenantContext, days = 30) {
    const program = await this.program(ctx.tenantId);
    const [totals] = (await this.dataSource.query(`SELECT count(*)::int AS members, coalesce(sum(points), 0)::bigint AS points FROM loyalty_account WHERE "tenantId" = $1`, [ctx.tenantId])) as { members: number; points: string }[];
    const recent = (await this.dataSource.query(
      `SELECT kind, coalesce(sum(points), 0)::bigint AS points FROM loyalty_transaction WHERE "tenantId" = $1 AND "createdAt" >= now() - make_interval(days => $2) GROUP BY kind`,
      [ctx.tenantId, days],
    )) as { kind: string; points: string }[];
    const sum = (k: string) => Number(recent.find((r) => r.kind === k)?.points ?? 0);
    const tiers = (await this.dataSource.query(`SELECT tier, count(*)::int AS n FROM loyalty_account WHERE "tenantId" = $1 GROUP BY tier`, [ctx.tenantId])) as { tier: string | null; n: number }[];
    return {
      program,
      members: totals?.members ?? 0,
      outstandingPoints: Number(totals?.points ?? 0),
      outstandingValueMinor: Number(totals?.points ?? 0) * program.pointValueMinor,
      days,
      earned: sum(LoyaltyKind.Earn),
      redeemed: -sum(LoyaltyKind.Redeem),
      reversed: sum(LoyaltyKind.Reverse),
      adjusted: sum(LoyaltyKind.Adjust),
      expired: -sum(LoyaltyKind.Expire),
      byTier: program.tiers.map((t) => ({ key: t.key, name: t.name, members: tiers.find((x) => x.tier === t.key)?.n ?? 0 })),
    };
  }

  /** Puts each member in the tier their last-365-days spend reaches. */
  async refreshTiers(tenantId: string, customerIds?: string[]): Promise<void> {
    const program = await this.program(tenantId);
    const accounts = await this.dataSource.getRepository(LoyaltyAccountEntity).find({ where: { tenantId, ...(customerIds ? { customerId: In(customerIds) } : {}) } });
    if (accounts.length === 0) return;
    const stats = new Map((await this.dataSource.getRepository(CustomerStatsEntity).find({ where: { tenantId, customerId: In(accounts.map((a) => a.customerId)) }, select: { customerId: true, spend365Minor: true } })).map((s) => [s.customerId, s.spend365Minor]));
    const changed: string[] = [];
    for (const a of accounts) {
      const tier = program.enabled ? (tierFor(program.tiers, stats.get(a.customerId) ?? 0)?.key ?? null) : a.tier;
      if (tier !== a.tier) {
        a.tier = tier;
        await this.dataSource.getRepository(LoyaltyAccountEntity).save(a);
        changed.push(a.customerId);
      }
    }
    if (changed.length) await this.dataSource.query(`UPDATE customer SET "updatedAt" = now() WHERE "tenantId" = $1 AND id = ANY($2)`, [tenantId, changed]);
  }

  async refreshAllTiers(): Promise<void> {
    const rows = (await this.dataSource.query(`SELECT "tenantId" FROM loyalty_program WHERE enabled`)) as { tenantId: string }[];
    for (const r of rows) await this.refreshTiers(r.tenantId);
  }

  /* -------------------------------- bonus rules -------------------------------- */

  async listRules(ctx: TenantContext): Promise<LoyaltyRule[]> {
    const rows = await this.dataSource.getRepository(LoyaltyRuleEntity).find({ where: { tenantId: ctx.tenantId, archivedAt: IsNull() }, order: { sortOrder: 'ASC', createdAt: 'ASC' } });
    return rows.map(toRule);
  }

  async saveRule(ctx: TenantContext, id: string | null, input: LoyaltyRuleInput): Promise<LoyaltyRule> {
    const clean: LoyaltyRuleInput = {
      name: String(input.name ?? '').trim(),
      kind: input.kind,
      active: input.active !== false,
      multiplierBp: input.kind === LoyaltyRuleKind.MULTIPLIER ? input.multiplierBp : null,
      bonusPoints: input.kind === LoyaltyRuleKind.MULTIPLIER ? null : input.bonusPoints,
      productIds: input.kind === LoyaltyRuleKind.PRODUCT_BONUS ? [...new Set(input.productIds ?? [])] : [],
      categoryIds: input.kind === LoyaltyRuleKind.PRODUCT_BONUS ? [...new Set(input.categoryIds ?? [])] : [],
      branchIds: [...new Set(input.branchIds ?? [])],
      tierKeys: [...new Set((input.tierKeys ?? []).map((k) => String(k).toUpperCase()))],
      startsOn: input.startsOn || null,
      endsOn: input.endsOn || null,
      days: [...new Set(input.days ?? [])].sort(),
      windowDays: input.kind === LoyaltyRuleKind.BIRTHDAY ? (input.windowDays ?? 0) : null,
      minSpendMinor: input.minSpendMinor ?? 0,
    };
    const problems = ruleProblems({ id: id ?? 'new', ...clean, active: clean.active !== false });
    if (problems.length) throw new BadRequestException(problems.join('. '));
    return this.dataSource.transaction(async (m) => {
      const repo = m.getRepository(LoyaltyRuleEntity);
      // Ids from another restaurant are refused, not silently ignored.
      if (clean.branchIds.length) {
        const [{ n }] = (await m.query(`SELECT count(*)::int AS n FROM branch WHERE "tenantId" = $1 AND id = ANY($2)`, [ctx.tenantId, clean.branchIds])) as { n: number }[];
        if (n !== clean.branchIds.length) throw new BadRequestException('A branch on this rule was not found');
      }
      if (clean.productIds.length) {
        const [{ n }] = (await m.query(`SELECT count(*)::int AS n FROM product WHERE "tenantId" = $1 AND id = ANY($2)`, [ctx.tenantId, clean.productIds])) as { n: number }[];
        if (n !== clean.productIds.length) throw new BadRequestException('An item on this rule was not found');
      }
      if (clean.categoryIds.length) {
        const [{ n }] = (await m.query(`SELECT count(*)::int AS n FROM menu_category WHERE "tenantId" = $1 AND id = ANY($2)`, [ctx.tenantId, clean.categoryIds])) as { n: number }[];
        if (n !== clean.categoryIds.length) throw new BadRequestException('A category on this rule was not found');
      }
      let row: LoyaltyRuleEntity;
      if (id) {
        const found = await repo.findOne({ where: { tenantId: ctx.tenantId, id, archivedAt: IsNull() } });
        if (!found) throw new NotFoundException('Rule not found');
        row = found;
      } else {
        row = repo.create({ tenantId: ctx.tenantId });
      }
      const before = id ? toRule(row) : null;
      Object.assign(row, clean, { updatedBy: ctx.staffMemberId });
      await repo.save(row);
      await this.audit.record(ctx, { action: id ? 'loyalty.rule.update' : 'loyalty.rule.create', entityType: 'loyalty_rule', entityId: row.id, detail: { before, after: clean } }, m);
      return toRule(row);
    });
  }

  /** Rules are archived, never deleted: points already given keep their reason. */
  async archiveRule(ctx: TenantContext, id: string): Promise<void> {
    await this.dataSource.transaction(async (m) => {
      const row = await m.findOne(LoyaltyRuleEntity, { where: { tenantId: ctx.tenantId, id, archivedAt: IsNull() } });
      if (!row) throw new NotFoundException('Rule not found');
      row.archivedAt = new Date();
      row.active = false;
      row.updatedBy = ctx.staffMemberId;
      await m.save(row);
      await this.audit.record(ctx, { action: 'loyalty.rule.archive', entityType: 'loyalty_rule', entityId: id, detail: { name: row.name } }, m);
    });
  }

  /* --------------------------- voucher balance to points -------------------------- */

  /**
   * Turns what is left on a gift or general voucher into the customer's
   * points, at the programme's rate (Advanced loyalty: voucher conversion).
   * The whole balance goes; points are whole, rounded down. Company and
   * promotion vouchers are refused: that money is not the customer's.
   * dryRun shows what would happen without changing anything.
   */
  async convertVoucher(ctx: TenantContext, customerId: string, code: string, dryRun: boolean) {
    const program = await this.program(ctx.tenantId);
    if (!program.enabled) throw new BadRequestException('Switch the loyalty programme on first');
    if (!program.voucherConvertBp) throw new BadRequestException('Voucher to points is off. Set its rate in the loyalty settings.');
    const clean = String(code ?? '').trim().toUpperCase();
    if (!clean) throw new BadRequestException('Enter the voucher code');
    const work = async (m: EntityManager) => {
      const customer = await m.findOne(CustomerEntity, { where: { tenantId: ctx.tenantId, id: customerId }, select: { id: true, name: true } });
      if (!customer) throw new NotFoundException('Customer not found');
      const v = await m.findOne(VoucherEntity, { where: { tenantId: ctx.tenantId, codeHash: this.vouchers.hash(ctx.tenantId, clean) }, lock: dryRun ? undefined : { mode: 'pessimistic_write' } });
      if (!v) throw new NotFoundException('No voucher with that code');
      const c = await m.findOneOrFail(VoucherCampaignEntity, { where: { tenantId: ctx.tenantId, id: v.campaignId } });
      if (c.kind !== 'STORED_VALUE') throw new BadRequestException('Only a voucher with a money balance can become points');
      if (c.purpose !== 'GIFT' && c.purpose !== 'GENERAL') throw new BadRequestException('Company, staff and promotion vouchers cannot become points');
      if (v.status !== 'ACTIVE' && v.status !== 'EXPIRED') throw new ConflictException(v.status === 'CANCELLED' ? 'This voucher is cancelled' : 'This voucher has nothing left on it');
      if (v.customerId && v.customerId !== customerId) throw new ForbiddenException('This voucher belongs to another customer');
      if (v.balanceMinor <= 0) throw new ConflictException('This voucher has nothing left on it');
      const held = await m.query(`SELECT 1 FROM voucher_reservation WHERE "tenantId" = $1 AND "voucherId" = $2 AND status = 'HELD' AND "expiresAt" > now() LIMIT 1`, [ctx.tenantId, v.id]);
      if ((held as unknown[]).length) throw new ConflictException('This voucher is being used on a till right now. Try again in a few minutes.');
      const points = Math.floor((v.balanceMinor * program.voucherConvertBp!) / 10000 / program.pointValueMinor);
      if (points < 1) throw new BadRequestException('The balance is too small to make one point');
      const preview = { voucherId: v.id, code: `****${v.code.slice(-4)}`, balanceMinor: v.balanceMinor, points, pointsValueMinor: points * program.pointValueMinor };
      if (dryRun) return { ...preview, done: false };
      const amount = v.balanceMinor;
      const key = `convert:${v.id}:${generateShortId()}`;
      v.balanceMinor = 0;
      v.status = 'REDEEMED';
      if (!v.customerId) v.customerId = customerId;
      await m.save(v);
      await m.save(VoucherLedgerEntity, m.create(VoucherLedgerEntity, { tenantId: ctx.tenantId, voucherId: v.id, type: 'CONVERT', amountMinor: -amount, balanceAfterMinor: 0, key, actor: ctx.staffMemberId, occurredAt: new Date(), reason: `Turned into ${points} loyalty points` }));
      await m.query(`UPDATE voucher_campaign SET "updatedAt" = now() WHERE id = $1`, [c.id]);
      const applied = await this.apply(m, ctx.tenantId, customerId, LoyaltyKind.Convert, points, key, null, `From voucher ${preview.code}`, ctx.userId);
      await this.audit.record(ctx, { action: 'loyalty.voucher_converted', entityType: 'customer', entityId: customerId, detail: { voucherId: v.id, amountMinor: amount, points, balanceAfter: applied?.balanceAfter } }, m);
      return { ...preview, done: true, balanceAfter: applied?.balanceAfter ?? null };
    };
    if (dryRun) return work(this.dataSource.manager);
    const done = await this.dataSource.transaction(work);
    await this.refreshTiers(ctx.tenantId, [customerId]);
    return done;
  }

  /* ------------------------------ rewards catalogue ----------------------------- */

  async listRewards(ctx: TenantContext): Promise<LoyaltyRewardView[]> {
    const rows = await this.dataSource.getRepository(LoyaltyRewardEntity).find({ where: { tenantId: ctx.tenantId, archivedAt: IsNull() }, order: { sortOrder: 'ASC', pointsCost: 'ASC' } });
    return rows.map((r) => ({ ...toTillReward(r), description: r.description, active: r.active, sortOrder: r.sortOrder }));
  }

  async saveReward(ctx: TenantContext, id: string | null, input: LoyaltyRewardInput): Promise<LoyaltyRewardView> {
    const clean = {
      name: String(input.name ?? '').trim(),
      description: String(input.description ?? '').trim(),
      kind: input.kind,
      pointsCost: input.pointsCost,
      productId: input.kind === 'FREE_ITEM' ? (input.productId ?? null) : null,
      amountMinor: input.kind === 'AMOUNT_OFF' ? (input.amountMinor ?? null) : null,
      branchIds: [...new Set(input.branchIds ?? [])],
      tierKeys: [...new Set((input.tierKeys ?? []).map((k) => String(k).toUpperCase()))],
      active: input.active !== false,
      sortOrder: input.sortOrder ?? 0,
    };
    const problems: string[] = [];
    if (clean.name.length < 2) problems.push('Give the reward a name');
    if (!whole(clean.pointsCost, 1, 10_000_000)) problems.push('Points needed must be 1 or more');
    if (clean.kind === 'FREE_ITEM' && !clean.productId) problems.push('Choose the free item');
    if (clean.kind === 'AMOUNT_OFF' && !whole(clean.amountMinor ?? 0, 1, 100_000_000_00)) problems.push('Give the amount taken off');
    if (problems.length) throw new BadRequestException(problems.join('. '));
    const saved = await this.dataSource.transaction(async (m) => {
      if (clean.branchIds.length) {
        const [{ n }] = (await m.query(`SELECT count(*)::int AS n FROM branch WHERE "tenantId" = $1 AND id = ANY($2)`, [ctx.tenantId, clean.branchIds])) as { n: number }[];
        if (n !== clean.branchIds.length) throw new BadRequestException('A branch on this reward was not found');
      }
      if (clean.productId) {
        const [{ n }] = (await m.query(`SELECT count(*)::int AS n FROM product WHERE "tenantId" = $1 AND id = $2`, [ctx.tenantId, clean.productId])) as { n: number }[];
        if (n !== 1) throw new BadRequestException('The free item was not found');
      }
      const repo = m.getRepository(LoyaltyRewardEntity);
      let row: LoyaltyRewardEntity;
      if (id) {
        const found = await repo.findOne({ where: { tenantId: ctx.tenantId, id, archivedAt: IsNull() } });
        if (!found) throw new NotFoundException('Reward not found');
        row = found;
      } else row = repo.create({ tenantId: ctx.tenantId });
      Object.assign(row, clean, { updatedBy: ctx.staffMemberId });
      row = await repo.save(row);
      await this.audit.record(ctx, { action: id ? 'loyalty.reward.update' : 'loyalty.reward.create', entityType: 'loyalty_reward', entityId: row.id, detail: clean }, m);
      return row;
    });
    return { ...toTillReward(saved), description: saved.description, active: saved.active, sortOrder: saved.sortOrder };
  }

  async archiveReward(ctx: TenantContext, id: string): Promise<void> {
    await this.dataSource.transaction(async (m) => {
      const row = await m.findOne(LoyaltyRewardEntity, { where: { tenantId: ctx.tenantId, id, archivedAt: IsNull() } });
      if (!row) throw new NotFoundException('Reward not found');
      Object.assign(row, { archivedAt: new Date(), active: false, updatedBy: ctx.staffMemberId });
      await m.save(row);
      await this.audit.record(ctx, { action: 'loyalty.reward.archive', entityType: 'loyalty_reward', entityId: id, detail: { name: row.name } }, m);
    });
  }

  /* ----------------------------------- expiry ---------------------------------- */

  private async expiryFigures(m: EntityManager, tenantId: string, customerId: string, cutoff: string) {
    const [f] = (await m.query(
      // A refunded or voided order nets to zero: its lines and their reversals are left out
      // altogether, so taking back new points never eats into old ones.
      `SELECT coalesce(sum(points) FILTER (WHERE points > 0 AND "createdAt" < $3::date), 0)::bigint AS credits,
              coalesce(-sum(points) FILTER (WHERE points < 0), 0)::bigint AS debits
         FROM loyalty_transaction t
        WHERE "tenantId" = $1 AND "customerId" = $2
          AND NOT (kind IN ('EARN', 'REDEEM', 'REVERSE') AND "salesOrderId" IS NOT NULL AND "salesOrderId" IN (
                SELECT r."salesOrderId" FROM loyalty_transaction r
                 WHERE r."tenantId" = $1 AND r."customerId" = $2 AND r.kind = 'REVERSE' AND r."salesOrderId" IS NOT NULL))`,
      [tenantId, customerId, cutoff],
    )) as { credits: string; debits: string }[];
    return { credits: Number(f?.credits ?? 0), debits: Number(f?.debits ?? 0) };
  }

  /** Points that will expire within the next 30 days, so staff can tell the customer. */
  private async expiringSoon(tenantId: string, customerId: string, months: number, balance: number) {
    const in30 = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
    const cutoff = expiryCutoff(in30, months);
    const f = await this.expiryFigures(this.dataSource.manager, tenantId, customerId, cutoff);
    return { points: pointsToExpire({ creditsBeforeCutoff: f.credits, debitsEver: f.debits, balance }), by: in30 };
  }

  /**
   * Expires points older than the restaurant's setting, oldest first. Safe to
   * run more than once a day: the key includes the date, and the expiry line
   * itself counts as used points, so a second run finds nothing left to expire.
   */
  async expireTenant(tenantId: string, today = new Date().toISOString().slice(0, 10)): Promise<number> {
    const program = await this.program(tenantId);
    if (!program.enabled || !program.expiryMonths) return 0;
    const cutoff = expiryCutoff(today, program.expiryMonths);
    const candidates = (await this.dataSource.query(
      `SELECT DISTINCT a."customerId" FROM loyalty_account a
         JOIN loyalty_transaction t ON t."customerId" = a."customerId" AND t."tenantId" = a."tenantId"
        WHERE a."tenantId" = $1 AND a.points > 0 AND t.points > 0 AND t."createdAt" < $2::date`,
      [tenantId, cutoff],
    )) as { customerId: string }[];
    let total = 0;
    for (const { customerId } of candidates) {
      await this.dataSource.transaction(async (m) => {
        const [acc] = (await m.query(`SELECT points FROM loyalty_account WHERE "tenantId" = $1 AND "customerId" = $2 FOR UPDATE`, [tenantId, customerId])) as { points: number }[];
        if (!acc) return;
        const f = await this.expiryFigures(m, tenantId, customerId, cutoff);
        const expire = pointsToExpire({ creditsBeforeCutoff: f.credits, debitsEver: f.debits, balance: acc.points });
        if (expire <= 0) return;
        const done = await this.apply(m, tenantId, customerId, LoyaltyKind.Expire, -expire, `expire:${customerId}:${today}`, null, `Points earned before ${cutoff} expired`, null);
        if (done) total += expire;
      });
    }
    return total;
  }

  async expireAll(): Promise<number> {
    const rows = (await this.dataSource.query(`SELECT "tenantId" FROM loyalty_program WHERE enabled AND "expiryMonths" IS NOT NULL`)) as { tenantId: string }[];
    let total = 0;
    for (const r of rows) total += await this.expireTenant(r.tenantId);
    return total;
  }

  /** Balances for tills (customer records). */
  async balances(tenantId: string, customerIds: string[]): Promise<Map<string, { points: number; tier: string | null }>> {
    if (customerIds.length === 0) return new Map();
    const rows = await this.dataSource.getRepository(LoyaltyAccountEntity).find({ where: { tenantId, customerId: In(customerIds) } });
    return new Map(rows.map((r) => [r.customerId, { points: r.points, tier: r.tier }]));
  }

  /** What promotions need to know about a customer's loyalty: in the programme, and which tier (tier benefits). */
  async promotionFacts(tenantId: string, customerId: string, m: EntityManager = this.dataSource.manager): Promise<{ loyaltyMember: boolean; loyaltyTier: string | null }> {
    const a = await m.findOne(LoyaltyAccountEntity, { where: { tenantId, customerId }, select: { id: true, tier: true } });
    return { loyaltyMember: !!a, loyaltyTier: a?.tier ?? null };
  }

  async isMember(tenantId: string, customerId: string, m: EntityManager = this.dataSource.manager): Promise<boolean> {
    return m.exists(LoyaltyAccountEntity, { where: { tenantId, customerId } });
  }

  /* ---------------------------------- the core --------------------------------- */

  /**
   * Records one change. Returns the transaction, or null when this key was
   * already recorded (nothing changes the second time).
   */
  private async apply(m: EntityManager, tenantId: string, customerId: string, kind: LoyaltyKind, points: number, key: string, salesOrderId: string | null, note: string | null, createdBy: string | null): Promise<{ balanceAfter: number } | null> {
    if (points === 0) return null;
    const id = generateShortId();
    const inserted = (await m.query(
      `INSERT INTO loyalty_transaction (id, "tenantId", "customerId", kind, points, "balanceAfter", "salesOrderId", key, note, "createdBy")
       VALUES ($1, $2, $3, $4, $5, 0, $6, $7, $8, $9) ON CONFLICT ("tenantId", key) DO NOTHING RETURNING id`,
      [id, tenantId, customerId, kind, points, salesOrderId, key, note, createdBy],
    )) as { id: string }[];
    if (inserted.length === 0) return null;
    await m.query(`INSERT INTO loyalty_account (id, "tenantId", "customerId") VALUES ($1, $2, $3) ON CONFLICT ("customerId") DO NOTHING`, [generateShortId(), tenantId, customerId]);
    const [account] = (await m.query(`SELECT id, points FROM loyalty_account WHERE "customerId" = $1 FOR UPDATE`, [customerId])) as { id: string; points: number }[];
    const balanceAfter = account!.points + points;
    const earned = kind === LoyaltyKind.Earn ? points : 0;
    const redeemed = kind === LoyaltyKind.Redeem ? -points : 0;
    const expired = kind === LoyaltyKind.Expire ? -points : 0;
    await m.query(
      `UPDATE loyalty_account SET points = $2, "lifetimeEarned" = "lifetimeEarned" + $3, "lifetimeRedeemed" = "lifetimeRedeemed" + $4, "lifetimeExpired" = "lifetimeExpired" + $5, "updatedAt" = now() WHERE id = $1`,
      [account!.id, balanceAfter, earned, redeemed, expired],
    );
    const extra = balanceAfter < 0 && kind === LoyaltyKind.Redeem ? 'Balance went below zero (points used on two tills offline?)' : null;
    await m.query(`UPDATE loyalty_transaction SET "balanceAfter" = $2, note = coalesce(note, $3) WHERE id = $1`, [id, balanceAfter, extra]);
    // Tills pull customers changed since their last pull: the new balance reaches them.
    await m.query(`UPDATE customer SET "updatedAt" = now() WHERE id = $1`, [customerId]);
    return { balanceAfter };
  }
}
