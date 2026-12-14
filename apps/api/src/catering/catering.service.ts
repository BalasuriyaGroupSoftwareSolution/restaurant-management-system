import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Between, DataSource, In, type EntityManager } from 'typeorm';
import type { TenantContext } from '../tenancy/context/tenant-context.js';
import { assertBranchAccess } from '../tenancy/context/roles.js';
import { BranchEntity } from '../tenancy/entities/branch.entity.js';
import { AuditService } from '../audit/audit.service.js';
import { ProductEntity } from '../catalog/entities/product.entity.js';
import { RecipeLineEntity } from '../back-office/entities/recipe-line.entity.js';
import { StockItemEntity } from '../back-office/entities/stock-item.entity.js';
import { StockLevelEntity } from '../back-office/entities/stock-level.entity.js';
import { CateringOrderEntity, CateringPackageEntity, type CateringComponent, type CateringLine, type CateringPayment, type CateringStatus } from './catering.entities.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const clean = (v: string | null | undefined, max: number) => v?.trim().slice(0, max) || null;
/** Where each status may go next. */
const NEXT: Record<CateringStatus, CateringStatus[]> = {
  QUOTE: ['CONFIRMED', 'CANCELLED'],
  CONFIRMED: ['PREPARING', 'CANCELLED'],
  PREPARING: ['DELIVERED', 'CANCELLED'],
  DELIVERED: ['COMPLETED'],
  COMPLETED: [],
  CANCELLED: [],
};

export interface CateringInput {
  customerName: string;
  customerPhone: string;
  customerEmail?: string | null;
  eventDate: string;
  eventTime?: string | null;
  guests: number;
  venue?: string | null;
  lines: CateringLine[];
  notes?: string | null;
}

/**
 * Catering (Phase 7): quotes and event orders with deposits. These are
 * the restaurant's working records; the tax invoice is issued from the
 * till or the tax invoices page as usual.
 */
@Injectable()
export class CateringService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  /** Checks dishes and packages belong to this restaurant and copies each package's dishes onto its line. */
  private async resolve(m: EntityManager, tenantId: string, guests: number, lines: CateringLine[]): Promise<CateringLine[]> {
    const pkgIds = [...new Set(lines.map((l) => l.packageId).filter((x): x is string => !!x))];
    const pkgs = pkgIds.length ? await m.findBy(CateringPackageEntity, { tenantId, id: In(pkgIds) }) : [];
    const out = lines.map((l) => {
      if (!l.packageId) return { description: l.description, quantity: l.quantity, unitPriceMinor: l.unitPriceMinor, productId: l.productId ?? null };
      const p = pkgs.find((x) => x.id === l.packageId);
      if (!p) throw new NotFoundException('Package not found');
      if (guests < p.minGuests) throw new BadRequestException(`${p.name} is for at least ${p.minGuests} guests`);
      return { description: l.description, quantity: l.quantity, unitPriceMinor: l.unitPriceMinor, productId: null, packageId: p.id, components: p.items };
    });
    const productIds = [...new Set(out.flatMap((l) => [l.productId, ...(('components' in l ? l.components : []) ?? []).map((c: CateringComponent) => c.productId)]).filter((x): x is string => !!x))];
    if (productIds.length && (await m.countBy(ProductEntity, { tenantId, id: In(productIds) })) !== productIds.length) throw new BadRequestException('Unknown dish on the order');
    return out;
  }

  private check(input: CateringInput) {
    if (!input.customerName.trim() || input.customerPhone.replace(/\D/g, '').length < 7) throw new BadRequestException('Name and a phone number are needed');
    if (!DATE.test(input.eventDate)) throw new BadRequestException('Event date: YYYY-MM-DD');
    if (input.eventTime && !TIME.test(input.eventTime)) throw new BadRequestException('Event time: HH:MM');
    if (!Number.isInteger(input.guests) || input.guests < 1 || input.guests > 10000) throw new BadRequestException('Guests: 1 to 10000');
    if (!input.lines.length) throw new BadRequestException('Add at least one line');
    const lines = input.lines.map((l) => {
      if (!l.description.trim()) throw new BadRequestException('Every line needs a description');
      if (!(l.quantity > 0) || Math.round(l.quantity * 1000) !== l.quantity * 1000) throw new BadRequestException('Quantity must be more than 0');
      if (!Number.isSafeInteger(l.unitPriceMinor) || l.unitPriceMinor < 0) throw new BadRequestException('Price must be 0 or more');
      return { description: l.description.trim().slice(0, 200), quantity: l.quantity, unitPriceMinor: l.unitPriceMinor, productId: l.productId ?? null, packageId: l.packageId ?? null };
    });
    return { lines, totalMinor: lines.reduce((s, l) => s + Math.round(l.quantity * l.unitPriceMinor), 0) };
  }

  private view(o: CateringOrderEntity) {
    return {
      id: o.id,
      number: o.number,
      branchId: o.branchId,
      customerName: o.customerName,
      customerPhone: o.customerPhone,
      customerEmail: o.customerEmail,
      eventDate: o.eventDate,
      eventTime: o.eventTime,
      guests: o.guests,
      venue: o.venue,
      lines: o.lines,
      totalMinor: o.totalMinor,
      paidMinor: o.paidMinor,
      balanceMinor: o.totalMinor - o.paidMinor,
      payments: o.payments,
      status: o.status,
      next: NEXT[o.status],
      notes: o.notes,
      cancelReason: o.cancelReason,
      createdAt: o.createdAt.toISOString(),
    };
  }

  async list(ctx: TenantContext, branchId: string, from?: string, to?: string) {
    assertBranchAccess(ctx, branchId);
    if (!from || !to || !DATE.test(from) || !DATE.test(to) || from > to) throw new BadRequestException('from and to as YYYY-MM-DD, from first');
    const rows = await this.dataSource.getRepository(CateringOrderEntity).find({ where: { tenantId: ctx.tenantId, branchId, eventDate: Between(from, to) }, order: { eventDate: 'ASC', eventTime: 'ASC' }, take: 500 });
    const live = rows.filter((r) => r.status !== 'CANCELLED');
    return {
      orders: rows.map((o) => this.view(o)),
      summary: {
        quotes: live.filter((r) => r.status === 'QUOTE').length,
        confirmed: live.filter((r) => r.status !== 'QUOTE').length,
        guests: live.filter((r) => r.status !== 'QUOTE').reduce((s, r) => s + r.guests, 0),
        valueMinor: live.filter((r) => r.status !== 'QUOTE').reduce((s, r) => s + r.totalMinor, 0),
        balanceMinor: live.filter((r) => r.status !== 'QUOTE').reduce((s, r) => s + r.totalMinor - r.paidMinor, 0),
      },
    };
  }

  private async nextNumber(m: EntityManager, tenantId: string) {
    await m.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`catering-number:${tenantId}`]);
    const [row] = (await m.query(`SELECT count(*)::int AS n FROM catering_order WHERE "tenantId" = $1`, [tenantId])) as { n: number }[];
    return `CT-${String((row?.n ?? 0) + 1).padStart(5, '0')}`;
  }

  private async locked(m: EntityManager, ctx: TenantContext, id: string) {
    const o = await m.findOne(CateringOrderEntity, { where: { tenantId: ctx.tenantId, id }, lock: { mode: 'pessimistic_write' } });
    if (!o) throw new NotFoundException('Catering order not found');
    assertBranchAccess(ctx, o.branchId);
    return o;
  }

  async create(ctx: TenantContext, branchId: string, input: CateringInput) {
    assertBranchAccess(ctx, branchId);
    const checked = this.check(input);
    const totalMinor = checked.totalMinor;
    return this.dataSource.transaction(async (m) => {
      if (!(await m.exists(BranchEntity, { where: { tenantId: ctx.tenantId, id: branchId } }))) throw new NotFoundException('Branch not found');
      const lines = await this.resolve(m, ctx.tenantId, input.guests, checked.lines);
      const o = await m.save(
        m.create(CateringOrderEntity, {
          tenantId: ctx.tenantId,
          number: await this.nextNumber(m, ctx.tenantId),
          branchId,
          customerName: input.customerName.trim().slice(0, 120),
          customerPhone: input.customerPhone.trim().slice(0, 30),
          customerEmail: clean(input.customerEmail, 254),
          eventDate: input.eventDate,
          eventTime: input.eventTime || null,
          guests: input.guests,
          venue: clean(input.venue, 400),
          lines,
          totalMinor,
          payments: [],
          paidMinor: 0,
          status: 'QUOTE',
          notes: clean(input.notes, 1000),
          cancelReason: null,
          createdBy: ctx.staffMemberId ?? null,
        }),
      );
      await this.audit.record(ctx, { action: 'catering.create', entityType: 'catering_order', entityId: o.id, detail: { number: o.number, totalMinor } }, m);
      return this.view(o);
    });
  }

  /** Details and lines can change while it is a quote; after that only the details (date, venue, notes, guests). */
  async update(ctx: TenantContext, id: string, input: CateringInput) {
    const { lines: given, totalMinor } = this.check(input);
    return this.dataSource.transaction(async (m) => {
      const o = await this.locked(m, ctx, id);
      if (o.status === 'COMPLETED' || o.status === 'CANCELLED') throw new ConflictException('A completed or cancelled order cannot be changed');
      const key = (ls: CateringLine[]) => JSON.stringify(ls.map((l) => [l.description, Number(l.quantity), Number(l.unitPriceMinor), l.productId ?? null, l.packageId ?? null]));
      const linesChangedRaw = key(given) !== key(o.lines);
      const lines = linesChangedRaw ? await this.resolve(m, ctx.tenantId, input.guests, given) : o.lines;
      const linesChanged = linesChangedRaw;
      if (linesChanged && o.status !== 'QUOTE') throw new ConflictException('The items and prices are fixed once the order is confirmed');
      Object.assign(o, {
        customerName: input.customerName.trim().slice(0, 120),
        customerPhone: input.customerPhone.trim().slice(0, 30),
        customerEmail: clean(input.customerEmail, 254),
        eventDate: input.eventDate,
        eventTime: input.eventTime || null,
        guests: input.guests,
        venue: clean(input.venue, 400),
        notes: clean(input.notes, 1000),
        ...(linesChanged ? { lines, totalMinor } : {}),
      });
      await m.save(o);
      await this.audit.record(ctx, { action: 'catering.update', entityType: 'catering_order', entityId: o.id, detail: { linesChanged } }, m);
      return this.view(o);
    });
  }

  async move(ctx: TenantContext, id: string, status: CateringStatus, reason?: string | null) {
    return this.dataSource.transaction(async (m) => {
      const o = await this.locked(m, ctx, id);
      if (!NEXT[o.status].includes(status)) throw new ConflictException(`A ${o.status.toLowerCase()} order cannot become ${status.toLowerCase()}`);
      if (status === 'CANCELLED' && !reason?.trim()) throw new BadRequestException('Say why it was cancelled');
      if (status === 'COMPLETED' && o.paidMinor < o.totalMinor) throw new ConflictException(`There is still ${((o.totalMinor - o.paidMinor) / 100).toFixed(2)} to pay`);
      const before = o.status;
      o.status = status;
      if (status === 'CANCELLED') o.cancelReason = reason!.trim().slice(0, 300);
      await m.save(o);
      await this.audit.record(ctx, { action: 'catering.status', entityType: 'catering_order', entityId: o.id, detail: { before, status, reason: reason ?? null } }, m);
      return this.view(o);
    });
  }

  /** A deposit or payment taken. Payments are added, never edited. */
  async pay(ctx: TenantContext, id: string, amountMinor: number, method: CateringPayment['method'], reference?: string | null) {
    if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) throw new BadRequestException('Amount must be more than 0');
    return this.dataSource.transaction(async (m) => {
      const o = await this.locked(m, ctx, id);
      if (o.status === 'CANCELLED' || o.status === 'COMPLETED') throw new ConflictException('This order is closed');
      if (o.paidMinor + amountMinor > o.totalMinor) throw new ConflictException(`That is more than the ${((o.totalMinor - o.paidMinor) / 100).toFixed(2)} still to pay`);
      o.payments = [...o.payments, { at: new Date().toISOString(), amountMinor, method, reference: clean(reference, 60), by: ctx.staffMemberId ?? null }];
      o.paidMinor += amountMinor;
      await m.save(o);
      await this.audit.record(ctx, { action: 'catering.pay', entityType: 'catering_order', entityId: o.id, detail: { amountMinor, method } }, m);
      return this.view(o);
    });
  }

  // ---------- packages ----------

  private pkgView(p: CateringPackageEntity) {
    return { id: p.id, name: p.name, description: p.description, pricePerGuestMinor: p.pricePerGuestMinor, minGuests: p.minGuests, items: p.items, active: p.active };
  }

  async packages(ctx: TenantContext) {
    const rows = await this.dataSource.getRepository(CateringPackageEntity).find({ where: { tenantId: ctx.tenantId }, order: { active: 'DESC', name: 'ASC' } });
    return rows.map((p) => this.pkgView(p));
  }

  async savePackage(ctx: TenantContext, id: string | null, input: { name: string; description?: string | null; pricePerGuestMinor: number; minGuests: number; items: CateringComponent[]; active?: boolean }) {
    if (!input.name.trim()) throw new BadRequestException('Give the package a name');
    if (!input.items.length) throw new BadRequestException('Add the dishes in the package');
    const items = input.items.map((i) => {
      if (!i.description.trim()) throw new BadRequestException('Every dish needs a name');
      if (!(i.quantity > 0) || Math.round(i.quantity * 1000) !== i.quantity * 1000) throw new BadRequestException('Portions per guest must be more than 0');
      return { productId: i.productId || null, description: i.description.trim().slice(0, 200), quantity: i.quantity };
    });
    return this.dataSource.transaction(async (m) => {
      const ids = [...new Set(items.map((i) => i.productId).filter((x): x is string => !!x))];
      if (ids.length && (await m.countBy(ProductEntity, { tenantId: ctx.tenantId, id: In(ids) })) !== ids.length) throw new BadRequestException('Unknown dish in the package');
      const clash = await m.findOne(CateringPackageEntity, { where: { tenantId: ctx.tenantId, name: input.name.trim() } });
      if (clash && clash.id !== id) throw new ConflictException('There is already a package with this name');
      const fields = { name: input.name.trim().slice(0, 80), description: clean(input.description, 500), pricePerGuestMinor: input.pricePerGuestMinor, minGuests: input.minGuests, items, active: input.active ?? true };
      let p: CateringPackageEntity;
      if (id) {
        const found = await m.findOne(CateringPackageEntity, { where: { tenantId: ctx.tenantId, id } });
        if (!found) throw new NotFoundException('Package not found');
        p = await m.save(Object.assign(found, fields));
      } else p = await m.save(m.create(CateringPackageEntity, { tenantId: ctx.tenantId, ...fields }));
      await this.audit.record(ctx, { action: id ? 'catering_package.update' : 'catering_package.create', entityType: 'catering_package', entityId: p.id, detail: { name: p.name, pricePerGuestMinor: p.pricePerGuestMinor } }, m);
      return this.pkgView(p);
    });
  }

  // ---------- event costing ----------

  /**
   * What the event should cost to make, from the dishes' recipes and the
   * ingredients' current costs, and the ingredients needed against what
   * the branch holds now. An ESTIMATE: lines without a dish or a recipe
   * are listed as not costed.
   */
  async costing(ctx: TenantContext, id: string) {
    const o = await this.dataSource.getRepository(CateringOrderEntity).findOne({ where: { tenantId: ctx.tenantId, id } });
    if (!o) throw new NotFoundException('Catering order not found');
    assertBranchAccess(ctx, o.branchId);
    // Portions of each dish across the whole order.
    const portions = new Map<string, number>();
    const add = (productId: string, n: number) => portions.set(productId, (portions.get(productId) ?? 0) + n);
    for (const l of o.lines) {
      if (l.productId) add(l.productId, Number(l.quantity));
      for (const c of l.components ?? []) if (c.productId) add(c.productId, Number(c.quantity) * Number(l.quantity));
    }
    const productIds = [...portions.keys()];
    const [recipes, items, levels] = await Promise.all([
      productIds.length ? this.dataSource.getRepository(RecipeLineEntity).findBy({ tenantId: ctx.tenantId, productId: In(productIds), variantKey: '' }) : [],
      this.dataSource.getRepository(StockItemEntity).findBy({ tenantId: ctx.tenantId }),
      this.dataSource.getRepository(StockLevelEntity).findBy({ tenantId: ctx.tenantId, branchId: o.branchId }),
    ]);
    const itemMap = new Map(items.map((i) => [i.id, i]));
    const unitCost = new Map<string, number | null>();
    for (const pid of productIds) {
      const r = recipes.filter((x) => x.productId === pid);
      if (!r.length || r.some((x) => itemMap.get(x.stockItemId)?.unitCostMinor == null)) unitCost.set(pid, null);
      else unitCost.set(pid, r.reduce((s, x) => s + (x.quantityMilli * itemMap.get(x.stockItemId)!.unitCostMinor!) / 1000, 0));
    }
    const notCosted: string[] = [];
    const lines = o.lines.map((l) => {
      const parts: { productId: string | null; description: string; portions: number }[] = l.components?.length
        ? l.components.map((c) => ({ productId: c.productId, description: c.description, portions: Number(c.quantity) * Number(l.quantity) }))
        : [{ productId: l.productId ?? null, description: l.description, portions: Number(l.quantity) }];
      let cost = 0;
      let complete = true;
      for (const p of parts) {
        const c = p.productId ? unitCost.get(p.productId) : null;
        if (c == null) {
          complete = false;
          notCosted.push(p.description);
        } else cost += c * p.portions;
      }
      const priceMinor = Math.round(Number(l.quantity) * Number(l.unitPriceMinor));
      return { description: l.description, quantity: Number(l.quantity), priceMinor, costMinor: Math.round(cost), complete };
    });
    const need = new Map<string, number>();
    for (const r of recipes) need.set(r.stockItemId, (need.get(r.stockItemId) ?? 0) + r.quantityMilli * (portions.get(r.productId) ?? 0));
    const onHand = new Map(levels.map((l) => [l.stockItemId, l.quantityMilli]));
    const ingredients = [...need.entries()]
      .map(([stockItemId, milli]) => {
        const item = itemMap.get(stockItemId);
        const neededMilli = Math.ceil(milli);
        const have = onHand.get(stockItemId) ?? 0;
        return { stockItemId, name: item?.name ?? stockItemId, unitCode: item?.unitCode ?? '', neededMilli, onHandMilli: have, shortMilli: Math.max(0, neededMilli - have), costMinor: item?.unitCostMinor == null ? null : Math.round((neededMilli * item.unitCostMinor) / 1000) };
      })
      .sort((a, b) => b.shortMilli - a.shortMilli || a.name.localeCompare(b.name));
    const costMinor = lines.reduce((s, l) => s + l.costMinor, 0);
    return {
      basis: 'ESTIMATE' as const,
      number: o.number,
      guests: o.guests,
      totalMinor: o.totalMinor,
      foodCostMinor: costMinor,
      marginMinor: o.totalMinor - costMinor,
      foodCostBp: o.totalMinor > 0 ? Math.round((costMinor * 10000) / o.totalMinor) : null,
      costPerGuestMinor: Math.round(costMinor / o.guests),
      lines,
      notCosted: [...new Set(notCosted)],
      ingredients,
    };
  }
}
