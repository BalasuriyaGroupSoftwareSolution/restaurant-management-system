import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, In, IsNull } from 'typeorm';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { assertBranchAccess, assertTenantWideAccess } from '../tenancy/context/roles.js';
import { BranchEntity } from '../tenancy/entities/branch.entity.js';
import { TenantEntity } from '../tenancy/entities/tenant.entity.js';
import { AuditService } from '../audit/audit.service.js';
import { StockService, toMilli } from '../back-office/stock.service.js';
import { StockItemEntity, StockLevelEntity } from '../back-office/entities/index.js';
import { ProductEntity } from '../catalog/entities/product.entity.js';
import { localDateOf } from '../reservations/zoned-time.js';
import { RecipeVersionEntity, StockBatchEntity, StockSubstitutionEntity } from './stock-advanced.entities.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/**
 * Advanced stock (inventory.advanced): batches with expiry dates, recipe
 * versions and ingredient swaps. Every quantity change still goes through
 * the stock movement ledger.
 */
@Injectable()
export class StockAdvancedService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly stock: StockService,
    private readonly audit: AuditService,
  ) {}

  private async branch(ctx: TenantContext, branchId: string) {
    assertBranchAccess(ctx, branchId);
    const b = await this.dataSource.getRepository(BranchEntity).findOneBy({ tenantId: ctx.tenantId, id: branchId });
    if (!b) throw new NotFoundException('Branch not found');
    const t = await this.dataSource.getRepository(TenantEntity).findOneByOrFail({ id: ctx.tenantId });
    return { branch: b, today: localDateOf(new Date(), b.timeZone ?? t.timeZone) };
  }

  /** A delivery with a batch number and expiry: a RECEIVE movement plus the batch record. */
  async receiveBatch(ctx: TenantContext, branchId: string, input: { stockItemId: string; batchNo: string; expiresOn: string; quantity: number; unitCostMinor?: number | null }) {
    await this.branch(ctx, branchId);
    const batchNo = input.batchNo.trim();
    if (!batchNo) throw new BadRequestException('Give the batch number');
    if (!DATE.test(input.expiresOn)) throw new BadRequestException('Expiry date: YYYY-MM-DD');
    const receivedMilli = toMilli(input.quantity);
    if (receivedMilli <= 0) throw new BadRequestException('A delivery must be more than 0');
    const repo = this.dataSource.getRepository(StockBatchEntity);
    if (await repo.exists({ where: { tenantId: ctx.tenantId, branchId, stockItemId: input.stockItemId, batchNo } })) throw new ConflictException('This batch number is already recorded for this item');
    await this.stock.move(ctx, branchId, { stockItemId: input.stockItemId, type: 'RECEIVE', quantity: input.quantity, reason: `Batch ${batchNo}, use by ${input.expiresOn}`, unitCostMinor: input.unitCostMinor ?? null });
    const b = await repo.save(repo.create({ tenantId: ctx.tenantId, branchId, stockItemId: input.stockItemId, batchNo, expiresOn: input.expiresOn, receivedMilli, receivedAt: new Date(), writtenOffAt: null, writtenOffMilli: 0, createdBy: ctx.userId }));
    return { id: b.id };
  }

  /**
   * Batches at a branch with what is left of each. The level is shared out
   * first-expiring-first-used: the batches that expire last are assumed
   * to be the ones still on the shelf.
   */
  async batches(ctx: TenantContext, branchId: string, withinDays = 14) {
    const { today } = await this.branch(ctx, branchId);
    const rows = await this.dataSource.getRepository(StockBatchEntity).find({ where: { tenantId: ctx.tenantId, branchId }, order: { expiresOn: 'DESC', receivedAt: 'DESC' } });
    const itemIds = [...new Set(rows.map((r) => r.stockItemId))];
    const [items, levels] = itemIds.length
      ? await Promise.all([this.dataSource.getRepository(StockItemEntity).findBy({ tenantId: ctx.tenantId, id: In(itemIds) }), this.dataSource.getRepository(StockLevelEntity).findBy({ tenantId: ctx.tenantId, branchId, stockItemId: In(itemIds) })])
      : [[], []];
    const item = new Map(items.map((i) => [i.id, i]));
    const left = new Map(levels.map((l) => [l.stockItemId, Math.max(0, l.quantityMilli)]));
    const soon = addDays(today, withinDays);
    const out = rows.map((b) => {
      let onHandMilli = 0;
      if (!b.writtenOffAt) {
        const pool = left.get(b.stockItemId) ?? 0;
        onHandMilli = Math.min(pool, b.receivedMilli);
        left.set(b.stockItemId, pool - onHandMilli);
      }
      const i = item.get(b.stockItemId);
      const state = b.writtenOffAt ? 'WRITTEN_OFF' : onHandMilli === 0 ? 'USED' : b.expiresOn < today ? 'EXPIRED' : b.expiresOn <= soon ? 'EXPIRING' : 'OK';
      return { id: b.id, stockItemId: b.stockItemId, item: i?.name ?? '', unitCode: i?.unitCode ?? '', batchNo: b.batchNo, expiresOn: b.expiresOn, received: b.receivedMilli / 1000, onHand: onHandMilli / 1000, valueMinor: Math.round((onHandMilli * (i?.unitCostMinor ?? 0)) / 1000), state, writtenOff: b.writtenOffMilli / 1000 };
    });
    const order = { EXPIRED: 0, EXPIRING: 1, OK: 2, USED: 3, WRITTEN_OFF: 4 };
    out.sort((a, b) => order[a.state as keyof typeof order] - order[b.state as keyof typeof order] || a.expiresOn.localeCompare(b.expiresOn));
    const atRisk = out.filter((b) => b.state === 'EXPIRED' || b.state === 'EXPIRING');
    return { today, withinDays, batches: out, expiredValueMinor: out.filter((b) => b.state === 'EXPIRED').reduce((s, b) => s + b.valueMinor, 0), expiringValueMinor: atRisk.filter((b) => b.state === 'EXPIRING').reduce((s, b) => s + b.valueMinor, 0) };
  }

  /** Writes off what is left of a batch as waste (an expiry loss). */
  async writeOff(ctx: TenantContext, id: string) {
    const b = await this.dataSource.getRepository(StockBatchEntity).findOneBy({ tenantId: ctx.tenantId, id, writtenOffAt: IsNull() });
    if (!b) throw new NotFoundException('Batch not found or already written off');
    const view = (await this.batches(ctx, b.branchId)).batches.find((x) => x.id === id)!;
    if (view.onHand > 0) await this.stock.move(ctx, b.branchId, { stockItemId: b.stockItemId, type: 'WASTE', quantity: view.onHand, reason: `Expired: batch ${b.batchNo} (use by ${b.expiresOn})` });
    await this.dataSource.getRepository(StockBatchEntity).update({ id }, { writtenOffAt: new Date(), writtenOffMilli: toMilli(view.onHand) });
    await this.audit.record(ctx, { action: 'stock.batch_write_off', entityType: 'stock_batch', entityId: id, detail: { batchNo: b.batchNo, quantity: view.onHand } });
    return { writtenOff: view.onHand };
  }

  // ---------- ingredient swaps ----------

  async substitutions(ctx: TenantContext) {
    const rows = await this.dataSource.getRepository(StockSubstitutionEntity).findBy({ tenantId: ctx.tenantId, active: true });
    const ids = [...new Set(rows.flatMap((r) => [r.stockItemId, r.substituteId]))];
    const items = ids.length ? await this.dataSource.getRepository(StockItemEntity).findBy({ tenantId: ctx.tenantId, id: In(ids) }) : [];
    const name = new Map(items.map((i) => [i.id, `${i.name} (${i.unitCode})`]));
    return rows.map((r) => ({ id: r.id, stockItemId: r.stockItemId, item: name.get(r.stockItemId) ?? '', substituteId: r.substituteId, substitute: name.get(r.substituteId) ?? '', ratio: r.ratioMilli / 1000, note: r.note }));
  }

  async addSubstitution(ctx: TenantContext, input: { stockItemId: string; substituteId: string; ratio: number; note?: string | null }) {
    assertTenantWideAccess(ctx);
    if (input.stockItemId === input.substituteId) throw new BadRequestException('An item cannot replace itself');
    const ratioMilli = toMilli(input.ratio, 'Ratio');
    if (ratioMilli <= 0) throw new BadRequestException('Ratio must be more than 0');
    const n = await this.dataSource.getRepository(StockItemEntity).countBy({ tenantId: ctx.tenantId, id: In([input.stockItemId, input.substituteId]) });
    if (n !== 2) throw new NotFoundException('Stock item not found');
    const repo = this.dataSource.getRepository(StockSubstitutionEntity);
    if (await repo.exists({ where: { tenantId: ctx.tenantId, stockItemId: input.substituteId, substituteId: input.stockItemId, active: true } })) throw new ConflictException('These two items already replace each other the other way');
    return this.dataSource.transaction(async (m) => {
      await m.update(StockSubstitutionEntity, { tenantId: ctx.tenantId, stockItemId: input.stockItemId, active: true }, { active: false });
      const r = await m.save(m.create(StockSubstitutionEntity, { tenantId: ctx.tenantId, stockItemId: input.stockItemId, substituteId: input.substituteId, ratioMilli, note: input.note?.trim().slice(0, 200) || null, active: true }));
      await this.audit.record(ctx, { action: 'stock.substitution', entityType: 'stock_substitution', entityId: r.id, detail: { stockItemId: r.stockItemId, substituteId: r.substituteId, ratio: input.ratio } }, m);
      return { id: r.id };
    });
  }

  async removeSubstitution(ctx: TenantContext, id: string) {
    assertTenantWideAccess(ctx);
    const r = await this.dataSource.getRepository(StockSubstitutionEntity).update({ tenantId: ctx.tenantId, id, active: true }, { active: false });
    if (!r.affected) throw new NotFoundException('Swap not found');
    await this.audit.record(ctx, { action: 'stock.substitution_removed', entityType: 'stock_substitution', entityId: id, detail: {} });
  }

  // ---------- recipe versions ----------

  /** Each saved recipe, its cost then and what the same recipe costs at today's prices. */
  async recipeVersions(ctx: TenantContext, productId: string) {
    if (!(await this.dataSource.getRepository(ProductEntity).exists({ where: { tenantId: ctx.tenantId, id: productId } }))) throw new NotFoundException('Product not found');
    const rows = await this.dataSource.getRepository(RecipeVersionEntity).find({ where: { tenantId: ctx.tenantId, productId }, order: { version: 'DESC' }, take: 50 });
    const ids = [...new Set(rows.flatMap((r) => r.lines.map((l) => l.stockItemId)))];
    const items = ids.length ? await this.dataSource.getRepository(StockItemEntity).findBy({ tenantId: ctx.tenantId, id: In(ids) }) : [];
    const now = new Map(items.map((i) => [i.id, i]));
    // Cost of the product's own lines (not size-specific ones).
    const cost = (lines: typeof rows[number]['lines'], price: (l: (typeof lines)[number]) => number | null) =>
      lines.filter((l) => !l.variantId).reduce((s, l) => s + Math.round((l.quantityMilli * (price(l) ?? 0)) / 1000), 0);
    return rows.map((r) => ({
      version: r.version,
      savedAt: r.createdAt.toISOString(),
      lines: r.lines.map((l) => ({ stockItemId: l.stockItemId, item: now.get(l.stockItemId)?.name ?? '', variantId: l.variantId, quantity: l.quantityMilli / 1000, unitCostMinor: l.unitCostMinor })),
      costThenMinor: cost(r.lines, (l) => l.unitCostMinor),
      costNowMinor: cost(r.lines, (l) => now.get(l.stockItemId)?.unitCostMinor ?? null),
    }));
  }
}
