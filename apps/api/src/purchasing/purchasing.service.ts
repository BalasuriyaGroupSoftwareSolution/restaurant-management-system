import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, In, IsNull, type EntityManager } from 'typeorm';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { assertBranchAccess } from '../tenancy/context/roles.js';
import { BranchEntity } from '../tenancy/entities/branch.entity.js';
import { AuditService } from '../audit/audit.service.js';
import { StockService, toMilli } from '../back-office/stock.service.js';
import { StockItemEntity } from '../back-office/entities/stock-item.entity.js';
import { StockLevelEntity } from '../back-office/entities/stock-level.entity.js';
import { PurchaseOrderEntity, PurchaseOrderLineEntity, SupplierEntity, SupplierPaymentEntity, type PurchaseOrderStatus } from './purchasing.entities.js';

export interface SupplierInput {
  name?: string;
  contactName?: string | null;
  phone?: string | null;
  email?: string | null;
  address?: string | null;
  taxNumber?: string | null;
  paymentTermsDays?: number;
  note?: string | null;
}
export interface OrderLineInput {
  stockItemId: string;
  quantity: number;
  unitCostMinor: number;
}
export interface OrderInput {
  supplierId?: string;
  expectedOn?: string | null;
  note?: string | null;
  lines?: OrderLineInput[];
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const opt = (v: string | null | undefined, max: number) => {
  const t = v?.trim() || null;
  if (t && t.length > max) throw new BadRequestException(`Up to ${max} characters`);
  return t;
};
/** Value of a quantity in milli-units at a price per unit. */
const valueOf = (milli: number, unitCostMinor: number) => Math.round((milli * unitCostMinor) / 1000);

/**
 * Suppliers, purchase orders, goods received and what is owed (purchasing
 * module). Receiving books RECEIVE stock movements through the stock
 * service, so levels and costs stay in one place.
 */
@Injectable()
export class PurchasingService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly stock: StockService,
    private readonly audit: AuditService,
  ) {}

  // ---------- suppliers ----------

  private cleanSupplier(input: SupplierInput, current?: SupplierEntity) {
    const name = (input.name ?? current?.name ?? '').trim();
    if (!name || name.length > 120) throw new BadRequestException('Give the supplier a name');
    const email = input.email === undefined ? (current?.email ?? null) : opt(input.email, 254);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BadRequestException('That email does not look right');
    const terms = input.paymentTermsDays ?? current?.paymentTermsDays ?? 30;
    if (!Number.isInteger(terms) || terms < 0 || terms > 365) throw new BadRequestException('Payment terms: 0 to 365 days');
    const pick = (k: 'contactName' | 'phone' | 'address' | 'taxNumber' | 'note', max: number) => (input[k] === undefined ? (current?.[k] ?? null) : opt(input[k], max));
    return { name, email, paymentTermsDays: terms, contactName: pick('contactName', 120), phone: pick('phone', 30), address: pick('address', 300), taxNumber: pick('taxNumber', 40), note: pick('note', 500) };
  }

  async suppliers(ctx: TenantContext) {
    const rows = await this.dataSource.getRepository(SupplierEntity).find({ where: { tenantId: ctx.tenantId, archivedAt: IsNull() }, order: { name: 'ASC' } });
    const balances = await this.balances(ctx.tenantId);
    return rows.map((s) => ({ ...this.supplierView(s), ...(balances.get(s.id) ?? { receivedMinor: 0, paidMinor: 0, owedMinor: 0 }) }));
  }

  private supplierView(s: SupplierEntity) {
    return { id: s.id, name: s.name, contactName: s.contactName, phone: s.phone, email: s.email, address: s.address, taxNumber: s.taxNumber, paymentTermsDays: s.paymentTermsDays, note: s.note };
  }

  async createSupplier(ctx: TenantContext, input: SupplierInput) {
    const clean = this.cleanSupplier(input);
    return this.dataSource.transaction(async (m) => {
      await this.nameFree(m, ctx.tenantId, clean.name, null);
      const s = await m.save(m.create(SupplierEntity, { tenantId: ctx.tenantId, ...clean }));
      await this.audit.record(ctx, { action: 'purchasing.supplier.create', entityType: 'supplier', entityId: s.id, detail: { name: s.name } }, m);
      return this.supplierView(s);
    });
  }

  async updateSupplier(ctx: TenantContext, id: string, input: SupplierInput) {
    return this.dataSource.transaction(async (m) => {
      const s = await this.supplier(m, ctx.tenantId, id);
      const clean = this.cleanSupplier(input, s);
      await this.nameFree(m, ctx.tenantId, clean.name, id);
      Object.assign(s, clean);
      await m.save(s);
      await this.audit.record(ctx, { action: 'purchasing.supplier.update', entityType: 'supplier', entityId: id, detail: { ...input } }, m);
      return this.supplierView(s);
    });
  }

  async archiveSupplier(ctx: TenantContext, id: string) {
    await this.dataSource.transaction(async (m) => {
      const s = await this.supplier(m, ctx.tenantId, id);
      const open = await m.count(PurchaseOrderEntity, { where: { tenantId: ctx.tenantId, supplierId: id, status: In(['DRAFT', 'SENT', 'PARTLY_RECEIVED']) } });
      if (open) throw new ConflictException('Finish or cancel this supplier’s open purchase orders first');
      s.archivedAt = new Date();
      await m.save(s);
      await this.audit.record(ctx, { action: 'purchasing.supplier.archive', entityType: 'supplier', entityId: id, detail: { name: s.name } }, m);
    });
  }

  private async supplier(m: EntityManager, tenantId: string, id: string) {
    const s = await m.findOne(SupplierEntity, { where: { tenantId, id, archivedAt: IsNull() } });
    if (!s) throw new NotFoundException('Supplier not found');
    return s;
  }

  private async nameFree(m: EntityManager, tenantId: string, name: string, id: string | null) {
    const clash = await m.createQueryBuilder(SupplierEntity, 's').where('s.tenantId = :tenantId AND lower(s.name) = lower(:name) AND s.archivedAt IS NULL', { tenantId, name }).getOne();
    if (clash && clash.id !== id) throw new ConflictException(`There is already a supplier called ${clash.name}`);
  }

  /** Per supplier: value of goods received, paid, and still owed. */
  private async balances(tenantId: string) {
    const received = (await this.dataSource.query(
      `SELECT o."supplierId" AS id, coalesce(sum(l."receivedValueMinor"), 0) AS v FROM purchase_order o JOIN purchase_order_line l ON l."purchaseOrderId" = o.id AND l."tenantId" = o."tenantId" WHERE o."tenantId" = $1 GROUP BY o."supplierId"`,
      [tenantId],
    )) as { id: string; v: string }[];
    const paid = (await this.dataSource.query(`SELECT "supplierId" AS id, coalesce(sum("amountMinor"), 0) AS v FROM supplier_payment WHERE "tenantId" = $1 GROUP BY "supplierId"`, [tenantId])) as { id: string; v: string }[];
    const map = new Map<string, { receivedMinor: number; paidMinor: number; owedMinor: number }>();
    for (const r of received) map.set(r.id, { receivedMinor: Number(r.v), paidMinor: 0, owedMinor: Number(r.v) });
    for (const p of paid) {
      const e = map.get(p.id) ?? { receivedMinor: 0, paidMinor: 0, owedMinor: 0 };
      e.paidMinor = Number(p.v);
      e.owedMinor = e.receivedMinor - e.paidMinor;
      map.set(p.id, e);
    }
    return map;
  }

  async recordPayment(ctx: TenantContext, supplierId: string, input: { amountMinor: number; paidOn: string; method: SupplierPaymentEntity['method']; reference?: string | null }) {
    if (!Number.isInteger(input.amountMinor) || input.amountMinor === 0) throw new BadRequestException('The amount cannot be 0 (use a minus amount to reverse a payment)');
    if (!DATE.test(input.paidOn ?? '')) throw new BadRequestException('Paid on: YYYY-MM-DD');
    if (!['CASH', 'BANK', 'CARD', 'CHEQUE', 'OTHER'].includes(input.method)) throw new BadRequestException('Method: CASH, BANK, CARD, CHEQUE or OTHER');
    return this.dataSource.transaction(async (m) => {
      await this.supplier(m, ctx.tenantId, supplierId);
      const p = await m.save(m.create(SupplierPaymentEntity, { tenantId: ctx.tenantId, supplierId, amountMinor: input.amountMinor, paidOn: input.paidOn, method: input.method, reference: opt(input.reference, 80), recordedBy: ctx.userId }));
      await this.audit.record(ctx, { action: 'purchasing.supplier.payment', entityType: 'supplier', entityId: supplierId, detail: { amountMinor: p.amountMinor, paidOn: p.paidOn, method: p.method } }, m);
      return p;
    });
  }

  async payments(ctx: TenantContext, supplierId: string) {
    await this.supplier(this.dataSource.manager, ctx.tenantId, supplierId);
    return this.dataSource.getRepository(SupplierPaymentEntity).find({ where: { tenantId: ctx.tenantId, supplierId }, order: { paidOn: 'DESC', createdAt: 'DESC' } });
  }

  // ---------- purchase orders ----------

  private async branch(m: EntityManager, ctx: TenantContext, branchId: string) {
    assertBranchAccess(ctx, branchId);
    if (!(await m.exists(BranchEntity, { where: { tenantId: ctx.tenantId, id: branchId } }))) throw new NotFoundException('Branch not found');
  }

  private async order(m: EntityManager, ctx: TenantContext, id: string, lock = false) {
    const o = await m.findOne(PurchaseOrderEntity, { where: { tenantId: ctx.tenantId, id }, ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}) });
    if (!o) throw new NotFoundException('Purchase order not found');
    assertBranchAccess(ctx, o.branchId);
    return o;
  }

  private async view(m: EntityManager, o: PurchaseOrderEntity) {
    const lines = await m.find(PurchaseOrderLineEntity, { where: { tenantId: o.tenantId, purchaseOrderId: o.id }, order: { sortOrder: 'ASC' } });
    const items = lines.length ? await m.find(StockItemEntity, { where: { tenantId: o.tenantId, id: In(lines.map((l) => l.stockItemId)) } }) : [];
    const supplier = await m.findOne(SupplierEntity, { where: { tenantId: o.tenantId, id: o.supplierId } });
    const byId = new Map(items.map((i) => [i.id, i]));
    const viewLines = lines.map((l) => ({
      id: l.id,
      stockItemId: l.stockItemId,
      name: byId.get(l.stockItemId)?.name ?? '?',
      unitCode: byId.get(l.stockItemId)?.unitCode ?? '',
      quantity: l.quantityMilli / 1000,
      received: l.receivedMilli / 1000,
      unitCostMinor: l.unitCostMinor,
      lineTotalMinor: valueOf(l.quantityMilli, l.unitCostMinor),
      receivedValueMinor: l.receivedValueMinor,
    }));
    return {
      id: o.id,
      number: o.number,
      branchId: o.branchId,
      supplierId: o.supplierId,
      supplierName: supplier?.name ?? '?',
      status: o.status,
      expectedOn: o.expectedOn,
      note: o.note,
      sentAt: o.sentAt?.toISOString() ?? null,
      closedAt: o.closedAt?.toISOString() ?? null,
      createdAt: o.createdAt.toISOString(),
      totalMinor: viewLines.reduce((s, l) => s + l.lineTotalMinor, 0),
      receivedValueMinor: viewLines.reduce((s, l) => s + l.receivedValueMinor, 0),
      lines: viewLines,
    };
  }

  async listOrders(ctx: TenantContext, branchId: string, status?: string) {
    await this.branch(this.dataSource.manager, ctx, branchId);
    const rows = await this.dataSource.getRepository(PurchaseOrderEntity).find({
      where: { tenantId: ctx.tenantId, branchId, ...(status ? { status: status as PurchaseOrderStatus } : {}) },
      order: { createdAt: 'DESC' },
      take: 200,
    });
    return Promise.all(rows.map((o) => this.view(this.dataSource.manager, o)));
  }

  async getOrder(ctx: TenantContext, id: string) {
    return this.view(this.dataSource.manager, await this.order(this.dataSource.manager, ctx, id));
  }

  private async cleanLines(m: EntityManager, tenantId: string, lines: OrderLineInput[]) {
    if (!lines.length) throw new BadRequestException('Add at least one item');
    if (lines.length > 200) throw new BadRequestException('Up to 200 lines');
    const ids = lines.map((l) => l.stockItemId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('An item is on the order twice');
    const items = await m.find(StockItemEntity, { where: { tenantId, id: In(ids), archivedAt: IsNull() } });
    if (items.length !== ids.length) throw new BadRequestException('Unknown stock item on the order');
    return lines.map((l, i) => {
      const quantityMilli = toMilli(l.quantity);
      if (quantityMilli <= 0) throw new BadRequestException('Order more than 0');
      if (!Number.isInteger(l.unitCostMinor) || l.unitCostMinor < 0) throw new BadRequestException('Price must be 0 or more');
      return { stockItemId: l.stockItemId, quantityMilli, unitCostMinor: l.unitCostMinor, sortOrder: i };
    });
  }

  private async nextNumber(m: EntityManager, tenantId: string) {
    await m.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`po-number:${tenantId}`]);
    const [row] = (await m.query(`SELECT count(*)::int AS n FROM purchase_order WHERE "tenantId" = $1`, [tenantId])) as { n: number }[];
    return `PO-${String((row?.n ?? 0) + 1).padStart(5, '0')}`;
  }

  async createOrder(ctx: TenantContext, branchId: string, input: OrderInput) {
    return this.dataSource.transaction(async (m) => {
      await this.branch(m, ctx, branchId);
      await this.supplier(m, ctx.tenantId, input.supplierId ?? '');
      if (input.expectedOn && !DATE.test(input.expectedOn)) throw new BadRequestException('Expected on: YYYY-MM-DD');
      const lines = await this.cleanLines(m, ctx.tenantId, input.lines ?? []);
      const o = await m.save(m.create(PurchaseOrderEntity, { tenantId: ctx.tenantId, branchId, supplierId: input.supplierId!, number: await this.nextNumber(m, ctx.tenantId), status: 'DRAFT', expectedOn: input.expectedOn ?? null, note: opt(input.note, 500), createdBy: ctx.userId }));
      await m.save(lines.map((l) => m.create(PurchaseOrderLineEntity, { tenantId: ctx.tenantId, purchaseOrderId: o.id, ...l })));
      await this.audit.record(ctx, { action: 'purchasing.order.create', entityType: 'purchase_order', entityId: o.id, detail: { number: o.number, supplierId: o.supplierId, lines: lines.length } }, m);
      return this.view(m, o);
    });
  }

  async updateOrder(ctx: TenantContext, id: string, input: OrderInput) {
    return this.dataSource.transaction(async (m) => {
      const o = await this.order(m, ctx, id, true);
      if (o.status !== 'DRAFT') throw new ConflictException('Only a draft order can be changed');
      if (input.supplierId !== undefined) {
        await this.supplier(m, ctx.tenantId, input.supplierId);
        o.supplierId = input.supplierId;
      }
      if (input.expectedOn !== undefined) {
        if (input.expectedOn && !DATE.test(input.expectedOn)) throw new BadRequestException('Expected on: YYYY-MM-DD');
        o.expectedOn = input.expectedOn || null;
      }
      if (input.note !== undefined) o.note = opt(input.note, 500);
      await m.save(o);
      if (input.lines) {
        const lines = await this.cleanLines(m, ctx.tenantId, input.lines);
        await m.delete(PurchaseOrderLineEntity, { tenantId: ctx.tenantId, purchaseOrderId: o.id });
        await m.save(lines.map((l) => m.create(PurchaseOrderLineEntity, { tenantId: ctx.tenantId, purchaseOrderId: o.id, ...l })));
      }
      await this.audit.record(ctx, { action: 'purchasing.order.update', entityType: 'purchase_order', entityId: o.id, detail: { number: o.number } }, m);
      return this.view(m, o);
    });
  }

  /** Marks a draft as sent to the supplier (DineFlow does not send it; print or share it). */
  async sendOrder(ctx: TenantContext, id: string) {
    return this.dataSource.transaction(async (m) => {
      const o = await this.order(m, ctx, id, true);
      if (o.status !== 'DRAFT') throw new ConflictException('Only a draft order can be sent');
      o.status = 'SENT';
      o.sentAt = new Date();
      await m.save(o);
      await this.audit.record(ctx, { action: 'purchasing.order.send', entityType: 'purchase_order', entityId: o.id, detail: { number: o.number } }, m);
      return this.view(m, o);
    });
  }

  async cancelOrder(ctx: TenantContext, id: string, reason?: string) {
    return this.dataSource.transaction(async (m) => {
      const o = await this.order(m, ctx, id, true);
      if (o.status !== 'DRAFT' && o.status !== 'SENT') throw new ConflictException('Goods were received on this order: close it instead');
      o.status = 'CANCELLED';
      o.closedAt = new Date();
      await m.save(o);
      await this.audit.record(ctx, { action: 'purchasing.order.cancel', entityType: 'purchase_order', entityId: o.id, detail: { number: o.number, reason: reason ?? null } }, m);
      return this.view(m, o);
    });
  }

  /** Closes a part-received order: the rest is not coming. */
  async closeOrder(ctx: TenantContext, id: string, reason?: string) {
    return this.dataSource.transaction(async (m) => {
      const o = await this.order(m, ctx, id, true);
      if (o.status !== 'PARTLY_RECEIVED') throw new ConflictException('Only a part-received order can be closed short');
      o.status = 'RECEIVED';
      o.closedAt = new Date();
      await m.save(o);
      await this.audit.record(ctx, { action: 'purchasing.order.close', entityType: 'purchase_order', entityId: o.id, detail: { number: o.number, reason: reason ?? null } }, m);
      return this.view(m, o);
    });
  }

  /**
   * Goods arrived: books each line into stock at the branch (at the price on
   * the delivery note if it differs), and moves the order to part or fully
   * received.
   */
  async receive(ctx: TenantContext, id: string, input: { lines: { lineId: string; quantity: number; unitCostMinor?: number }[]; note?: string | null }) {
    if (!input.lines?.length) throw new BadRequestException('Receive at least one line');
    return this.dataSource.transaction(async (m) => {
      const o = await this.order(m, ctx, id, true);
      if (o.status !== 'SENT' && o.status !== 'PARTLY_RECEIVED') throw new ConflictException(o.status === 'DRAFT' ? 'Mark the order as sent first' : 'This order is closed');
      const lines = await m.find(PurchaseOrderLineEntity, { where: { tenantId: ctx.tenantId, purchaseOrderId: o.id } });
      const byId = new Map(lines.map((l) => [l.id, l]));
      const seen = new Set<string>();
      for (const r of input.lines) {
        const line = byId.get(r.lineId);
        if (!line) throw new BadRequestException('A line is not on this order');
        if (seen.has(r.lineId)) throw new BadRequestException('A line is received twice');
        seen.add(r.lineId);
        const milli = toMilli(r.quantity);
        if (milli <= 0) throw new BadRequestException('Receive more than 0');
        const cost = r.unitCostMinor ?? line.unitCostMinor;
        if (!Number.isInteger(cost) || cost < 0) throw new BadRequestException('Price must be 0 or more');
        await this.stock.receivePurchase(m, ctx.tenantId, o.branchId, line.stockItemId, milli, cost, ctx.userId, o.id, `Received on ${o.number}${input.note?.trim() ? `: ${input.note.trim().slice(0, 200)}` : ''}`);
        line.receivedMilli += milli;
        line.receivedValueMinor += valueOf(milli, cost);
        await m.save(line);
      }
      const complete = lines.every((l) => l.receivedMilli >= l.quantityMilli);
      o.status = complete ? 'RECEIVED' : 'PARTLY_RECEIVED';
      if (complete) o.closedAt = new Date();
      await m.save(o);
      await this.audit.record(ctx, { action: 'purchasing.order.receive', entityType: 'purchase_order', entityId: o.id, detail: { number: o.number, lines: input.lines.length, status: o.status } }, m);
      return this.view(m, o);
    });
  }

  /** Items under their reorder level at a branch, with how much to order and the last supplier and price. */
  async suggestions(ctx: TenantContext, branchId: string) {
    await this.branch(this.dataSource.manager, ctx, branchId);
    const items = await this.dataSource.getRepository(StockItemEntity).find({ where: { tenantId: ctx.tenantId, archivedAt: IsNull() }, order: { name: 'ASC' } });
    const levels = new Map((await this.dataSource.getRepository(StockLevelEntity).find({ where: { tenantId: ctx.tenantId, branchId } })).map((l) => [l.stockItemId, l.quantityMilli]));
    const onOrder = new Map(
      ((await this.dataSource.query(
        `SELECT l."stockItemId" AS id, sum(greatest(l."quantityMilli" - l."receivedMilli", 0)) AS q FROM purchase_order_line l JOIN purchase_order o ON o.id = l."purchaseOrderId" WHERE o."tenantId" = $1 AND o."branchId" = $2 AND o.status IN ('DRAFT', 'SENT', 'PARTLY_RECEIVED') GROUP BY l."stockItemId"`,
        [ctx.tenantId, branchId],
      )) as { id: string; q: string }[]).map((r) => [r.id, Number(r.q)]),
    );
    const last = new Map(
      ((await this.dataSource.query(
        `SELECT DISTINCT ON (l."stockItemId") l."stockItemId" AS id, o."supplierId" AS "supplierId", l."unitCostMinor" AS cost FROM purchase_order_line l JOIN purchase_order o ON o.id = l."purchaseOrderId" WHERE o."tenantId" = $1 AND o.status <> 'CANCELLED' ORDER BY l."stockItemId", o."createdAt" DESC`,
        [ctx.tenantId],
      )) as { id: string; supplierId: string; cost: string }[]).map((r) => [r.id, { supplierId: r.supplierId, unitCostMinor: Number(r.cost) }]),
    );
    return items
      .filter((i) => i.reorderLevelMilli > 0)
      .map((i) => {
        const level = levels.get(i.id) ?? 0;
        const coming = onOrder.get(i.id) ?? 0;
        // Bring it back to twice the reorder level, counting what is already on order.
        const need = Math.max(0, i.reorderLevelMilli * 2 - level - coming);
        return { item: i, level, coming, need };
      })
      .filter((x) => x.level < x.item.reorderLevelMilli && x.need > 0)
      .map(({ item, level, coming, need }) => ({
        stockItemId: item.id,
        name: item.name,
        unitCode: item.unitCode,
        level: level / 1000,
        reorderLevel: item.reorderLevelMilli / 1000,
        onOrder: coming / 1000,
        suggested: Math.ceil(need / 1000),
        lastSupplierId: last.get(item.id)?.supplierId ?? null,
        unitCostMinor: last.get(item.id)?.unitCostMinor ?? item.unitCostMinor,
      }));
  }

  /** Goods received by supplier between two dates (inclusive), for the owner and the accountant. */
  async purchasesReport(ctx: TenantContext, from: string, to: string, branchId?: string) {
    if (!DATE.test(from ?? '') || !DATE.test(to ?? '') || from > to) throw new BadRequestException('from and to as YYYY-MM-DD, from first');
    if (branchId) assertBranchAccess(ctx, branchId);
    else if (ctx.branchId) branchId = ctx.branchId;
    const rows = (await this.dataSource.query(
      `SELECT o."supplierId" AS "supplierId", s.name AS name, count(DISTINCT o.id)::int AS orders, coalesce(sum(mv."quantityMilli" * mv."unitCostMinor" / 1000.0), 0) AS value
         FROM stock_movement mv
         JOIN purchase_order o ON o.id = mv."purchaseOrderId" AND o."tenantId" = mv."tenantId"
         JOIN supplier s ON s.id = o."supplierId"
        WHERE mv."tenantId" = $1 AND mv.type = 'RECEIVE' AND mv.at >= $2::date AND mv.at < ($3::date + 1) ${branchId ? 'AND mv."branchId" = $4' : ''}
        GROUP BY o."supplierId", s.name ORDER BY value DESC`,
      [ctx.tenantId, from, to, ...(branchId ? [branchId] : [])],
    )) as { supplierId: string; name: string; orders: number; value: string }[];
    const bySupplier = rows.map((r) => ({ supplierId: r.supplierId, name: r.name, orders: r.orders, receivedMinor: Math.round(Number(r.value)) }));
    return { from, to, branchId: branchId ?? null, totalMinor: bySupplier.reduce((s, r) => s + r.receivedMinor, 0), bySupplier };
  }
}
