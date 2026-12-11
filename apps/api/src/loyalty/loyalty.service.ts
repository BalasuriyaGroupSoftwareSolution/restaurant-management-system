import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, In, type EntityManager } from 'typeorm';
import type { LoyaltyRules, PosOrder } from '@dineflow/shared-types';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { CustomerEntity } from '../tenancy/entities/customer.entity.js';
import type { SalesOrderEntity } from '../sync/entities/sales-order.entity.js';
import { CustomerStatsEntity } from '../customers/entities/customer-stats.entity.js';
import { AuditService } from '../audit/audit.service.js';
import { generateShortId } from '../utils/id-generator.util.js';
import { LoyaltyAccountEntity, LoyaltyKind, LoyaltyProgramEntity, LoyaltyTransactionEntity, type LoyaltyTier } from './entities/loyalty.entities.js';

export interface LoyaltyProgramInput {
  enabled: boolean;
  spendPerPointMinor: number;
  pointValueMinor: number;
  minRedeemPoints: number;
  maxRedeemBp: number;
  tiers: LoyaltyTier[];
}

const DEFAULTS: LoyaltyProgramInput = { enabled: false, spendPerPointMinor: 10000, pointValueMinor: 100, minRedeemPoints: 100, maxRedeemBp: 5000, tiers: [] };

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
  const whole = (v: unknown, min: number, max: number) => typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max;
  if (!whole(p.spendPerPointMinor, 1, 100_000_000)) out.push('Spend for one point must be more than 0');
  if (!whole(p.pointValueMinor, 1, 100_000_000)) out.push('Value of one point must be more than 0');
  if (!whole(p.minRedeemPoints, 1, 1_000_000)) out.push('Fewest points to use must be 1 or more');
  if (!whole(p.maxRedeemBp, 100, 10_000)) out.push('Share of an order payable by points must be 1% to 100%');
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
  ) {}

  /* --------------------------------- programme -------------------------------- */

  async program(tenantId: string, m: EntityManager = this.dataSource.manager): Promise<LoyaltyProgramInput> {
    const row = await m.findOne(LoyaltyProgramEntity, { where: { tenantId } });
    return row ? { enabled: row.enabled, spendPerPointMinor: row.spendPerPointMinor, pointValueMinor: row.pointValueMinor, minRedeemPoints: row.minRedeemPoints, maxRedeemBp: row.maxRedeemBp, tiers: row.tiers } : { ...DEFAULTS };
  }

  /** What a till needs; null when the programme is off. */
  async rulesForTill(tenantId: string): Promise<LoyaltyRules | null> {
    const p = await this.program(tenantId);
    return p.enabled ? { enabled: true, spendPerPointMinor: p.spendPerPointMinor, pointValueMinor: p.pointValueMinor, minRedeemPoints: p.minRedeemPoints, maxRedeemBp: p.maxRedeemBp } : null;
  }

  async saveProgram(ctx: TenantContext, input: LoyaltyProgramInput): Promise<LoyaltyProgramInput> {
    const clean: LoyaltyProgramInput = {
      enabled: !!input.enabled,
      spendPerPointMinor: input.spendPerPointMinor,
      pointValueMinor: input.pointValueMinor,
      minRedeemPoints: input.minRedeemPoints,
      maxRedeemBp: input.maxRedeemBp,
      tiers: (input.tiers ?? []).map((t) => ({ key: String(t.key ?? '').trim().toUpperCase(), name: String(t.name ?? '').trim(), minSpendMinor: t.minSpendMinor, earnBp: t.earnBp })),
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
        const what = t.kind === LoyaltyKind.Earn ? 'reverse-earn' : 'reverse-redeem';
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
        await this.apply(m, row.tenantId, customerId, LoyaltyKind.Redeem, -used.points, key('redeem'), row.id, null, null);
      }
    }

    const program = await this.program(row.tenantId, m);
    if (!program.enabled || !row.customerId) return;
    const account = await m.findOne(LoyaltyAccountEntity, { where: { tenantId: row.tenantId, customerId: row.customerId } });
    const tier = account?.tier ? program.tiers.find((t) => t.key === account.tier) : null;
    // Points are earned on what the customer paid, after every discount.
    const earned = pointsEarned(row.totalMinor, program.spendPerPointMinor, tier?.earnBp ?? 10000);
    if (earned > 0) await this.apply(m, row.tenantId, row.customerId, LoyaltyKind.Earn, earned, key('earn'), row.id, tier ? `${tier.name} rate` : null, null);
  }

  /* -------------------------------- back office -------------------------------- */

  async adjust(ctx: TenantContext, customerId: string, points: number, reason: string) {
    if (!Number.isSafeInteger(points) || points === 0 || Math.abs(points) > 1_000_000) throw new BadRequestException('Enter a whole number of points, not 0');
    if (!reason?.trim()) throw new BadRequestException('Give a reason');
    const customer = await this.dataSource.getRepository(CustomerEntity).findOne({ where: { tenantId: ctx.tenantId, id: customerId } });
    if (!customer || customer.status === 'ERASED') throw new NotFoundException('Customer not found');
    await this.dataSource.transaction(async (m) => {
      const done = await this.apply(m, ctx.tenantId, customerId, LoyaltyKind.Adjust, points, `adjust:${generateShortId()}`, null, reason.trim(), ctx.staffMemberId);
      await this.audit.record(ctx, { action: 'loyalty.adjust', entityType: 'customer', entityId: customerId, detail: { points, reason: reason.trim(), balanceAfter: done?.balanceAfter } }, m);
    });
    // A new member goes straight into the tier their spending reaches.
    await this.refreshTiers(ctx.tenantId, [customerId]);
    return this.account(ctx, customerId);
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

  /** Balances for tills (customer records). */
  async balances(tenantId: string, customerIds: string[]): Promise<Map<string, { points: number; tier: string | null }>> {
    if (customerIds.length === 0) return new Map();
    const rows = await this.dataSource.getRepository(LoyaltyAccountEntity).find({ where: { tenantId, customerId: In(customerIds) } });
    return new Map(rows.map((r) => [r.customerId, { points: r.points, tier: r.tier }]));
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
    await m.query(
      `UPDATE loyalty_account SET points = $2, "lifetimeEarned" = "lifetimeEarned" + $3, "lifetimeRedeemed" = "lifetimeRedeemed" + $4, "updatedAt" = now() WHERE id = $1`,
      [account!.id, balanceAfter, earned, redeemed],
    );
    const extra = balanceAfter < 0 && kind === LoyaltyKind.Redeem ? 'Balance went below zero (points used on two tills offline?)' : null;
    await m.query(`UPDATE loyalty_transaction SET "balanceAfter" = $2, note = coalesce(note, $3) WHERE id = $1`, [id, balanceAfter, extra]);
    // Tills pull customers changed since their last pull: the new balance reaches them.
    await m.query(`UPDATE customer SET "updatedAt" = now() WHERE id = $1`, [customerId]);
    return { balanceAfter };
  }
}
