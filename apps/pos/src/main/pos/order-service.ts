import { calculateOrder, type CountryTaxPack, type OrderDiscount } from '@dineflow/tax-core';
import { Permission, type BranchMenu } from '@dineflow/shared-types';
import { audit, getMeta, setMeta, type PosDatabase } from '../db/database.js';
import { localDate, uuidv7 } from '../ids.js';
import type { PinAuth } from './pin-auth.js';
import type {
  AddLineInput,
  Approval,
  NewOrderInput,
  OrderDiscountInput,
  OrderSummary,
  PosOrder,
  PosOrderLine,
  PosOrderStatus,
} from '../../shared/orders.js';

/** Thrown for anything the cashier must fix; the message is shown on screen. */
export class OrderError extends Error {
  constructor(
    message: string,
    readonly needsApproval = false,
  ) {
    super(message);
  }
}

export interface OrderContext {
  terminalCode: string;
  timeZone: string;
  pack: CountryTaxPack;
  menu: BranchMenu;
  canSell: boolean;
  blocks: string[];
}

interface OrderRow {
  id: string;
  receipt_no: string;
  status: PosOrderStatus;
  channel: PosOrder['channel'];
  table_label: string | null;
  guests: number | null;
  customer_name: string | null;
  customer_phone: string | null;
  delivery_address: string | null;
  note: string | null;
  order_discount: string | null;
  net_minor: number;
  tax_minor: number;
  total_minor: number;
  discount_minor: number;
  tax_breakdown: string;
  pack_version: string;
  business_date: string;
  opened_by: string;
  opened_at: string;
  updated_at: string;
  version: number;
  void_reason: string | null;
}

interface LineRow {
  id: string;
  position: number;
  product_id: string;
  variant_id: string | null;
  name: string;
  variant_name: string | null;
  modifiers: string;
  quantity: number;
  unit_price_minor: number;
  price_mode: string;
  tax_category: string;
  unit_code: string;
  kitchen_station: string | null;
  note: string | null;
  line_discount_minor: number;
  tax_minor: number;
  total_minor: number;
  sent_at: string | null;
  voided_at: string | null;
  void_reason: string | null;
}

const MAX_QUANTITY = 999;
const text = (v: string | null | undefined, max: number, what: string) => {
  if (v === undefined || v === null) return null;
  const t = v.trim();
  if (t.length > max) throw new OrderError(`${what} is too long (max ${max})`);
  return t || null;
};

/**
 * Order taking on the till. Every change is one SQLite transaction that
 * saves the order, recalculates it with the shared tax engine, and adds an
 * outbox entry for the cloud. With synchronous=FULL a saved change survives a
 * crash or a power cut.
 */
export class OrderService {
  constructor(
    private readonly db: PosDatabase,
    private readonly auth: PinAuth,
    private readonly ctx: () => OrderContext,
    private readonly now: () => number = Date.now,
  ) {}

  // ---------- reading ----------

  get(orderId: string): PosOrder {
    const row = this.db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as OrderRow | undefined;
    if (!row) throw new OrderError('Order not found');
    const lines = this.db.prepare('SELECT * FROM order_lines WHERE order_id = ? ORDER BY position').all(orderId) as LineRow[];
    return toOrder(row, lines);
  }

  listOpen(): OrderSummary[] {
    const rows = this.db
      .prepare(
        `SELECT o.id, o.receipt_no, o.status, o.channel, o.table_label, o.customer_name, o.total_minor, o.opened_at,
                (SELECT count(*) FROM order_lines l WHERE l.order_id = o.id AND l.voided_at IS NULL) AS line_count
         FROM orders o WHERE o.status IN ('OPEN', 'SENT_TO_KITCHEN') ORDER BY o.opened_at`,
      )
      .all() as (Pick<OrderRow, 'id' | 'receipt_no' | 'status' | 'channel' | 'table_label' | 'customer_name' | 'total_minor' | 'opened_at'> & { line_count: number })[];
    return rows.map((r) => ({
      id: r.id,
      receiptNo: r.receipt_no,
      status: r.status,
      channel: r.channel,
      tableLabel: r.table_label,
      customerName: r.customer_name,
      totalMinor: r.total_minor,
      lineCount: r.line_count,
      openedAt: r.opened_at,
    }));
  }

  // ---------- changes ----------

  create(input: NewOrderInput): PosOrder {
    const staff = this.requireStaff(Permission.ORDER_TAKE);
    const ctx = this.sellable();
    const details = this.details(input);
    const at = new Date(this.now());
    const id = uuidv7(at.getTime());
    return this.write(id, 'order.created', () => {
      const seq = Number(getMeta(this.db, 'receipt_seq') ?? '0') + 1;
      setMeta(this.db, 'receipt_seq', String(seq));
      const receiptNo = `${ctx.terminalCode}-${String(seq).padStart(6, '0')}`;
      this.db
        .prepare(
          `INSERT INTO orders (id, receipt_no, status, channel, table_label, guests, customer_name, customer_phone, delivery_address, note,
             order_discount, net_minor, tax_minor, total_minor, discount_minor, tax_breakdown, pack_version, business_date,
             opened_by, opened_at, updated_at, version)
           VALUES (?, ?, 'OPEN', ?, ?, ?, ?, ?, ?, ?, NULL, 0, 0, 0, 0, '[]', ?, ?, ?, ?, ?, 0)`,
        )
        .run(
          id, receiptNo, details.channel, details.tableLabel, details.guests, details.customerName, details.customerPhone,
          details.deliveryAddress, details.note, ctx.pack.version, localDate(at, ctx.timeZone), staff, at.toISOString(), at.toISOString(),
        );
    });
  }

  updateDetails(orderId: string, input: NewOrderInput): PosOrder {
    this.requireStaff(Permission.ORDER_TAKE);
    this.sellable();
    const order = this.editable(orderId);
    const d = this.details(input);
    return this.write(order.id, 'order.updated', () => {
      this.db
        .prepare(
          `UPDATE orders SET channel = ?, table_label = ?, guests = ?, customer_name = ?, customer_phone = ?, delivery_address = ?, note = ? WHERE id = ?`,
        )
        .run(d.channel, d.tableLabel, d.guests, d.customerName, d.customerPhone, d.deliveryAddress, d.note, order.id);
    });
  }

  addLine(orderId: string, input: AddLineInput): PosOrder {
    this.requireStaff(Permission.ORDER_TAKE);
    const ctx = this.sellable();
    const order = this.editable(orderId);
    const product = ctx.menu.products.find((p) => p.id === input.productId);
    if (!product) throw new OrderError('This item is not on the menu any more');
    if (!Number.isInteger(input.quantity) || input.quantity < 1 || input.quantity > MAX_QUANTITY) {
      throw new OrderError(`Quantity must be 1 to ${MAX_QUANTITY}`);
    }
    let unitPrice = product.priceMinor;
    let variantName: string | null = null;
    if (product.variants.length > 0) {
      const variant = product.variants.find((v) => v.id === input.variantId);
      if (!variant) throw new OrderError(`Choose a size for ${product.name}`);
      unitPrice = variant.priceMinor;
      variantName = variant.name;
    } else if (input.variantId) {
      throw new OrderError(`${product.name} has no sizes`);
    }
    const chosen = input.modifierIds ?? [];
    if (new Set(chosen).size !== chosen.length) throw new OrderError('The same extra was chosen twice');
    const modifiers: { id: string; name: string; priceMinor: number }[] = [];
    for (const groupId of product.modifierGroupIds) {
      const group = ctx.menu.modifierGroups.find((g) => g.id === groupId);
      if (!group) continue;
      const picked = group.modifiers.filter((m) => chosen.includes(m.id));
      if (picked.length < group.minSelect || picked.length > group.maxSelect) {
        throw new OrderError(`${group.name}: choose ${group.minSelect === group.maxSelect ? group.minSelect : `${group.minSelect} to ${group.maxSelect}`}`);
      }
      modifiers.push(...picked);
    }
    if (modifiers.length !== chosen.length) throw new OrderError('An extra does not belong to this item');
    unitPrice += modifiers.reduce((s, m) => s + m.priceMinor, 0);
    const note = text(input.note, 200, 'Note');

    return this.write(order.id, 'order.line_added', () => {
      const position = (this.db.prepare('SELECT coalesce(max(position), 0) + 1 AS p FROM order_lines WHERE order_id = ?').get(order.id) as { p: number }).p;
      this.db
        .prepare(
          `INSERT INTO order_lines (id, order_id, position, product_id, variant_id, name, variant_name, modifiers, quantity,
             unit_price_minor, price_mode, tax_category, unit_code, kitchen_station, note)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          uuidv7(this.now()), order.id, position, product.id, input.variantId ?? null, product.name, variantName,
          JSON.stringify(modifiers), input.quantity, unitPrice, product.priceMode, product.taxCategory, product.unitCode,
          product.kitchenStation, note,
        );
    });
  }

  /** Changes quantity or note of a line not yet sent to the kitchen. */
  updateLine(orderId: string, lineId: string, changes: { quantity?: number; note?: string | null }): PosOrder {
    this.requireStaff(Permission.ORDER_TAKE);
    this.sellable();
    const order = this.editable(orderId);
    const line = this.line(order, lineId);
    if (line.sentAt) throw new OrderError('This item was already sent to the kitchen. Void it and add it again.');
    if (changes.quantity !== undefined && (!Number.isInteger(changes.quantity) || changes.quantity < 1 || changes.quantity > MAX_QUANTITY)) {
      throw new OrderError(`Quantity must be 1 to ${MAX_QUANTITY}`);
    }
    const note = changes.note === undefined ? line.note : text(changes.note, 200, 'Note');
    return this.write(order.id, 'order.line_changed', () => {
      this.db.prepare('UPDATE order_lines SET quantity = ?, note = ? WHERE id = ?').run(changes.quantity ?? line.quantity, note, line.id);
    });
  }

  /**
   * Voids a line. Before it is sent to the kitchen this needs
   * order.void_before_send; after, order.void_after_send. Without the
   * permission, someone who has it approves with their PIN.
   */
  async voidLine(orderId: string, lineId: string, reason: string, approval?: Approval): Promise<PosOrder> {
    const staff = this.requireStaff();
    this.sellable();
    const order = this.editable(orderId);
    const line = this.line(order, lineId);
    if (line.voidedAt) throw new OrderError('Already voided');
    const why = text(reason, 200, 'Reason');
    if (!why) throw new OrderError('Give a reason for the void');
    const permission = line.sentAt ? Permission.ORDER_VOID_AFTER_SEND : Permission.ORDER_VOID_BEFORE_SEND;
    const by = await this.authorise(permission, approval, staff);
    return this.write(order.id, 'order.line_voided', () => {
      this.db
        .prepare('UPDATE order_lines SET voided_at = ?, voided_by = ?, void_reason = ? WHERE id = ?')
        .run(new Date(this.now()).toISOString(), by, why, line.id);
      audit(this.db, 'order.line_voided', staff, { orderId, lineId, approvedBy: by, reason: why });
    });
  }

  /** Line discount as an amount; checked against the role's maximum percent. */
  async setLineDiscount(orderId: string, lineId: string, amountMinor: number, approval?: Approval): Promise<PosOrder> {
    const staff = this.requireStaff();
    this.sellable();
    const order = this.editable(orderId);
    const line = this.line(order, lineId);
    const gross = line.quantity * line.unitPriceMinor;
    if (!Number.isSafeInteger(amountMinor) || amountMinor < 0 || amountMinor > gross) throw new OrderError('Discount must be between 0 and the line amount');
    const by = await this.authoriseDiscount(gross === 0 ? 0 : (amountMinor * 10_000) / gross, approval, staff);
    return this.write(order.id, 'order.discounted', () => {
      this.db.prepare('UPDATE order_lines SET line_discount_minor = ? WHERE id = ?').run(amountMinor, line.id);
      if (amountMinor > 0) audit(this.db, 'order.line_discount', staff, { orderId, lineId, amountMinor, approvedBy: by });
    });
  }

  async setOrderDiscount(orderId: string, discount: OrderDiscountInput, approval?: Approval): Promise<PosOrder> {
    const staff = this.requireStaff();
    this.sellable();
    const order = this.editable(orderId);
    const base = order.lines.filter((l) => !l.voidedAt).reduce((s, l) => s + l.quantity * l.unitPriceMinor - l.lineDiscountMinor, 0);
    let basisPoints = 0;
    if (discount?.type === 'PERCENT') {
      if (!Number.isInteger(discount.basisPoints) || discount.basisPoints < 0 || discount.basisPoints > 10_000) throw new OrderError('Discount must be 0% to 100%');
      basisPoints = discount.basisPoints;
    } else if (discount?.type === 'AMOUNT') {
      if (!Number.isSafeInteger(discount.amountMinor) || discount.amountMinor < 0 || discount.amountMinor > base) {
        throw new OrderError('Discount must be between 0 and the order amount');
      }
      basisPoints = base === 0 ? 0 : (discount.amountMinor * 10_000) / base;
    }
    const by = await this.authoriseDiscount(basisPoints, approval, staff);
    return this.write(order.id, 'order.discounted', () => {
      this.db.prepare('UPDATE orders SET order_discount = ? WHERE id = ?').run(discount ? JSON.stringify(discount) : null, order.id);
      if (discount) audit(this.db, 'order.discount', staff, { orderId, discount, approvedBy: by });
    });
  }

  /** Marks every line not yet sent as sent. Printing the kitchen ticket comes in Stage 9. */
  sendToKitchen(orderId: string): PosOrder {
    this.requireStaff(Permission.ORDER_TAKE);
    this.sellable();
    const order = this.editable(orderId);
    const unsent = order.lines.filter((l) => !l.sentAt && !l.voidedAt);
    if (unsent.length === 0) throw new OrderError('Nothing new to send');
    return this.write(order.id, 'order.sent_to_kitchen', () => {
      const at = new Date(this.now()).toISOString();
      this.db.prepare('UPDATE order_lines SET sent_at = ? WHERE order_id = ? AND sent_at IS NULL AND voided_at IS NULL').run(at, order.id);
      this.db.prepare(`UPDATE orders SET status = 'SENT_TO_KITCHEN' WHERE id = ?`).run(order.id);
    });
  }

  async voidOrder(orderId: string, reason: string, approval?: Approval): Promise<PosOrder> {
    const staff = this.requireStaff();
    const order = this.editable(orderId);
    const why = text(reason, 200, 'Reason');
    if (!why) throw new OrderError('Give a reason for the void');
    const anySent = order.lines.some((l) => l.sentAt && !l.voidedAt);
    const by = await this.authorise(anySent ? Permission.ORDER_VOID_AFTER_SEND : Permission.ORDER_VOID_BEFORE_SEND, approval, staff);
    return this.write(order.id, 'order.voided', () => {
      this.db.prepare(`UPDATE orders SET status = 'VOIDED', voided_by = ?, void_reason = ? WHERE id = ?`).run(by, why, order.id);
      audit(this.db, 'order.voided', staff, { orderId, approvedBy: by, reason: why });
    });
  }

  // ---------- helpers ----------

  private requireStaff(permission?: string): string {
    const session = this.auth.current();
    if (!session) throw new OrderError('Sign in first');
    if (permission && !session.permissions.includes(permission)) throw new OrderError('You do not have permission to do this');
    return session.staffId;
  }

  private sellable(): OrderContext {
    const ctx = this.ctx();
    if (!ctx.canSell) throw new OrderError(`Selling is paused (${ctx.blocks.join(', ')})`);
    return ctx;
  }

  private editable(orderId: string): PosOrder {
    const order = this.get(orderId);
    if (order.status === 'PAID' || order.status === 'VOIDED') throw new OrderError(`This order is ${order.status.toLowerCase()} and cannot be changed`);
    return order;
  }

  private line(order: PosOrder, lineId: string): PosOrderLine {
    const line = order.lines.find((l) => l.id === lineId);
    if (!line) throw new OrderError('Line not found');
    if (line.voidedAt) throw new OrderError('This item was voided');
    return line;
  }

  private details(input: NewOrderInput) {
    const channel = input.channel;
    if (!['DINE_IN', 'TAKEAWAY', 'DELIVERY'].includes(channel)) throw new OrderError('Choose dine-in, takeaway or delivery');
    const d = {
      channel,
      tableLabel: text(input.tableLabel, 20, 'Table'),
      guests: input.guests ?? null,
      customerName: text(input.customerName, 100, 'Customer name'),
      customerPhone: text(input.customerPhone, 30, 'Phone'),
      deliveryAddress: text(input.deliveryAddress, 300, 'Address'),
      note: text(input.note, 300, 'Note'),
    };
    if (d.guests !== null && (!Number.isInteger(d.guests) || d.guests < 1 || d.guests > 500)) throw new OrderError('Guests must be 1 to 500');
    if (channel === 'DINE_IN' && !d.tableLabel) throw new OrderError('Choose a table for dine-in');
    if (channel === 'DELIVERY' && (!d.customerPhone || !d.deliveryAddress)) throw new OrderError('Delivery needs a phone number and an address');
    return d;
  }

  /** Who authorised the action: the signed-in person if allowed, else the approver. */
  private async authorise(permission: string, approval: Approval | undefined, staff: string): Promise<string> {
    if (this.auth.can(permission)) return staff;
    if (!approval) throw new OrderError('A manager must approve this', true);
    const result = await this.auth.verifyApprover(approval.staffId, approval.pin, (s) => s.permissions.includes(permission));
    if (!result.ok) throw new OrderError(result.message, true);
    return approval.staffId;
  }

  private async authoriseDiscount(basisPoints: number, approval: Approval | undefined, staff: string): Promise<string> {
    const session = this.auth.current()!;
    const allowed = (s: { permissions: string[]; maxDiscountPercent: number }) =>
      s.permissions.includes(Permission.DISCOUNT_APPLY) && basisPoints <= s.maxDiscountPercent * 100;
    if (basisPoints === 0 || allowed(session)) return staff;
    if (!approval) throw new OrderError(`Discounts above ${session.maxDiscountPercent}% need a manager`, true);
    const result = await this.auth.verifyApprover(approval.staffId, approval.pin, allowed);
    if (!result.ok) throw new OrderError(result.message, true);
    return approval.staffId;
  }

  /** Runs a change, recalculates the order, bumps its version and queues it for the cloud, all in one transaction. */
  private write(orderId: string, eventType: string, change: () => void): PosOrder {
    const ctx = this.ctx();
    this.db.transaction(() => {
      change();
      this.recalculate(orderId, ctx.pack);
      const order = this.get(orderId);
      const at = new Date(this.now()).toISOString();
      this.db.prepare('UPDATE orders SET version = version + 1, updated_at = ? WHERE id = ?').run(at, orderId);
      const saved = { ...order, version: order.version + 1, updatedAt: at };
      this.db
        .prepare('INSERT INTO outbox (idempotency_key, type, aggregate_id, payload, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(uuidv7(this.now()), eventType, orderId, JSON.stringify(saved), at);
    })();
    return this.get(orderId);
  }

  private recalculate(orderId: string, pack: CountryTaxPack): void {
    const order = this.get(orderId);
    const live = order.lines.filter((l) => !l.voidedAt);
    const result = calculateOrder(pack, {
      date: order.businessDate,
      orderDiscount: order.orderDiscount as OrderDiscount,
      lines: live.map((l) => ({
        id: l.id,
        quantity: l.quantity,
        unitPriceMinor: l.unitPriceMinor,
        priceMode: l.priceMode as 'INCLUSIVE' | 'EXCLUSIVE',
        taxCategory: l.taxCategory as 'STANDARD',
        lineDiscountMinor: l.lineDiscountMinor,
      })),
    });
    const setLine = this.db.prepare('UPDATE order_lines SET tax_minor = ?, total_minor = ? WHERE id = ?');
    for (const l of result.lines) setLine.run(l.taxMinor, l.totalMinor, l.id);
    this.db.prepare(`UPDATE order_lines SET tax_minor = 0, total_minor = 0 WHERE order_id = ? AND voided_at IS NOT NULL`).run(orderId);
    this.db
      .prepare('UPDATE orders SET net_minor = ?, tax_minor = ?, total_minor = ?, discount_minor = ?, tax_breakdown = ? WHERE id = ?')
      .run(result.netMinor, result.taxMinor, result.totalMinor, result.discountMinor, JSON.stringify(result.breakdown), orderId);
  }
}

function toOrder(r: OrderRow, lines: LineRow[]): PosOrder {
  return {
    id: r.id,
    receiptNo: r.receipt_no,
    status: r.status,
    channel: r.channel,
    tableLabel: r.table_label,
    guests: r.guests,
    customerName: r.customer_name,
    customerPhone: r.customer_phone,
    deliveryAddress: r.delivery_address,
    note: r.note,
    orderDiscount: r.order_discount ? JSON.parse(r.order_discount) : null,
    netMinor: r.net_minor,
    taxMinor: r.tax_minor,
    totalMinor: r.total_minor,
    discountMinor: r.discount_minor,
    taxBreakdown: JSON.parse(r.tax_breakdown),
    packVersion: r.pack_version,
    businessDate: r.business_date,
    openedBy: r.opened_by,
    openedAt: r.opened_at,
    updatedAt: r.updated_at,
    version: r.version,
    voidReason: r.void_reason,
    lines: lines.map((l) => ({
      id: l.id,
      position: l.position,
      productId: l.product_id,
      variantId: l.variant_id,
      name: l.name,
      variantName: l.variant_name,
      modifiers: JSON.parse(l.modifiers),
      quantity: l.quantity,
      unitPriceMinor: l.unit_price_minor,
      priceMode: l.price_mode,
      taxCategory: l.tax_category,
      unitCode: l.unit_code,
      kitchenStation: l.kitchen_station,
      note: l.note,
      lineDiscountMinor: l.line_discount_minor,
      taxMinor: l.tax_minor,
      totalMinor: l.total_minor,
      sentAt: l.sent_at,
      voidedAt: l.voided_at,
      voidReason: l.void_reason,
    })),
  };
}
