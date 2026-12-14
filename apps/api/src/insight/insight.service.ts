import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { assertBranchAccess } from '../tenancy/context/roles.js';
import { BranchEntity } from '../tenancy/entities/branch.entity.js';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import { StaffMemberEntity } from '../tenancy/entities/staff-member.entity.js';
import { SalesOrderEntity } from '../sync/entities/sales-order.entity.js';
import { ProductEntity } from '../catalog/entities/product.entity.js';
import { MenuCategoryEntity } from '../catalog/entities/menu-category.entity.js';
import { AuditService } from '../audit/audit.service.js';
import { StockInsightService } from '../stock-insight/stock-insight.service.js';
import { localDateOf } from '../reservations/zoned-time.js';
import { BranchRegionEntity, RegionEntity } from './insight.entities.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 92;
const DAY_MS = 86_400_000;
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY_MS);
/** Change from before to now in basis points (100 = 1%); null when there was nothing before. */
const changeBp = (now: number, before: number) => (before ? Math.round(((now - before) / before) * 10_000) : null);
const shareBp = (part: number, whole: number) => (whole ? Math.round((part / whole) * 10_000) : 0);
const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
function hourIn(at: Date, timeZone: string): number {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', hour12: false }).format(at)) % 24;
}

type Order = SalesOrderEntity;
export interface Totals {
  orders: number;
  salesMinor: number;
  netMinor: number;
  discountMinor: number;
  refundsMinor: number;
  voidedOrders: number;
  averageOrderMinor: number;
}

function totals(rows: Order[]): Totals {
  const paid = rows.filter((o) => o.status === 'PAID');
  const sales = paid.reduce((s, o) => s + o.totalMinor, 0);
  return {
    orders: paid.length,
    salesMinor: sales,
    netMinor: paid.reduce((s, o) => s + o.netMinor, 0),
    discountMinor: paid.reduce((s, o) => s + o.discountMinor, 0),
    refundsMinor: rows.filter((o) => o.status === 'REFUNDED').reduce((s, o) => s + o.totalMinor, 0),
    voidedOrders: rows.filter((o) => o.status === 'VOIDED').length,
    averageOrderMinor: paid.length ? Math.round(sales / paid.length) : 0,
  };
}
const withChange = (now: Totals, before: Totals) => ({
  ...now,
  previous: before,
  change: { salesBp: changeBp(now.salesMinor, before.salesMinor), ordersBp: changeBp(now.orders, before.orders), averageOrderBp: changeBp(now.averageOrderMinor, before.averageOrderMinor) },
});

/**
 * Phase 6, insight: compare periods and branches, product mix, staff,
 * busy hours, menu engineering and sales forecasts. All of it is read from
 * the orders the tills uploaded. Forecasts are estimates and every point
 * says whether it is ACTUAL or FORECAST.
 */
@Injectable()
export class InsightService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly stock: StockInsightService,
  ) {}

  // ---------- shared loading ----------

  private period(from?: string, to?: string) {
    if (!from || !to || !DATE.test(from) || !DATE.test(to)) throw new BadRequestException('from and to must be YYYY-MM-DD');
    if (to < from) throw new BadRequestException('to is before from');
    if (daysBetween(from, to) >= MAX_DAYS) throw new BadRequestException(`At most ${MAX_DAYS} days at a time`);
    const len = daysBetween(from, to) + 1;
    return { from, to, prevFrom: addDays(from, -len), prevTo: addDays(from, -1), days: len };
  }

  private async scope(ctx: TenantContext, branchId?: string) {
    const tenant = await this.dataSource.getRepository(TenantEntity).findOneByOrFail({ id: ctx.tenantId });
    const repo = this.dataSource.getRepository(BranchEntity);
    let branches: BranchEntity[];
    if (branchId) {
      assertBranchAccess(ctx, branchId);
      const b = await repo.findOneBy({ tenantId: ctx.tenantId, id: branchId });
      if (!b) throw new NotFoundException('Branch not found');
      branches = [b];
    } else {
      branches = ctx.branchId ? await repo.findBy({ tenantId: ctx.tenantId, id: ctx.branchId }) : await repo.find({ where: { tenantId: ctx.tenantId }, order: { name: 'ASC' } });
    }
    if (!branches.length) throw new NotFoundException('No branches');
    return { tenant, branches, tzOf: new Map(branches.map((b) => [b.id, b.timeZone ?? tenant.timeZone])) };
  }

  private orders(tenantId: string, branchIds: string[], from: string, to: string): Promise<Order[]> {
    return this.dataSource
      .getRepository(SalesOrderEntity)
      .createQueryBuilder('o')
      .where('o."tenantId" = :t AND o."branchId" IN (:...b) AND o."businessDate" BETWEEN :from AND :to', { t: tenantId, b: branchIds, from, to })
      .getMany();
  }

  // ---------- compare periods and branches ----------

  /** This period against the one just before it, for the whole business, each branch and each region. */
  async compare(ctx: TenantContext, from?: string, to?: string, branchId?: string) {
    const p = this.period(from, to);
    const { tenant, branches } = await this.scope(ctx, branchId);
    const ids = branches.map((b) => b.id);
    const [now, before] = await Promise.all([this.orders(ctx.tenantId, ids, p.from, p.to), this.orders(ctx.tenantId, ids, p.prevFrom, p.prevTo)]);
    const links = await this.dataSource.getRepository(BranchRegionEntity).findBy({ tenantId: ctx.tenantId, branchId: In(ids) });
    const regions = links.length ? await this.dataSource.getRepository(RegionEntity).findBy({ tenantId: ctx.tenantId, id: In([...new Set(links.map((l) => l.regionId))]) }) : [];
    const regionOf = new Map(links.map((l) => [l.branchId, l.regionId]));
    const byBranch = branches.map((b) => {
      const t = withChange(
        totals(now.filter((o) => o.branchId === b.id)),
        totals(before.filter((o) => o.branchId === b.id)),
      );
      return { branchId: b.id, name: b.name, code: b.code, regionId: regionOf.get(b.id) ?? null, ...t };
    });
    const whole = totals(now);
    const byRegion = regions
      .map((r) => {
        const inRegion = new Set(links.filter((l) => l.regionId === r.id).map((l) => l.branchId));
        return { regionId: r.id, name: r.name, branches: inRegion.size, ...withChange(totals(now.filter((o) => inRegion.has(o.branchId))), totals(before.filter((o) => inRegion.has(o.branchId)))) };
      })
      .sort((a, b) => b.salesMinor - a.salesMinor);
    // Sales per day, this period and the one before, laid side by side.
    const day = (rows: Order[], d: string) => rows.filter((o) => o.status === 'PAID' && o.businessDate === d).reduce((s, o) => s + o.totalMinor, 0);
    const byDay = Array.from({ length: p.days }, (_, i) => ({ date: addDays(p.from, i), salesMinor: day(now, addDays(p.from, i)), previousDate: addDays(p.prevFrom, i), previousSalesMinor: day(before, addDays(p.prevFrom, i)) }));
    return {
      from: p.from,
      to: p.to,
      previousFrom: p.prevFrom,
      previousTo: p.prevTo,
      currencyCode: tenant.currencyCode,
      total: withChange(whole, totals(before)),
      byBranch: byBranch.map((b) => ({ ...b, shareBp: shareBp(b.salesMinor, whole.salesMinor) })).sort((a, b) => b.salesMinor - a.salesMinor),
      byRegion,
      byDay,
    };
  }

  // ---------- product mix ----------

  async products(ctx: TenantContext, from?: string, to?: string, branchId?: string) {
    const p = this.period(from, to);
    const { branches } = await this.scope(ctx, branchId);
    const ids = branches.map((b) => b.id);
    const [now, before] = await Promise.all([this.orders(ctx.tenantId, ids, p.from, p.to), this.orders(ctx.tenantId, ids, p.prevFrom, p.prevTo)]);
    const mix = (rows: Order[]) => {
      const m = new Map<string, { productId: string; quantity: number; salesMinor: number; netMinor: number; name: string; orders: Set<string> }>();
      for (const o of rows) {
        if (o.status !== 'PAID') continue;
        for (const l of o.snapshot.lines) {
          if (l.voidedAt) continue;
          const r = m.get(l.productId) ?? { productId: l.productId, quantity: 0, salesMinor: 0, netMinor: 0, name: l.name, orders: new Set<string>() };
          r.quantity += l.quantity;
          r.salesMinor += l.totalMinor;
          r.netMinor += l.totalMinor - l.taxMinor;
          r.orders.add(o.id);
          m.set(l.productId, r);
        }
      }
      return m;
    };
    const a = mix(now);
    const b = mix(before);
    const paidOrders = now.filter((o) => o.status === 'PAID').length;
    const productIds = [...new Set([...a.keys(), ...b.keys()])];
    const products = productIds.length ? await this.dataSource.getRepository(ProductEntity).find({ where: { tenantId: ctx.tenantId, id: In(productIds) }, withDeleted: true }) : [];
    const categories = await this.dataSource.getRepository(MenuCategoryEntity).find({ where: { tenantId: ctx.tenantId }, withDeleted: true });
    const catOf = new Map(products.map((x) => [x.id, x.categoryId]));
    const catName = new Map(categories.map((c) => [c.id, c.name]));
    const totalSales = [...a.values()].reduce((s, r) => s + r.salesMinor, 0);
    const rows = [...a.values()]
      .map((r) => {
        const prev = b.get(r.productId);
        return {
          productId: r.productId,
          name: r.name,
          category: catName.get(catOf.get(r.productId) ?? '') ?? 'Other',
          quantity: r.quantity,
          salesMinor: r.salesMinor,
          netMinor: r.netMinor,
          shareBp: shareBp(r.salesMinor, totalSales),
          /** Share of paid orders that had this item. */
          attachBp: shareBp(r.orders.size, paidOrders),
          previousQuantity: prev?.quantity ?? 0,
          quantityChangeBp: changeBp(r.quantity, prev?.quantity ?? 0),
        };
      })
      .sort((x, y) => y.salesMinor - x.salesMinor);
    const byCategory = new Map<string, { category: string; quantity: number; salesMinor: number }>();
    for (const r of rows) {
      const c = byCategory.get(r.category) ?? { category: r.category, quantity: 0, salesMinor: 0 };
      c.quantity += r.quantity;
      c.salesMinor += r.salesMinor;
      byCategory.set(r.category, c);
    }
    // Sold before, not at all now.
    const stopped = [...b.values()].filter((r) => !a.has(r.productId)).map((r) => ({ productId: r.productId, name: r.name, previousQuantity: r.quantity }));
    return {
      from: p.from,
      to: p.to,
      salesMinor: totalSales,
      products: rows,
      byCategory: [...byCategory.values()].map((c) => ({ ...c, shareBp: shareBp(c.salesMinor, totalSales) })).sort((x, y) => y.salesMinor - x.salesMinor),
      stoppedSelling: stopped.sort((x, y) => y.previousQuantity - x.previousQuantity).slice(0, 20),
    };
  }

  // ---------- staff ----------

  /** Per person who opened the orders: sales, average order, discounts and voided items. */
  async staff(ctx: TenantContext, from?: string, to?: string, branchId?: string) {
    const p = this.period(from, to);
    const { branches } = await this.scope(ctx, branchId);
    const rows = await this.orders(ctx.tenantId, branches.map((b) => b.id), p.from, p.to);
    const people = await this.dataSource.getRepository(StaffMemberEntity).findBy({ tenantId: ctx.tenantId });
    const name = new Map(people.map((s) => [s.id, s.displayName]));
    const by = new Map<string, { staffMemberId: string; name: string; orders: number; salesMinor: number; discountMinor: number; voidedOrders: number; voidedItems: number; voidedItemsMinor: number; refunds: number }>();
    for (const o of rows) {
      const id = o.snapshot.openedBy ?? '-';
      const r = by.get(id) ?? { staffMemberId: id, name: name.get(id) ?? 'Unknown', orders: 0, salesMinor: 0, discountMinor: 0, voidedOrders: 0, voidedItems: 0, voidedItemsMinor: 0, refunds: 0 };
      if (o.status === 'PAID') {
        r.orders++;
        r.salesMinor += o.totalMinor;
        r.discountMinor += o.discountMinor;
      }
      if (o.status === 'VOIDED') r.voidedOrders++;
      if (o.status === 'REFUNDED') r.refunds++;
      for (const l of o.snapshot.lines) {
        if (!l.voidedAt) continue;
        r.voidedItems += l.quantity;
        r.voidedItemsMinor += l.totalMinor;
      }
      by.set(id, r);
    }
    return {
      from: p.from,
      to: p.to,
      staff: [...by.values()].map((r) => ({ ...r, averageOrderMinor: r.orders ? Math.round(r.salesMinor / r.orders) : 0, discountBp: shareBp(r.discountMinor, r.salesMinor + r.discountMinor) })).sort((a, b) => b.salesMinor - a.salesMinor),
    };
  }

  // ---------- busy hours ----------

  /** Average sales per weekday and hour (local time), to plan rosters and prep. */
  async hours(ctx: TenantContext, from?: string, to?: string, branchId?: string) {
    const p = this.period(from, to);
    const { branches, tzOf } = await this.scope(ctx, branchId);
    const rows = (await this.orders(ctx.tenantId, branches.map((b) => b.id), p.from, p.to)).filter((o) => o.status === 'PAID');
    // How many of each weekday the period has, to turn totals into averages.
    const count = Array.from({ length: 7 }, () => 0);
    for (let i = 0; i < p.days; i++) count[weekday(addDays(p.from, i))]!++;
    const cells = new Map<string, { weekday: number; hour: number; orders: number; salesMinor: number }>();
    for (const o of rows) {
      const tz = tzOf.get(o.branchId)!;
      const at = o.paidAt ?? o.openedAt;
      const wd = weekday(localDateOf(at, tz));
      const h = hourIn(at, tz);
      const k = `${wd}|${h}`;
      const c = cells.get(k) ?? { weekday: wd, hour: h, orders: 0, salesMinor: 0 };
      c.orders++;
      c.salesMinor += o.totalMinor;
      cells.set(k, c);
    }
    return {
      from: p.from,
      to: p.to,
      cells: [...cells.values()]
        .map((c) => ({ weekday: c.weekday, hour: c.hour, averageOrders: Math.round((c.orders / Math.max(1, count[c.weekday]!)) * 10) / 10, averageSalesMinor: Math.round(c.salesMinor / Math.max(1, count[c.weekday]!)) }))
        .sort((a, b) => a.weekday - b.weekday || a.hour - b.hour),
    };
  }

  // ---------- menu engineering ----------

  /**
   * Each dish with a recipe, sorted into the four menu engineering groups by
   * how often it sells (against 70% of an even share) and how much it earns
   * per portion (against the average, weighted by quantity). Prices are taken
   * without tax from what was actually sold.
   */
  async menuEngineering(ctx: TenantContext, from?: string, to?: string, branchId?: string) {
    const p = this.period(from, to);
    const { branches } = await this.scope(ctx, branchId);
    const rows = (await this.orders(ctx.tenantId, branches.map((b) => b.id), p.from, p.to)).filter((o) => o.status === 'PAID');
    const costs = await this.stock.dishCosts(ctx);
    const costOf = new Map(costs.map((c) => [`${c.productId}|${c.variantId ?? ''}`, c]));
    const sold = new Map<string, { key: string; name: string; quantity: number; netMinor: number }>();
    for (const o of rows) {
      for (const l of o.snapshot.lines) {
        if (l.voidedAt || l.rewardOf) continue;
        const key = `${l.productId}|${l.variantId ?? ''}`;
        if (!costOf.has(key)) continue;
        const r = sold.get(key) ?? { key, name: l.variantName ? `${l.name} (${l.variantName})` : l.name, quantity: 0, netMinor: 0 };
        r.quantity += l.quantity;
        r.netMinor += l.totalMinor - l.taxMinor;
        sold.set(key, r);
      }
    }
    const items = [...sold.values()].map((s) => {
      const c = costOf.get(s.key)!;
      const avgNet = Math.round(s.netMinor / s.quantity);
      return { productId: c.productId, variantId: c.variantId, name: s.name, quantity: s.quantity, averagePriceMinor: avgNet, costMinor: c.costMinor, marginMinor: avgNet - c.costMinor, totalMarginMinor: (avgNet - c.costMinor) * s.quantity, missingCosts: c.missingCosts.length > 0 };
    });
    const totalQty = items.reduce((s, i) => s + i.quantity, 0);
    const popularityLine = items.length ? (totalQty / items.length) * 0.7 : 0;
    const marginLine = totalQty ? Math.round(items.reduce((s, i) => s + i.totalMarginMinor, 0) / totalQty) : 0;
    const ADVICE = {
      STAR: 'Keep it as it is and make it easy to find.',
      PLOWHORSE: 'Popular but earns little: try a small price rise or a cheaper recipe.',
      PUZZLE: 'Earns well but few order it: move it up the menu, rename it or have staff suggest it.',
      DOG: 'Sells little and earns little: think about taking it off the menu.',
    } as const;
    const classified = items
      .map((i) => {
        const popular = i.quantity >= popularityLine;
        const earns = i.marginMinor >= marginLine;
        const group = popular && earns ? 'STAR' : popular ? 'PLOWHORSE' : earns ? 'PUZZLE' : 'DOG';
        return { ...i, mixBp: shareBp(i.quantity, totalQty), group, advice: ADVICE[group] };
      })
      .sort((a, b) => b.totalMarginMinor - a.totalMarginMinor);
    return {
      from: p.from,
      to: p.to,
      popularityLineQuantity: Math.round(popularityLine * 10) / 10,
      marginLineMinor: marginLine,
      items: classified,
      note: 'Only dishes with a recipe are included. Costs are today\'s stock costs.',
    };
  }

  // ---------- forecast ----------

  /**
   * Sales for the next days, worked out from the same weekday over the last
   * eight weeks (recent weeks count more) and the trend of the last four
   * weeks against the four before, held between -20% and +20%. The range is
   * one spread either side. This is an estimate, not a promise.
   */
  async forecast(ctx: TenantContext, branchId?: string, daysAhead = 14) {
    const ahead = Math.min(28, Math.max(1, Math.trunc(daysAhead)));
    const { tenant, branches, tzOf } = await this.scope(ctx, branchId);
    const today = localDateOf(new Date(), tzOf.get(branches[0]!.id)!);
    const historyFrom = addDays(today, -56);
    const yesterday = addDays(today, -1);
    const rows = (await this.orders(ctx.tenantId, branches.map((b) => b.id), historyFrom, yesterday)).filter((o) => o.status === 'PAID');
    const perDay = new Map<string, { salesMinor: number; orders: number }>();
    for (let i = 0; i < 56; i++) perDay.set(addDays(historyFrom, i), { salesMinor: 0, orders: 0 });
    for (const o of rows) {
      const d = perDay.get(o.businessDate);
      if (!d) continue;
      d.salesMinor += o.totalMinor;
      d.orders++;
    }
    const days = [...perDay.entries()].map(([date, v]) => ({ date, ...v }));
    const sum = (list: { salesMinor: number }[]) => list.reduce((s, d) => s + d.salesMinor, 0);
    const recent = sum(days.slice(28));
    const earlier = sum(days.slice(0, 28));
    const trend = earlier > 0 ? Math.min(1.2, Math.max(0.8, recent / earlier)) : 1;
    const tradingDays = days.filter((d) => d.orders > 0).length;
    const points: { date: string; kind: 'ACTUAL' | 'FORECAST'; salesMinor: number; orders: number; lowMinor?: number; highMinor?: number }[] = days.slice(-28).map((d) => ({ date: d.date, kind: 'ACTUAL', salesMinor: d.salesMinor, orders: d.orders }));
    for (let i = 0; i < ahead; i++) {
      const date = addDays(today, i);
      const same = days.filter((d) => weekday(d.date) === weekday(date));
      // Weights 1..8, newest heaviest.
      const weights = same.map((_, j) => j + 1);
      const wsum = weights.reduce((s, w) => s + w, 0) || 1;
      const mean = same.reduce((s, d, j) => s + d.salesMinor * weights[j]!, 0) / wsum;
      const meanOrders = same.reduce((s, d, j) => s + d.orders * weights[j]!, 0) / wsum;
      const spread = Math.sqrt(same.reduce((s, d) => s + (d.salesMinor - mean) ** 2, 0) / Math.max(1, same.length));
      const v = Math.round(mean * trend);
      points.push({ date, kind: 'FORECAST', salesMinor: v, orders: Math.round(meanOrders * trend), lowMinor: Math.max(0, Math.round(v - spread)), highMinor: Math.round(v + spread) });
    }
    return {
      label: 'ESTIMATE',
      currencyCode: tenant.currencyCode,
      basedOnDays: tradingDays,
      reliable: tradingDays >= 21,
      trendBp: Math.round((trend - 1) * 10_000),
      method: 'Same weekday over the last 8 weeks (recent weeks count more), times the 4-week trend held within ±20%.',
      points,
      nextDaysTotalMinor: points.filter((x) => x.kind === 'FORECAST').reduce((s, x) => s + x.salesMinor, 0),
    };
  }

  /** How many of each dish to expect over the next days, for prep and ordering stock (same method, by item). */
  async itemForecast(ctx: TenantContext, branchId?: string, daysAhead = 7) {
    const ahead = Math.min(14, Math.max(1, Math.trunc(daysAhead)));
    const { branches, tzOf } = await this.scope(ctx, branchId);
    const today = localDateOf(new Date(), tzOf.get(branches[0]!.id)!);
    const from = addDays(today, -28);
    const rows = (await this.orders(ctx.tenantId, branches.map((b) => b.id), from, addDays(today, -1))).filter((o) => o.status === 'PAID');
    // Quantity per item per weekday over the last four weeks.
    const by = new Map<string, { name: string; perWeekday: number[] }>();
    for (const o of rows) {
      const wd = weekday(o.businessDate);
      for (const l of o.snapshot.lines) {
        if (l.voidedAt) continue;
        const key = `${l.productId}|${l.variantId ?? ''}`;
        const r = by.get(key) ?? { name: l.variantName ? `${l.name} (${l.variantName})` : l.name, perWeekday: [0, 0, 0, 0, 0, 0, 0] };
        r.perWeekday[wd]! += l.quantity;
        by.set(key, r);
      }
    }
    const nextWeekdays = Array.from({ length: ahead }, (_, i) => weekday(addDays(today, i)));
    const items = [...by.entries()]
      .map(([key, r]) => ({ productId: key.split('|')[0]!, variantId: key.split('|')[1] || null, name: r.name, kind: 'FORECAST' as const, quantity: Math.round(nextWeekdays.reduce((s, wd) => s + r.perWeekday[wd]! / 4, 0)) }))
      .filter((i) => i.quantity > 0)
      .sort((a, b) => b.quantity - a.quantity)
      .slice(0, 40);
    return { label: 'ESTIMATE', from: today, to: addDays(today, ahead - 1), method: 'Average of the same weekdays over the last 4 weeks.', items };
  }

  // ---------- regions ----------

  async regions(ctx: TenantContext) {
    const [regions, links, branches] = await Promise.all([
      this.dataSource.getRepository(RegionEntity).find({ where: { tenantId: ctx.tenantId }, order: { name: 'ASC' } }),
      this.dataSource.getRepository(BranchRegionEntity).findBy({ tenantId: ctx.tenantId }),
      this.dataSource.getRepository(BranchEntity).find({ where: { tenantId: ctx.tenantId }, order: { name: 'ASC' } }),
    ]);
    const regionOf = new Map(links.map((l) => [l.branchId, l.regionId]));
    return {
      regions: regions.map((r) => ({ id: r.id, name: r.name, branchIds: links.filter((l) => l.regionId === r.id).map((l) => l.branchId) })),
      branches: branches.map((b) => ({ id: b.id, name: b.name, code: b.code, regionId: regionOf.get(b.id) ?? null })),
    };
  }

  async saveRegion(ctx: TenantContext, id: string | null, name: string) {
    const clean = name.trim();
    if (!clean) throw new BadRequestException('Give the region a name');
    return this.dataSource.transaction(async (m) => {
      const clash = await m.findOne(RegionEntity, { where: { tenantId: ctx.tenantId, name: clean } });
      if (clash && clash.id !== id) throw new ConflictException('There is already a region with this name');
      let r: RegionEntity;
      if (id) {
        const found = await m.findOne(RegionEntity, { where: { tenantId: ctx.tenantId, id } });
        if (!found) throw new NotFoundException('Region not found');
        found.name = clean;
        r = await m.save(found);
      } else r = await m.save(m.create(RegionEntity, { tenantId: ctx.tenantId, name: clean }));
      await this.audit.record(ctx, { action: id ? 'region.rename' : 'region.create', entityType: 'region', entityId: r.id, detail: { name: clean } }, m);
      return { id: r.id };
    });
  }

  /** Puts a branch in a region, or takes it out (regionId null). */
  async setBranchRegion(ctx: TenantContext, branchId: string, regionId: string | null) {
    return this.dataSource.transaction(async (m) => {
      if (!(await m.exists(BranchEntity, { where: { tenantId: ctx.tenantId, id: branchId } }))) throw new NotFoundException('Branch not found');
      if (regionId && !(await m.exists(RegionEntity, { where: { tenantId: ctx.tenantId, id: regionId } }))) throw new NotFoundException('Region not found');
      await m.delete(BranchRegionEntity, { tenantId: ctx.tenantId, branchId });
      if (regionId) await m.save(m.create(BranchRegionEntity, { tenantId: ctx.tenantId, branchId, regionId }));
      await this.audit.record(ctx, { action: 'region.branch', entityType: 'branch', entityId: branchId, detail: { regionId } }, m);
      return { ok: true };
    });
  }

  /** Removes a region; its branches are left without one. */
  async deleteRegion(ctx: TenantContext, id: string) {
    await this.dataSource.transaction(async (m) => {
      const r = await m.findOne(RegionEntity, { where: { tenantId: ctx.tenantId, id } });
      if (!r) throw new NotFoundException('Region not found');
      await m.delete(BranchRegionEntity, { tenantId: ctx.tenantId, regionId: id });
      await m.delete(RegionEntity, { tenantId: ctx.tenantId, id });
      await this.audit.record(ctx, { action: 'region.delete', entityType: 'region', entityId: id, detail: { name: r.name } }, m);
    });
  }
}
