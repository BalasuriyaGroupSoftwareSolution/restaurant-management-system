import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Between, DataSource, In, IsNull } from 'typeorm';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { assertBranchAccess } from '../tenancy/context/roles.js';
import { BranchEntity } from '../tenancy/entities/branch.entity.js';
import { AuditService } from '../audit/audit.service.js';
import { StockService, toMilli } from '../back-office/stock.service.js';
import { StockItemEntity } from '../back-office/entities/stock-item.entity.js';
import { RecipeLineEntity } from '../back-office/entities/recipe-line.entity.js';
import { ProductEntity } from '../catalog/entities/product.entity.js';
import { ProductVariantEntity } from '../catalog/entities/product-variant.entity.js';
import { SalesOrderEntity } from '../sync/entities/sales-order.entity.js';
import { StockTransferEntity, type StockTransferLine } from './stock-transfer.entity.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
/** Basis points (1/100 of a percent), or null when there is nothing to divide by. */
const bp = (part: number, whole: number) => (whole > 0 ? Math.round((part * 10000) / whole) : null);

type Recipe = RecipeLineEntity[];

/**
 * What the stock and recipes say about money (Phase 3): dish cost and
 * margin, food cost over a period, waste, and transfers between branches.
 */
@Injectable()
export class StockInsightService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly stock: StockService,
    private readonly audit: AuditService,
  ) {}

  private period(from: string, to: string) {
    if (!DATE.test(from ?? '') || !DATE.test(to ?? '') || from > to) throw new BadRequestException('from and to as YYYY-MM-DD, from first');
  }

  private async branches(ctx: TenantContext, branchId?: string): Promise<string[]> {
    if (branchId) {
      assertBranchAccess(ctx, branchId);
      if (!(await this.dataSource.getRepository(BranchEntity).existsBy({ tenantId: ctx.tenantId, id: branchId }))) throw new NotFoundException('Branch not found');
      return [branchId];
    }
    if (ctx.branchId) return [ctx.branchId];
    return (await this.dataSource.getRepository(BranchEntity).findBy({ tenantId: ctx.tenantId })).map((b) => b.id);
  }

  /** Cost of one portion from a recipe at today's item costs; missing lists items with no cost. */
  private costOf(lines: Recipe, items: Map<string, StockItemEntity>) {
    let costMinor = 0;
    const missing: string[] = [];
    for (const l of lines) {
      const item = items.get(l.stockItemId);
      if (!item || item.unitCostMinor === null) missing.push(item?.name ?? l.stockItemId);
      else costMinor += (l.quantityMilli * item.unitCostMinor) / 1000;
    }
    return { costMinor: Math.round(costMinor), missing };
  }

  /** A size's own recipe wins over the product's (as when stock is taken). */
  private recipeFor(recipes: Recipe, productId: string, variantId: string | null): Recipe {
    const own = variantId ? recipes.filter((r) => r.productId === productId && r.variantKey === variantId) : [];
    return own.length ? own : recipes.filter((r) => r.productId === productId && r.variantKey === '');
  }

  /** Every dish with a recipe: price, cost of one portion, margin and food cost percentage. */
  async dishCosts(ctx: TenantContext) {
    const recipes = await this.dataSource.getRepository(RecipeLineEntity).findBy({ tenantId: ctx.tenantId });
    const productIds = [...new Set(recipes.map((r) => r.productId))];
    if (!productIds.length) return [];
    const [products, variants, items] = await Promise.all([
      this.dataSource.getRepository(ProductEntity).find({ where: { tenantId: ctx.tenantId, id: In(productIds) }, order: { name: 'ASC' } }),
      this.dataSource.getRepository(ProductVariantEntity).find({ where: { tenantId: ctx.tenantId, productId: In(productIds) }, order: { sortOrder: 'ASC' } }),
      this.dataSource.getRepository(StockItemEntity).findBy({ tenantId: ctx.tenantId }),
    ]);
    const itemMap = new Map(items.map((i) => [i.id, i]));
    const rows = [];
    for (const p of products) {
      const sizes = variants.filter((v) => v.productId === p.id);
      const entries = sizes.length ? sizes.map((v) => ({ variantId: v.id as string | null, variantName: v.name as string | null, priceMinor: v.priceMinor })) : [{ variantId: null, variantName: null, priceMinor: p.priceMinor }];
      for (const e of entries) {
        const lines = this.recipeFor(recipes, p.id, e.variantId);
        if (!lines.length) continue;
        const { costMinor, missing } = this.costOf(lines, itemMap);
        rows.push({
          productId: p.id,
          name: p.name,
          variantId: e.variantId,
          variantName: e.variantName,
          priceMinor: e.priceMinor,
          priceMode: p.priceMode,
          costMinor,
          marginMinor: e.priceMinor - costMinor,
          foodCostBp: bp(costMinor, e.priceMinor),
          missingCosts: missing,
        });
      }
    }
    return rows;
  }

  /**
   * Food cost over a period: what the recipes say the dishes sold should
   * have used (theoretical), what stock actually lost to sales, waste and
   * count differences, both against sales without tax.
   */
  async foodCost(ctx: TenantContext, from: string, to: string, branchId?: string) {
    this.period(from, to);
    const branchIds = await this.branches(ctx, branchId);
    if (!branchIds.length) return { from, to, netSalesMinor: 0, theoreticalCostMinor: 0, theoreticalBp: null, usage: { saleMinor: 0, wasteMinor: 0, countMinor: 0 }, actualCostMinor: 0, actualBp: null, dishes: [] };
    const inPeriod = await this.dataSource.getRepository(SalesOrderEntity).find({
      where: { tenantId: ctx.tenantId, branchId: In(branchIds), status: 'PAID', businessDate: Between(from, to) },
      select: { id: true, businessDate: true, snapshot: true },
    });
    const recipes = await this.dataSource.getRepository(RecipeLineEntity).findBy({ tenantId: ctx.tenantId });
    const itemMap = new Map((await this.dataSource.getRepository(StockItemEntity).findBy({ tenantId: ctx.tenantId })).map((i) => [i.id, i]));
    const dishes = new Map<string, { productId: string; variantId: string | null; name: string; quantity: number; netSalesMinor: number; costMinor: number; hasRecipe: boolean }>();
    let netSales = 0;
    for (const o of inPeriod) {
      for (const l of o.snapshot.lines) {
        if (l.voidedAt) continue;
        const net = l.totalMinor - l.taxMinor;
        netSales += net;
        const key = `${l.productId}|${l.variantId ?? ''}`;
        const recipe = this.recipeFor(recipes, l.productId, l.variantId);
        const d = dishes.get(key) ?? { productId: l.productId, variantId: l.variantId, name: l.variantName ? `${l.name} (${l.variantName})` : l.name, quantity: 0, netSalesMinor: 0, costMinor: 0, hasRecipe: recipe.length > 0 };
        d.quantity += l.quantity;
        d.netSalesMinor += net;
        d.costMinor += this.costOf(recipe, itemMap).costMinor * l.quantity;
        dishes.set(key, d);
      }
    }
    const [usage] = (await this.dataSource.query(
      `SELECT
         coalesce(sum(CASE WHEN type = 'SALE' THEN -mv."quantityMilli" * coalesce(mv."unitCostMinor", i."unitCostMinor", 0) END), 0) / 1000.0 AS sale,
         coalesce(sum(CASE WHEN type = 'WASTE' THEN -mv."quantityMilli" * coalesce(mv."unitCostMinor", i."unitCostMinor", 0) END), 0) / 1000.0 AS waste,
         coalesce(sum(CASE WHEN type = 'COUNT' THEN -mv."quantityMilli" * coalesce(mv."unitCostMinor", i."unitCostMinor", 0) END), 0) / 1000.0 AS count
       FROM stock_movement mv
       JOIN stock_item i ON i.id = mv."stockItemId"
       JOIN branch b ON b.id = mv."branchId"
       JOIN tenant t ON t.id = mv."tenantId"
       WHERE mv."tenantId" = $1 AND mv."branchId" = ANY($2) AND (mv.at AT TIME ZONE coalesce(b."timeZone", t."timeZone"))::date BETWEEN $3::date AND $4::date`,
      [ctx.tenantId, branchIds, from, to],
    )) as { sale: string; waste: string; count: string }[];
    const theoretical = [...dishes.values()].reduce((s, d) => s + d.costMinor, 0);
    const u = { saleMinor: Math.round(Number(usage?.sale ?? 0)), wasteMinor: Math.round(Number(usage?.waste ?? 0)), countMinor: Math.round(Number(usage?.count ?? 0)) };
    const actual = u.saleMinor + u.wasteMinor + u.countMinor;
    return {
      from,
      to,
      netSalesMinor: netSales,
      theoreticalCostMinor: theoretical,
      theoreticalBp: bp(theoretical, netSales),
      usage: u,
      actualCostMinor: actual,
      actualBp: bp(actual, netSales),
      dishes: [...dishes.values()]
        .map((d) => ({ ...d, foodCostBp: d.hasRecipe ? bp(d.costMinor, d.netSalesMinor) : null }))
        .sort((a, b) => b.netSalesMinor - a.netSalesMinor),
    };
  }

  /** Waste over a period: by item, by reason and by day, at the cost when it was thrown away (today's cost if none was kept). */
  async waste(ctx: TenantContext, from: string, to: string, branchId?: string) {
    this.period(from, to);
    const branchIds = await this.branches(ctx, branchId);
    const rows = branchIds.length
      ? ((await this.dataSource.query(
          `SELECT mv."stockItemId" AS "stockItemId", i.name AS name, i."unitCode" AS "unitCode", coalesce(nullif(lower(trim(mv.reason)), ''), 'no reason') AS reason,
                  (mv.at AT TIME ZONE coalesce(b."timeZone", t."timeZone"))::date::text AS day,
                  -mv."quantityMilli" AS q, -mv."quantityMilli" * coalesce(mv."unitCostMinor", i."unitCostMinor") / 1000.0 AS v, coalesce(mv."unitCostMinor", i."unitCostMinor") IS NULL AS uncosted
             FROM stock_movement mv
             JOIN stock_item i ON i.id = mv."stockItemId"
             JOIN branch b ON b.id = mv."branchId"
             JOIN tenant t ON t.id = mv."tenantId"
            WHERE mv."tenantId" = $1 AND mv."branchId" = ANY($2) AND mv.type = 'WASTE'
              AND (mv.at AT TIME ZONE coalesce(b."timeZone", t."timeZone"))::date BETWEEN $3::date AND $4::date`,
          [ctx.tenantId, branchIds, from, to],
        )) as { stockItemId: string; name: string; unitCode: string; reason: string; day: string; q: string; v: string | null; uncosted: boolean }[])
      : [];
    const group = <K extends string>(key: (r: (typeof rows)[number]) => K) => {
      const m = new Map<K, { quantityMilli: number; valueMinor: number; times: number }>();
      for (const r of rows) {
        const e = m.get(key(r)) ?? { quantityMilli: 0, valueMinor: 0, times: 0 };
        e.quantityMilli += Number(r.q);
        e.valueMinor += Number(r.v ?? 0);
        e.times += 1;
        m.set(key(r), e);
      }
      return m;
    };
    const byItem = group((r) => r.stockItemId);
    const meta = new Map(rows.map((r) => [r.stockItemId, r]));
    const total = rows.reduce((s, r) => s + Number(r.v ?? 0), 0);
    return {
      from,
      to,
      totalMinor: Math.round(total),
      times: rows.length,
      uncosted: rows.filter((r) => r.uncosted).length,
      byItem: [...byItem.entries()]
        .map(([id, e]) => ({ stockItemId: id, name: meta.get(id)!.name, unitCode: meta.get(id)!.unitCode, quantity: e.quantityMilli / 1000, valueMinor: Math.round(e.valueMinor), times: e.times }))
        .sort((a, b) => b.valueMinor - a.valueMinor),
      byReason: [...group((r) => r.reason).entries()].map(([reason, e]) => ({ reason, valueMinor: Math.round(e.valueMinor), times: e.times })).sort((a, b) => b.valueMinor - a.valueMinor),
      byDay: [...group((r) => r.day).entries()].map(([day, e]) => ({ day, valueMinor: Math.round(e.valueMinor), times: e.times })).sort((a, b) => a.day.localeCompare(b.day)),
    };
  }

  // ---------- transfers ----------

  async transfers(ctx: TenantContext, branchId?: string) {
    const ids = await this.branches(ctx, branchId);
    if (!ids.length) return [];
    const rows = await this.dataSource
      .getRepository(StockTransferEntity)
      .createQueryBuilder('t')
      .where('t."tenantId" = :tenantId AND (t."fromBranchId" IN (:...ids) OR t."toBranchId" IN (:...ids))', { tenantId: ctx.tenantId, ids })
      .orderBy('t.at', 'DESC')
      .take(200)
      .getMany();
    return rows.map((t) => this.view(t));
  }

  private view(t: StockTransferEntity) {
    return {
      id: t.id,
      number: t.number,
      fromBranchId: t.fromBranchId,
      toBranchId: t.toBranchId,
      note: t.note,
      by: t.by,
      at: t.at.toISOString(),
      valueMinor: t.lines.reduce((s, l) => s + (l.unitCostMinor === null ? 0 : Math.round((l.quantityMilli * l.unitCostMinor) / 1000)), 0),
      lines: t.lines.map((l) => ({ stockItemId: l.stockItemId, name: l.name, unitCode: l.unitCode, quantity: l.quantityMilli / 1000, unitCostMinor: l.unitCostMinor })),
    };
  }

  /** Sends stock from one branch to another in one go: all lines or none. */
  async transfer(ctx: TenantContext, input: { fromBranchId: string; toBranchId: string; lines: { stockItemId: string; quantity: number }[]; note?: string | null }) {
    if (input.fromBranchId === input.toBranchId) throw new BadRequestException('Choose two different branches');
    if (!input.lines?.length) throw new BadRequestException('Send at least one item');
    const ids = input.lines.map((l) => l.stockItemId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('An item is listed twice');
    assertBranchAccess(ctx, input.fromBranchId);
    assertBranchAccess(ctx, input.toBranchId);
    return this.dataSource.transaction(async (m) => {
      const branches = await m.findBy(BranchEntity, { tenantId: ctx.tenantId, id: In([input.fromBranchId, input.toBranchId]) });
      if (branches.length !== 2) throw new NotFoundException('Branch not found');
      const name = (id: string) => branches.find((b) => b.id === id)!.name;
      const items = await m.findBy(StockItemEntity, { tenantId: ctx.tenantId, id: In(ids), archivedAt: IsNull() });
      if (items.length !== ids.length) throw new BadRequestException('Unknown stock item');
      await m.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`stock-transfer:${ctx.tenantId}`]);
      const [count] = (await m.query(`SELECT count(*)::int AS n FROM stock_transfer WHERE "tenantId" = $1`, [ctx.tenantId])) as { n: number }[];
      const number = `TR-${String((count?.n ?? 0) + 1).padStart(5, '0')}`;
      const t = m.create(StockTransferEntity, { tenantId: ctx.tenantId, number, fromBranchId: input.fromBranchId, toBranchId: input.toBranchId, lines: [], note: input.note?.trim().slice(0, 300) || null, by: ctx.userId, at: new Date() });
      await m.save(t);
      const lines: StockTransferLine[] = [];
      for (const l of input.lines) {
        const item = items.find((i) => i.id === l.stockItemId)!;
        const milli = toMilli(l.quantity);
        const cost = await this.stock.transfer(m, ctx.tenantId, input.fromBranchId, input.toBranchId, item.id, milli, ctx.userId, t.id, { out: `${number} to ${name(input.toBranchId)}`, in: `${number} from ${name(input.fromBranchId)}` });
        lines.push({ stockItemId: item.id, name: item.name, unitCode: item.unitCode, quantityMilli: milli, unitCostMinor: cost });
      }
      t.lines = lines;
      await m.save(t);
      await this.audit.record(ctx, { action: 'stock.transfer', entityType: 'stock_transfer', entityId: t.id, detail: { number, from: input.fromBranchId, to: input.toBranchId, lines: lines.length } }, m);
      return this.view(t);
    });
  }
}
