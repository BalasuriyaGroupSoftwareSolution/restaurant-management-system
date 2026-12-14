import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { DataSource, In, type EntityManager } from 'typeorm';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import { BranchEntity } from '../tenancy/entities/branch.entity.js';
import { assertBranchAccess, assertTenantWideAccess } from '../tenancy/context/roles.js';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { isUniqueViolation } from '../tenancy/db-errors.js';
import { generateShortId } from '../utils/id-generator.util.js';
import { TAX_PACKS } from '../catalog/tax/tax-pack.service.js';
import { ProductEntity } from '../catalog/entities/product.entity.js';
import { ProductVariantEntity } from '../catalog/entities/product-variant.entity.js';
import { SalesOrderEntity } from '../sync/entities/sales-order.entity.js';
import { RecipeVersionEntity, StockSubstitutionEntity } from '../stock-advanced/stock-advanced.entities.js';
import {
  RecipeLineEntity,
  StockCountEntity,
  StockItemEntity,
  StockLevelEntity,
  StockMovementEntity,
  StockMovementType,
  type StockCountLine,
} from './entities/index.js';

/** A quantity typed by a person (e.g. 2.5 kg) as whole thousandths. Refuses more than 3 decimals. */
export function toMilli(quantity: number, what = 'Quantity'): number {
  const milli = Math.round(quantity * 1000);
  if (!Number.isFinite(quantity) || Math.abs(quantity * 1000 - milli) > 1e-6 || !Number.isSafeInteger(milli)) {
    throw new BadRequestException(`${what} can have at most 3 decimals`);
  }
  return milli;
}

const SYSTEM = 'SYSTEM';

/**
 * Stock (Stage 11): items, recipes, deliveries, waste, counts. Paid sales
 * use up stock automatically from each product's recipe when the sale
 * reaches the cloud, once per sale. A level only changes together with a
 * movement, so every number can be traced.
 */
@Injectable()
export class StockService {
  private readonly log = new Logger(StockService.name);

  constructor(private readonly dataSource: DataSource) {}

  // ---------- items ----------

  async listItems(ctx: TenantContext) {
    return this.dataSource.getRepository(StockItemEntity).find({ where: { tenantId: ctx.tenantId }, order: { name: 'ASC' } });
  }

  async createItem(ctx: TenantContext, input: { name: string; unitCode: string; unitCostMinor?: number | null; reorderLevel?: number }) {
    assertTenantWideAccess(ctx);
    await this.assertUnit(ctx.tenantId, input.unitCode);
    try {
      return await this.dataSource.getRepository(StockItemEntity).save({
        id: generateShortId(),
        tenantId: ctx.tenantId,
        name: input.name.trim(),
        unitCode: input.unitCode,
        unitCostMinor: input.unitCostMinor ?? null,
        reorderLevelMilli: toMilli(input.reorderLevel ?? 0, 'Reorder level'),
        archivedAt: null,
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictException('A stock item with this name already exists');
      throw error;
    }
  }

  async updateItem(ctx: TenantContext, id: string, input: { name?: string; unitCostMinor?: number | null; reorderLevel?: number; archived?: boolean }) {
    assertTenantWideAccess(ctx);
    const repo = this.dataSource.getRepository(StockItemEntity);
    const item = await repo.findOneBy({ tenantId: ctx.tenantId, id });
    if (!item) throw new NotFoundException('Stock item not found');
    if (input.name !== undefined) item.name = input.name.trim();
    if (input.unitCostMinor !== undefined) item.unitCostMinor = input.unitCostMinor;
    if (input.reorderLevel !== undefined) item.reorderLevelMilli = toMilli(input.reorderLevel, 'Reorder level');
    if (input.archived !== undefined) item.archivedAt = input.archived ? new Date() : null;
    return repo.save(item);
  }

  // ---------- recipes ----------

  async recipe(ctx: TenantContext, productId: string) {
    await this.product(ctx.tenantId, productId);
    const lines = await this.dataSource.getRepository(RecipeLineEntity).find({ where: { tenantId: ctx.tenantId, productId } });
    return lines.map((l) => ({ stockItemId: l.stockItemId, variantId: l.variantKey || null, quantity: l.quantityMilli / 1000 }));
  }

  /** Replaces a product's whole recipe. */
  async setRecipe(ctx: TenantContext, productId: string, lines: { stockItemId: string; variantId?: string | null; quantity: number }[]) {
    assertTenantWideAccess(ctx);
    await this.product(ctx.tenantId, productId);
    const itemIds = [...new Set(lines.map((l) => l.stockItemId))];
    const found = await this.dataSource.getRepository(StockItemEntity).countBy({ tenantId: ctx.tenantId, id: In(itemIds) });
    if (found !== itemIds.length) throw new BadRequestException('Unknown stock item in the recipe');
    const variantIds = [...new Set(lines.map((l) => l.variantId).filter((v): v is string => !!v))];
    if (variantIds.length) {
      const n = await this.dataSource.getRepository(ProductVariantEntity).countBy({ tenantId: ctx.tenantId, productId, id: In(variantIds) });
      if (n !== variantIds.length) throw new BadRequestException('A size in the recipe does not belong to this product');
    }
    const keys = new Set<string>();
    const rows = lines.map((l) => {
      const quantityMilli = toMilli(l.quantity);
      if (quantityMilli <= 0) throw new BadRequestException('Recipe quantities must be more than 0');
      const key = `${l.variantId ?? ''}|${l.stockItemId}`;
      if (keys.has(key)) throw new BadRequestException('A stock item is listed twice for the same size');
      keys.add(key);
      return { id: generateShortId(), tenantId: ctx.tenantId, productId, variantKey: l.variantId ?? '', stockItemId: l.stockItemId, quantityMilli };
    });
    await this.dataSource.transaction(async (m) => {
      await m.delete(RecipeLineEntity, { tenantId: ctx.tenantId, productId });
      if (rows.length) await m.insert(RecipeLineEntity, rows);
      // Keep every saved recipe as a numbered version, with the costs of the day.
      await m.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`recipe-version:${ctx.tenantId}:${productId}`]);
      const [last] = (await m.query(`SELECT coalesce(max(version), 0)::int AS v FROM recipe_version WHERE "tenantId" = $1 AND "productId" = $2`, [ctx.tenantId, productId])) as { v: number }[];
      const items = itemIds.length ? await m.findBy(StockItemEntity, { tenantId: ctx.tenantId, id: In(itemIds) }) : [];
      const cost = new Map(items.map((i) => [i.id, i.unitCostMinor]));
      await m.insert(RecipeVersionEntity, {
        id: generateShortId(),
        tenantId: ctx.tenantId,
        productId,
        version: (last?.v ?? 0) + 1,
        lines: rows.map((r) => ({ stockItemId: r.stockItemId, variantId: r.variantKey || null, quantityMilli: r.quantityMilli, unitCostMinor: cost.get(r.stockItemId) ?? null })),
        savedBy: ctx.userId,
      });
    });
    return this.recipe(ctx, productId);
  }

  // ---------- levels and movements ----------

  async levels(ctx: TenantContext, branchId: string) {
    await this.branch(ctx, branchId);
    const rows = (await this.dataSource.query(
      `SELECT i.id, i.name, i."unitCode", i."unitCostMinor", i."reorderLevelMilli", coalesce(l."quantityMilli", 0) AS "quantityMilli"
         FROM stock_item i
         LEFT JOIN stock_level l ON l."stockItemId" = i.id AND l."branchId" = $2 AND l."tenantId" = i."tenantId"
        WHERE i."tenantId" = $1 AND i."archivedAt" IS NULL
        ORDER BY i.name`,
      [ctx.tenantId, branchId],
    )) as { id: string; name: string; unitCode: string; unitCostMinor: string | null; reorderLevelMilli: string; quantityMilli: string }[];
    return rows.map((r) => {
      const q = Number(r.quantityMilli);
      const reorder = Number(r.reorderLevelMilli);
      const cost = r.unitCostMinor === null ? null : Number(r.unitCostMinor);
      return {
        stockItemId: r.id,
        name: r.name,
        unitCode: r.unitCode,
        quantity: q / 1000,
        reorderLevel: reorder / 1000,
        low: q < reorder,
        valueMinor: cost === null ? null : Math.round((q * cost) / 1000),
      };
    });
  }

  /** A delivery, waste or correction typed in the dashboard. */
  async move(ctx: TenantContext, branchId: string, input: { stockItemId: string; type: string; quantity: number; reason?: string; unitCostMinor?: number | null }) {
    await this.branch(ctx, branchId);
    const item = await this.dataSource.getRepository(StockItemEntity).findOneBy({ tenantId: ctx.tenantId, id: input.stockItemId });
    if (!item) throw new NotFoundException('Stock item not found');
    const milli = toMilli(input.quantity);
    let signed: number;
    if (input.type === StockMovementType.Receive) {
      if (milli <= 0) throw new BadRequestException('A delivery must be more than 0');
      signed = milli;
    } else if (input.type === StockMovementType.Waste) {
      if (milli <= 0) throw new BadRequestException('Waste must be more than 0');
      if (!input.reason?.trim()) throw new BadRequestException('Say why it was thrown away');
      signed = -milli;
    } else if (input.type === StockMovementType.Adjust) {
      if (milli === 0) throw new BadRequestException('A correction cannot be 0');
      if (!input.reason?.trim()) throw new BadRequestException('Give a reason for the correction');
      signed = milli;
    } else {
      throw new BadRequestException('type must be RECEIVE, WASTE or ADJUST');
    }
    return this.dataSource.transaction(async (m) => {
      if (input.type === StockMovementType.Receive && input.unitCostMinor != null) {
        await m.update(StockItemEntity, { id: item.id }, { unitCostMinor: input.unitCostMinor });
      }
      await this.apply(m, ctx.tenantId, branchId, item.id, signed, {
        type: input.type as StockMovementType,
        reason: input.reason?.trim() || null,
        by: ctx.userId,
        unitCostMinor: input.unitCostMinor ?? item.unitCostMinor,
      });
      return { stockItemId: item.id, quantity: (await this.level(m, ctx.tenantId, branchId, item.id)) / 1000 };
    });
  }

  async movements(ctx: TenantContext, branchId: string, from: string, to: string) {
    await this.branch(ctx, branchId);
    const rows = await this.dataSource
      .getRepository(StockMovementEntity)
      .createQueryBuilder('m')
      .where('m."tenantId" = :t AND m."branchId" = :b AND m.at >= :from AND m.at < (:to::date + 1)', { t: ctx.tenantId, b: branchId, from, to })
      .orderBy('m.at', 'DESC')
      .take(1000)
      .getMany();
    return rows.map((r) => ({ id: r.id, stockItemId: r.stockItemId, type: r.type, quantity: r.quantityMilli / 1000, reason: r.reason, by: r.by, at: r.at, salesOrderId: r.salesOrderId }));
  }

  /**
   * A physical count. For each item counted, the difference from what DineFlow
   * expected is booked as a COUNT movement, so the level becomes what was
   * counted, and the report shows the difference and its value.
   */
  async count(ctx: TenantContext, branchId: string, input: { lines: { stockItemId: string; counted: number }[]; note?: string }) {
    await this.branch(ctx, branchId);
    if (!input.lines.length) throw new BadRequestException('Count at least one item');
    const ids = input.lines.map((l) => l.stockItemId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('An item is counted twice');
    return this.dataSource.transaction(async (m) => {
      const items = await m.findBy(StockItemEntity, { tenantId: ctx.tenantId, id: In(ids) });
      if (items.length !== ids.length) throw new BadRequestException('Unknown stock item in the count');
      const byId = new Map(items.map((i) => [i.id, i]));
      const countId = generateShortId();
      const lines: StockCountLine[] = [];
      for (const l of input.lines) {
        const counted = toMilli(l.counted, 'Counted quantity');
        if (counted < 0) throw new BadRequestException('A count cannot be negative');
        const item = byId.get(l.stockItemId)!;
        await this.ensureLevel(m, ctx.tenantId, branchId, item.id);
        // Lock the level so a sale arriving during the count is not lost.
        const [row] = (await m.query(
          `SELECT "quantityMilli" FROM stock_level WHERE "tenantId" = $1 AND "branchId" = $2 AND "stockItemId" = $3 FOR UPDATE`,
          [ctx.tenantId, branchId, item.id],
        )) as { quantityMilli: string }[];
        const expected = Number(row!.quantityMilli);
        const variance = counted - expected;
        if (variance !== 0) {
          await this.apply(m, ctx.tenantId, branchId, item.id, variance, { type: StockMovementType.Count, reason: 'Stock count', by: ctx.userId, stockCountId: countId, unitCostMinor: item.unitCostMinor });
        }
        lines.push({
          stockItemId: item.id,
          name: item.name,
          unitCode: item.unitCode,
          expectedMilli: expected,
          countedMilli: counted,
          varianceMilli: variance,
          varianceValueMinor: item.unitCostMinor === null ? null : Math.round((variance * item.unitCostMinor) / 1000),
        });
      }
      return m.save(m.create(StockCountEntity, { id: countId, tenantId: ctx.tenantId, branchId, countedAt: new Date(), countedBy: ctx.userId, note: input.note?.trim() || null, lines }));
    });
  }

  async counts(ctx: TenantContext, branchId: string) {
    await this.branch(ctx, branchId);
    return this.dataSource.getRepository(StockCountEntity).find({ where: { tenantId: ctx.tenantId, branchId }, order: { countedAt: 'DESC' }, take: 50 });
  }

  // ---------- sales ----------

  /** After a till's order reached the cloud: a paid sale uses up stock from its recipes, once. Never throws. */
  async afterOrderSynced(tenantId: string, posOrderId: string): Promise<void> {
    try {
      await this.dataSource.transaction(async (m) => {
        const order = await m.findOne(SalesOrderEntity, { where: { tenantId, posOrderId }, lock: { mode: 'pessimistic_write' } });
        // Refunded sales were paid first: the food was made, so stock stays used.
        if (!order || !order.paidAt || (order.status !== 'PAID' && order.status !== 'REFUNDED')) return;
        if (await m.exists(StockMovementEntity, { where: { tenantId, salesOrderId: order.id, type: StockMovementType.Sale } })) return;
        const usage = await this.usage(m, tenantId, order);
        const swapped = await this.substitute(m, tenantId, order.branchId, usage);
        for (const [stockItemId, milli] of usage) {
          const note = swapped.get(stockItemId);
          await this.apply(m, tenantId, order.branchId, stockItemId, -milli, { type: StockMovementType.Sale, reason: `Sale ${order.receiptNo}${note ? ` (${note})` : ''}`, by: SYSTEM, salesOrderId: order.id, at: order.paidAt });
        }
      });
    } catch (error) {
      this.log.warn(`Stock not updated for order ${posOrderId}: ${(error as Error).message}`);
    }
  }

  /** Stock used by an order's lines (not voided), from recipes. A size's own recipe wins over the product's. */
  private async usage(m: EntityManager, tenantId: string, order: SalesOrderEntity): Promise<Map<string, number>> {
    const lines = order.snapshot.lines.filter((l) => !l.voidedAt);
    const productIds = [...new Set(lines.map((l) => l.productId))];
    const total = new Map<string, number>();
    if (!productIds.length) return total;
    const recipe = await m.findBy(RecipeLineEntity, { tenantId, productId: In(productIds) });
    for (const l of lines) {
      const own = recipe.filter((r) => r.productId === l.productId && l.variantId && r.variantKey === l.variantId);
      const use = own.length ? own : recipe.filter((r) => r.productId === l.productId && r.variantKey === '');
      for (const r of use) total.set(r.stockItemId, (total.get(r.stockItemId) ?? 0) + r.quantityMilli * l.quantity);
    }
    return total;
  }

  /**
   * Ingredient swaps (advanced stock): when the branch has less of an item
   * than the sale needs, the shortfall comes from its substitute instead.
   * Changes usage in place; returns a note for each substitute used.
   */
  private async substitute(m: EntityManager, tenantId: string, branchId: string, usage: Map<string, number>): Promise<Map<string, string>> {
    const notes = new Map<string, string>();
    if (!usage.size) return notes;
    const rules = await m.findBy(StockSubstitutionEntity, { tenantId, stockItemId: In([...usage.keys()]), active: true });
    if (!rules.length) return notes;
    const names = new Map((await m.findBy(StockItemEntity, { tenantId, id: In(rules.map((r) => r.stockItemId)) })).map((i) => [i.id, i.name]));
    for (const r of rules) {
      const need = usage.get(r.stockItemId) ?? 0;
      const [row] = (await m.query(`SELECT "quantityMilli" FROM stock_level WHERE "tenantId" = $1 AND "branchId" = $2 AND "stockItemId" = $3 FOR UPDATE`, [tenantId, branchId, r.stockItemId])) as { quantityMilli: string }[];
      const have = Math.max(0, Number(row?.quantityMilli ?? 0));
      const short = need - have;
      if (short <= 0) continue;
      if (have > 0) usage.set(r.stockItemId, have);
      else usage.delete(r.stockItemId);
      const extra = Math.round((short * r.ratioMilli) / 1000);
      usage.set(r.substituteId, (usage.get(r.substituteId) ?? 0) + extra);
      notes.set(r.substituteId, `instead of ${names.get(r.stockItemId) ?? 'an ingredient'}`);
    }
    return notes;
  }

  // ---------- helpers ----------

  private async apply(
    m: EntityManager,
    tenantId: string,
    branchId: string,
    stockItemId: string,
    milli: number,
    p: { type: StockMovementType; reason: string | null; by: string; unitCostMinor?: number | null; salesOrderId?: string; stockCountId?: string; purchaseOrderId?: string; stockTransferId?: string; at?: Date },
  ): Promise<void> {
    await m.insert(StockMovementEntity, {
      id: generateShortId(),
      tenantId,
      branchId,
      stockItemId,
      type: p.type,
      quantityMilli: milli,
      unitCostMinor: p.unitCostMinor ?? null,
      salesOrderId: p.salesOrderId ?? null,
      stockCountId: p.stockCountId ?? null,
      purchaseOrderId: p.purchaseOrderId ?? null,
      stockTransferId: p.stockTransferId ?? null,
      reason: p.reason,
      by: p.by,
      at: p.at ?? new Date(),
    });
    await this.ensureLevel(m, tenantId, branchId, stockItemId);
    await m.query(
      `UPDATE stock_level SET "quantityMilli" = "quantityMilli" + $4, "updatedAt" = now() WHERE "tenantId" = $1 AND "branchId" = $2 AND "stockItemId" = $3`,
      [tenantId, branchId, stockItemId, milli],
    );
  }

  /**
   * Goods received against a purchase order (purchasing module), inside the
   * caller's transaction: a RECEIVE movement, and the item's cost becomes the
   * weighted average of the stock already in all branches and the delivery.
   */
  async receivePurchase(m: EntityManager, tenantId: string, branchId: string, stockItemId: string, milli: number, unitCostMinor: number, by: string, purchaseOrderId: string, reason: string): Promise<void> {
    if (milli <= 0) throw new BadRequestException('A delivery must be more than 0');
    const item = await m.findOne(StockItemEntity, { where: { tenantId, id: stockItemId }, lock: { mode: 'pessimistic_write' } });
    if (!item) throw new NotFoundException('Stock item not found');
    const [row] = (await m.query(`SELECT coalesce(sum(greatest("quantityMilli", 0)), 0) AS q FROM stock_level WHERE "tenantId" = $1 AND "stockItemId" = $2`, [tenantId, stockItemId])) as { q: string }[];
    const onHand = Number(row?.q ?? 0);
    const cost = item.unitCostMinor === null || onHand === 0 ? unitCostMinor : Math.round((onHand * item.unitCostMinor + milli * unitCostMinor) / (onHand + milli));
    await m.update(StockItemEntity, { tenantId, id: stockItemId }, { unitCostMinor: cost });
    await this.apply(m, tenantId, branchId, stockItemId, milli, { type: StockMovementType.Receive, reason, by, unitCostMinor, purchaseOrderId });
  }

  /**
   * Moves stock from one branch to another inside the caller's transaction
   * (advanced stock). Refuses when the sending branch does not have it.
   */
  async transfer(m: EntityManager, tenantId: string, fromBranchId: string, toBranchId: string, stockItemId: string, milli: number, by: string, stockTransferId: string, reasons: { out: string; in: string }): Promise<number | null> {
    if (milli <= 0) throw new BadRequestException('Transfer more than 0');
    const item = await m.findOneBy(StockItemEntity, { tenantId, id: stockItemId });
    if (!item) throw new NotFoundException('Stock item not found');
    await this.ensureLevel(m, tenantId, fromBranchId, stockItemId);
    const [row] = (await m.query(`SELECT "quantityMilli" FROM stock_level WHERE "tenantId" = $1 AND "branchId" = $2 AND "stockItemId" = $3 FOR UPDATE`, [tenantId, fromBranchId, stockItemId])) as { quantityMilli: string }[];
    if (Number(row!.quantityMilli) < milli) throw new ConflictException(`Not enough ${item.name} to send: ${Number(row!.quantityMilli) / 1000} ${item.unitCode} in stock`);
    const common = { type: StockMovementType.Transfer, by, unitCostMinor: item.unitCostMinor, stockTransferId };
    await this.apply(m, tenantId, fromBranchId, stockItemId, -milli, { ...common, reason: reasons.out });
    await this.apply(m, tenantId, toBranchId, stockItemId, milli, { ...common, reason: reasons.in });
    return item.unitCostMinor;
  }

  private async ensureLevel(m: EntityManager, tenantId: string, branchId: string, stockItemId: string): Promise<void> {
    await m.query(
      `INSERT INTO stock_level (id, "tenantId", "branchId", "stockItemId", "quantityMilli") VALUES ($1, $2, $3, $4, 0)
       ON CONFLICT ("tenantId", "branchId", "stockItemId") DO NOTHING`,
      [generateShortId(), tenantId, branchId, stockItemId],
    );
  }

  private async level(m: EntityManager, tenantId: string, branchId: string, stockItemId: string): Promise<number> {
    return (await m.findOneByOrFail(StockLevelEntity, { tenantId, branchId, stockItemId })).quantityMilli;
  }

  private async branch(ctx: TenantContext, branchId: string): Promise<BranchEntity> {
    assertBranchAccess(ctx, branchId);
    const b = await this.dataSource.getRepository(BranchEntity).findOneBy({ tenantId: ctx.tenantId, id: branchId });
    if (!b) throw new NotFoundException('Branch not found');
    return b;
  }

  private async product(tenantId: string, productId: string): Promise<ProductEntity> {
    const p = await this.dataSource.getRepository(ProductEntity).findOneBy({ tenantId, id: productId });
    if (!p) throw new NotFoundException('Product not found');
    return p;
  }

  private async assertUnit(tenantId: string, unitCode: string): Promise<void> {
    const tenant = await this.dataSource.getRepository(TenantEntity).findOneByOrFail({ id: tenantId });
    const pack = TAX_PACKS.get(tenant.countryCode);
    if (pack && !pack.units.some((u) => u.code === unitCode)) {
      throw new BadRequestException(`Unit ${unitCode} is not known. Use one of: ${pack.units.map((u) => u.code).join(', ')}`);
    }
  }
}
