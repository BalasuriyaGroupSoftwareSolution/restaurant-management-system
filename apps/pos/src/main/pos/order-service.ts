import { calculateOrder, type CountryTaxPack, type OrderInput } from '@dineflow/tax-core';
import { evaluatePromotions, localMoment, promotionLinesOf, rewardPriceKey, type PromotionResult, type PromotionReward, type PromotionTarget, type PromotionUsage } from '@dineflow/promotion-core';
import type { PromotionSnapshot } from './promotion-cache.js';
import { DEFAULT_KITCHEN_STATION, JOINED_REASON, Permission, orderTaxInput, serviceChargeRate, type BranchMenu, type KitchenTicket, type KitchenTicketStatus } from '@dineflow/shared-types';
import { audit, getMeta, setMeta, type PosDatabase } from '../db/database.js';
import { localDate, uuidv7 } from '../ids.js';
import type { PinAuth } from './pin-auth.js';
import type { CardProvider, CardResult } from './card-provider.js';
import type { KitchenTicketView } from '../../shared/kitchen.js';
import type {
  AddLineInput,
  Approval,
  InvoiceRequest,
  InvoiceRequestInput,
  NewOrderInput,
  OrderDiscountInput,
  OrderSummary,
  OrderPromotions,
  OrderLoyaltyRedemption,
  LoyaltyStatus,
  MoveItem,
  RewardOption,
  PayInput,
  PosOrder,
  PosPayment,
  PosOrderLine,
  PosOrderStatus,
  VoucherTaken,
} from '../../shared/orders.js';
import type { OrderServiceCharge, OrderVoucherUse, ServiceChargeSettings } from '@dineflow/shared-types';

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
  /** The open till shift; payments need one (Stage 8). */
  shiftId: string | null;
  online: boolean;
  currencyCode: string;
  cards: CardProvider;
  /** This till's branch, for branch-only promotions. */
  branchId: string;
  /** Approved promotions the till may apply (Stage 7). */
  promotions: PromotionSnapshot;
  /** The branch's service charge; null = none. */
  serviceCharge: ServiceChargeSettings | null;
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
  customer_id: string | null;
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
  paid_at: string | null;
  invoice_request: string | null;
  shift_id: string | null;
  promotions: string | null;
  coupon_codes: string;
  excluded_promotions: string;
  loyalty: string | null;
  vouchers?: string;
  service_charge: string | null;
}



interface TicketRow {
  id: string;
  order_id: string;
  station: string;
  number: number;
  kind: 'NEW' | 'CANCEL';
  status: KitchenTicketStatus;
  line_ids: string;
  created_at: string;
  started_at: string | null;
  ready_at: string | null;
  done_at: string | null;
  print_count: number;
}

interface PaymentRow {
  id: string;
  method: PosPayment['method'];
  status: PosPayment['status'];
  amount_minor: number;
  tendered_minor: number | null;
  change_minor: number;
  reference: string | null;
  card_last4: string | null;
  taken_by: string;
  taken_at: string;
  shift_id: string;
  refund_of: string | null;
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
  reward_of: string | null;
  promo_discount_minor: number;
}

const MAX_QUANTITY = 999;
const FREE_ITEM_FIXED = 'This item is free from a promotion. To take it off, remove the promotion from the order.';
const COUPON = /^[A-Z0-9-]{3,32}$/;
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
    const payments = this.db.prepare('SELECT * FROM payments WHERE order_id = ? ORDER BY taken_at, rowid').all(orderId) as PaymentRow[];
    const tickets = this.db.prepare('SELECT * FROM kitchen_tickets WHERE order_id = ? ORDER BY created_at, rowid').all(orderId) as TicketRow[];
    return toOrder(row, lines, payments, tickets);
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
          `INSERT INTO orders (id, receipt_no, status, channel, table_label, guests, customer_name, customer_phone, customer_id, delivery_address, note,
             order_discount, net_minor, tax_minor, total_minor, discount_minor, tax_breakdown, pack_version, business_date,
             opened_by, opened_at, updated_at, version, service_charge)
           VALUES (?, ?, 'OPEN', ?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, 0, 0, 0, '[]', ?, ?, ?, ?, ?, 0, ?)`,
        )
        .run(
          id, receiptNo, details.channel, details.tableLabel, details.guests, details.customerName, details.customerPhone, details.customerId,
          details.deliveryAddress, details.note, ctx.pack.version, localDate(at, ctx.timeZone), staff, at.toISOString(), at.toISOString(), this.newServiceCharge(details.channel),
        );
    });
  }

  updateDetails(orderId: string, input: NewOrderInput): PosOrder {
    this.requireStaff(Permission.ORDER_TAKE);
    this.sellable();
    const order = this.editable(orderId);
    const d = this.details(input);
    return this.write(order.id, 'order.updated', () => {
      // Dine-in changed to takeaway (or back) can start or end the service charge.
      if (d.channel !== order.channel) this.db.prepare('UPDATE orders SET service_charge = ? WHERE id = ?').run(this.newServiceCharge(d.channel), order.id);
      this.db
        .prepare(
          `UPDATE orders SET channel = ?, table_label = ?, guests = ?, customer_name = ?, customer_phone = ?, customer_id = ?, delivery_address = ?, note = ? WHERE id = ?`,
        )
        .run(d.channel, d.tableLabel, d.guests, d.customerName, d.customerPhone, d.customerId, d.deliveryAddress, d.note, order.id);
      if (d.customerId !== order.customerId) audit(this.db, d.customerId ? 'order.customer_set' : 'order.customer_removed', this.requireStaff(), { orderId, customerId: d.customerId ?? order.customerId });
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
    if (line.rewardOf) throw new OrderError(FREE_ITEM_FIXED);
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
    if (line.rewardOf) throw new OrderError(FREE_ITEM_FIXED);
    const why = text(reason, 200, 'Reason');
    if (!why) throw new OrderError('Give a reason for the void');
    const permission = line.sentAt ? Permission.ORDER_VOID_AFTER_SEND : Permission.ORDER_VOID_BEFORE_SEND;
    const by = await this.authorise(permission, approval, staff);
    return this.write(order.id, 'order.line_voided', () => {
      this.db
        .prepare('UPDATE order_lines SET voided_at = ?, voided_by = ?, void_reason = ? WHERE id = ?')
        .run(new Date(this.now()).toISOString(), by, why, line.id);
      if (line.sentAt) this.addTickets(order.id, 'CANCEL', [line]);
      audit(this.db, 'order.line_voided', staff, { orderId, lineId, approvedBy: by, reason: why });
    });
  }

  /** Line discount as an amount; checked against the role's maximum percent. */
  async setLineDiscount(orderId: string, lineId: string, amountMinor: number, approval?: Approval): Promise<PosOrder> {
    const staff = this.requireStaff();
    this.sellable();
    const order = this.editable(orderId);
    const line = this.line(order, lineId);
    if (line.rewardOf) throw new OrderError(FREE_ITEM_FIXED);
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
      this.addTickets(order.id, 'NEW', unsent);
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
      const sent = order.lines.filter((l) => l.sentAt && !l.voidedAt);
      if (sent.length) this.addTickets(order.id, 'CANCEL', sent);
      this.db.prepare('DELETE FROM voucher_local_use WHERE order_id = ?').run(order.id);
      audit(this.db, 'order.voided', staff, { orderId, approvedBy: by, reason: why });
    });
  }

  // ---------- splitting and joining bills ----------

  /**
   * Moves items to a new bill for the same table, so guests can pay for what
   * they had. Items already in the kitchen keep their ticket, so nothing is
   * cooked or printed twice. Returns the bill the items came from.
   */
  splitBill(orderId: string, items: MoveItem[]): { order: PosOrder; created: PosOrder } {
    const staff = this.requireStaff(Permission.ORDER_TAKE);
    this.sellable();
    const from = this.movable(orderId);
    if (items.length === 0) throw new OrderError('Choose the items for the new bill');
    if (new Set(items.map((i) => i.lineId)).size !== items.length) throw new OrderError('The same item was chosen twice');
    for (const item of items) {
      const line = this.line(from, item.lineId);
      if (line.rewardOf) throw new OrderError(FREE_ITEM_FIXED);
      if (!Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > line.quantity) throw new OrderError(`Choose 1 to ${line.quantity} of ${line.name}`);
    }
    const chosen = new Map(items.map((i) => [i.lineId, i.quantity]));
    if (from.lines.every((l) => l.voidedAt || l.rewardOf || chosen.get(l.id) === l.quantity)) throw new OrderError('Leave at least one item on this bill');
    let createdId = '';
    this.db.transaction(() => {
      createdId = this.create({ channel: from.channel, tableLabel: from.tableLabel, customerPhone: from.customerPhone, deliveryAddress: from.deliveryAddress, note: `Split from ${from.receiptNo}` }).id;
      // The same guests: a percent discount, removed promotions and the service charge rate stay what they were.
      this.db.prepare('UPDATE orders SET order_discount = ?, excluded_promotions = ?, service_charge = ? WHERE id = ?').run(from.orderDiscount ? JSON.stringify(from.orderDiscount) : null, JSON.stringify(from.promotions?.excluded ?? []), from.serviceCharge ? JSON.stringify({ ...from.serviceCharge, netMinor: 0, taxMinor: 0, totalMinor: 0 }) : null, createdId);
      this.write(createdId, 'order.items_moved', () => this.moveItems(from, createdId, items));
      this.write(from.id, 'order.items_moved', () => audit(this.db, 'order.split', staff, { orderId: from.id, newOrderId: createdId, items }));
    })();
    return { order: this.get(from.id), created: this.get(createdId) };
  }

  /** Puts everything on another open bill onto this one (tables that pay together). The other bill is closed with nothing on it. */
  joinBill(orderId: string, otherOrderId: string): PosOrder {
    const staff = this.requireStaff(Permission.ORDER_TAKE);
    this.sellable();
    if (orderId === otherOrderId) throw new OrderError('Choose another bill');
    const into = this.movable(orderId);
    const other = this.movable(otherOrderId);
    if (other.channel !== into.channel) throw new OrderError('Only bills of the same kind can be joined (dine-in, takeaway or delivery)');
    if (other.orderDiscount || other.loyalty || other.promotions?.couponCodes.length) throw new OrderError(`Take the discount, points and coupons off ${other.receiptNo} first`);
    const items = other.lines.filter((l) => !l.voidedAt && !l.rewardOf).map((l) => ({ lineId: l.id, quantity: l.quantity }));
    if (items.length === 0) throw new OrderError(`${other.receiptNo} has no items`);
    const note = [into.note, other.note].filter(Boolean).join('. ').slice(0, 300) || null;
    this.db.transaction(() => {
      this.write(into.id, 'order.items_moved', () => {
        this.moveItems(other, into.id, items);
        this.db.prepare('UPDATE orders SET note = ?, guests = ? WHERE id = ?').run(note, into.guests || other.guests ? Math.min(500, (into.guests ?? 0) + (other.guests ?? 0)) : null, into.id);
      });
      this.write(other.id, 'order.voided', () => {
        this.db.prepare(`UPDATE orders SET status = 'VOIDED', voided_by = ?, void_reason = ? WHERE id = ?`).run(staff, `${JOINED_REASON} ${into.receiptNo}`, other.id);
        audit(this.db, 'order.joined', staff, { orderId: into.id, fromOrderId: other.id });
      });
    })();
    return this.get(into.id);
  }

  /** A bill whose items may move: open, nothing paid, and no free item already being cooked. */
  private movable(orderId: string): PosOrder {
    const order = this.editable(orderId);
    if (order.payments.some((p) => p.status === 'APPROVED' || p.status === 'PENDING')) throw new OrderError(`${order.receiptNo} is already partly paid. Take the rest of the money on it as it is.`);
    if (order.orderDiscount?.type === 'AMOUNT') throw new OrderError(`Take the discount off ${order.receiptNo} first`);
    if (order.lines.some((l) => l.rewardOf && l.sentAt && !l.voidedAt)) throw new OrderError(`${order.receiptNo} has a free item from a promotion in the kitchen, so its items cannot be moved. Several people can still pay part of this bill each.`);
    return order;
  }

  /** Moves (part of) lines with their share of the line discount, and their kitchen tickets with the state they are in. */
  private moveItems(from: PosOrder, toOrderId: string, items: MoveItem[]): void {
    const newId = new Map<string, string>();
    let position = (this.db.prepare('SELECT coalesce(max(position), 0) AS p FROM order_lines WHERE order_id = ?').get(toOrderId) as { p: number }).p;
    for (const { lineId, quantity } of items) {
      const line = from.lines.find((l) => l.id === lineId)!;
      const id = uuidv7(this.now());
      newId.set(lineId, id);
      const discount = quantity === line.quantity ? line.lineDiscountMinor : Math.floor((line.lineDiscountMinor * quantity) / line.quantity);
      this.db
        .prepare(
          `INSERT INTO order_lines (id, order_id, position, product_id, variant_id, name, variant_name, modifiers, quantity,
             unit_price_minor, price_mode, tax_category, unit_code, kitchen_station, note, line_discount_minor, sent_at)
           SELECT ?, ?, ?, product_id, variant_id, name, variant_name, modifiers, ?,
             unit_price_minor, price_mode, tax_category, unit_code, kitchen_station, note, ?, sent_at FROM order_lines WHERE id = ?`,
        )
        .run(id, toOrderId, ++position, quantity, discount, lineId);
      if (quantity === line.quantity) this.db.prepare('DELETE FROM order_lines WHERE id = ?').run(lineId);
      else this.db.prepare('UPDATE order_lines SET quantity = quantity - ?, line_discount_minor = line_discount_minor - ? WHERE id = ?').run(quantity, discount, lineId);
      if (line.sentAt) this.db.prepare(`UPDATE orders SET status = 'SENT_TO_KITCHEN' WHERE id = ?`).run(toOrderId);
    }
    const gone = new Set(items.filter((i) => from.lines.find((l) => l.id === i.lineId)!.quantity === i.quantity).map((i) => i.lineId));
    const tickets = this.db.prepare('SELECT * FROM kitchen_tickets WHERE order_id = ? ORDER BY created_at, rowid').all(from.id) as TicketRow[];
    for (const t of tickets) {
      const ids = JSON.parse(t.line_ids) as string[];
      const moved = ids.filter((x) => newId.has(x)).map((x) => newId.get(x)!);
      if (moved.length === 0) continue;
      const left = ids.filter((x) => !gone.has(x));
      if (left.length === 0) {
        this.db.prepare('UPDATE kitchen_tickets SET order_id = ?, line_ids = ? WHERE id = ?').run(toOrderId, JSON.stringify(moved), t.id);
        continue;
      }
      this.db.prepare('UPDATE kitchen_tickets SET line_ids = ? WHERE id = ?').run(JSON.stringify(left), t.id);
      this.db
        .prepare(`INSERT INTO kitchen_tickets (id, order_id, station, number, kind, status, line_ids, created_at, started_at, ready_at, done_at, print_count) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(uuidv7(this.now()), toOrderId, t.station, t.number, t.kind, t.status, JSON.stringify(moved), t.created_at, t.started_at, t.ready_at, t.done_at, t.print_count);
    }
  }

  // ---------- promotions (customer intelligence, Stage 7) ----------

  /**
   * Takes an automatic promotion off this order. A cashier needs
   * discount.apply, or a manager approves with their PIN. Recorded in the audit
   * log and sent to the cloud with the order.
   */
  async removePromotion(orderId: string, promotionId: string, approval?: Approval): Promise<PosOrder> {
    const staff = this.requireStaff();
    this.sellable();
    const order = this.editable(orderId);
    if (!order.promotions?.applied.some((a) => a.promotionId === promotionId)) throw new OrderError('This promotion is not on the order');
    const by = await this.authorise(Permission.DISCOUNT_APPLY, approval, staff);
    const excluded = [...(order.promotions?.excluded ?? []), { promotionId, by, at: new Date(this.now()).toISOString() }];
    return this.write(order.id, 'order.promotion_removed', () => {
      this.db.prepare('UPDATE orders SET excluded_promotions = ? WHERE id = ?').run(JSON.stringify(excluded), order.id);
      audit(this.db, 'order.promotion_removed', staff, { orderId, promotionId, approvedBy: by });
    });
  }

  /** Puts a removed promotion back (it applies again if the order still qualifies). */
  restorePromotion(orderId: string, promotionId: string): PosOrder {
    const staff = this.requireStaff(Permission.ORDER_TAKE);
    this.sellable();
    const order = this.editable(orderId);
    const excluded = (order.promotions?.excluded ?? []).filter((e) => e.promotionId !== promotionId);
    return this.write(order.id, 'order.promotion_restored', () => {
      this.db.prepare('UPDATE orders SET excluded_promotions = ? WHERE id = ?').run(JSON.stringify(excluded), order.id);
      audit(this.db, 'order.promotion_restored', staff, { orderId, promotionId });
    });
  }

  /** Coupon codes the customer gave. A promotion that needs a code applies only when it is here. */
  setCouponCodes(orderId: string, codes: string[]): PosOrder {
    const staff = this.requireStaff(Permission.ORDER_TAKE);
    this.sellable();
    const order = this.editable(orderId);
    const clean = [...new Set(codes.map((c) => c.trim().toUpperCase()).filter(Boolean))];
    if (clean.length > 5) throw new OrderError('At most 5 coupons on one order');
    const bad = clean.find((c) => !COUPON.test(c));
    if (bad) throw new OrderError(`"${bad}" is not a coupon code (letters, digits and -)`);
    return this.write(order.id, 'order.coupons_changed', () => {
      this.db.prepare('UPDATE orders SET coupon_codes = ? WHERE id = ?').run(JSON.stringify(clean), order.id);
      audit(this.db, 'order.coupons_changed', staff, { orderId, codes: clean });
    });
  }

  // ---------- loyalty points (customer intelligence, Stage 10) ----------

  /** The order customer's points: what they have and how many this order can take. */
  loyaltyStatus(orderId: string): LoyaltyStatus {
    const order = this.get(orderId);
    const rules = this.ctx().promotions?.loyalty ?? null;
    const none = (reason: string): LoyaltyStatus => ({ canUse: false, reason, points: 0, tier: null, pointValueMinor: rules?.pointValueMinor ?? 0, minRedeemPoints: rules?.minRedeemPoints ?? 0, maxPoints: 0 });
    if (!rules) return none('Loyalty points are not switched on');
    if (!order.customerId) return none('Add the customer first');
    const c = this.db.prepare('SELECT loyalty_points, loyalty_tier FROM customer_cache WHERE id = ?').get(order.customerId) as { loyalty_points: number | null; loyalty_tier: string | null } | undefined;
    if (c?.loyalty_points === null || c?.loyalty_points === undefined) return none('This customer has no points yet');
    const points = this.loyaltyAvailable(order.customerId, order.id);
    const used = order.loyalty?.points ?? 0;
    const maxPoints = Math.max(0, Math.min(points, Math.floor(this.loyaltyCapMinor(order) / rules.pointValueMinor)));
    const status = { points, tier: c.loyalty_tier, pointValueMinor: rules.pointValueMinor, minRedeemPoints: rules.minRedeemPoints, maxPoints };
    const rewards = this.rewardOptions(order, points, c.loyalty_tier);
    if (this.ctx().promotions.paused) return { ...status, rewards: rewards.map((r) => ({ ...r, usable: false, reason: 'Till out of touch with the cloud' })), canUse: false, reason: 'Points cannot be used: this till has not reached the cloud for a day' };
    if (maxPoints < rules.minRedeemPoints && used === 0) return { ...status, rewards, canUse: false, reason: `At least ${rules.minRedeemPoints} points are needed` };
    return { ...status, rewards, canUse: true, reason: null };
  }

  /**
   * Rewards from the catalogue for this customer and order (loyalty v2).
   * A free item must be on the order and takes off the price of one; an
   * amount off is capped at what is left to pay. Points already used on the
   * order are given back first, so they count towards the reward.
   */
  private rewardOptions(order: PosOrder, points: number, tier: string | null): RewardOption[] {
    const ctx = this.ctx();
    const rewards = ctx.promotions?.loyalty?.rewards ?? [];
    if (rewards.length === 0) return [];
    // Points and rewards pay for items, not for the service charge.
    const total = calculateOrder(ctx.pack, orderTaxInput({ ...order, loyalty: null, serviceCharge: null }) as OrderInput).totalMinor;
    return rewards
      .filter((r) => (r.branchIds.length === 0 || r.branchIds.includes(ctx.branchId)) && (r.tierKeys.length === 0 || (tier !== null && r.tierKeys.includes(tier.toUpperCase()))))
      .map((r) => {
        let value = 0;
        let reason: string | null = null;
        if (r.kind === 'FREE_ITEM') {
          const prices = order.lines.filter((l) => l.productId === r.productId && !l.voidedAt && l.quantity > 0).map((l) => l.unitPriceMinor);
          if (prices.length === 0) reason = 'Add the free item to the order first';
          else value = Math.min(...prices);
        } else value = r.amountMinor ?? 0;
        value = Math.max(0, Math.min(value, total));
        if (!reason && points < r.pointsCost) reason = `Needs ${r.pointsCost.toLocaleString()} points`;
        if (!reason && value === 0) reason = 'Nothing left to pay';
        return { id: r.id, name: r.name, pointsCost: r.pointsCost, valueMinor: value, usable: reason === null, reason };
      });
  }

  private customerTier(customerId: string): string | null {
    return (this.db.prepare('SELECT loyalty_tier FROM customer_cache WHERE id = ?').get(customerId) as { loyalty_tier: string | null } | undefined)?.loyalty_tier ?? null;
  }

  /** Uses the customer's points to buy a reward on this order (replaces any points already used). */
  useReward(orderId: string, rewardId: string): PosOrder {
    const staff = this.requireStaff(Permission.ORDER_TAKE);
    this.sellable();
    const order = this.editable(orderId);
    const status = this.loyaltyStatus(orderId);
    const reward = status.rewards?.find((r) => r.id === rewardId);
    if (!reward) throw new OrderError('This reward is not available here');
    if (!reward.usable) throw new OrderError(reward.reason ?? 'This reward cannot be used now');
    const loyalty = { customerId: order.customerId!, points: reward.pointsCost, pointValueMinor: status.pointValueMinor, amountMinor: reward.valueMinor, rewardId: reward.id, rewardName: reward.name };
    return this.write(order.id, 'order.points_changed', () => {
      this.db.prepare('UPDATE orders SET loyalty = ? WHERE id = ?').run(JSON.stringify(loyalty), order.id);
      audit(this.db, 'order.reward_used', staff, { orderId, customerId: order.customerId, rewardId, points: reward.pointsCost, amountMinor: reward.valueMinor });
    });
  }

  /** Uses the customer's points as a discount on this order (0 takes them off). */
  usePoints(orderId: string, points: number): PosOrder {
    const staff = this.requireStaff(Permission.ORDER_TAKE);
    this.sellable();
    const order = this.editable(orderId);
    if (!Number.isInteger(points) || points < 0) throw new OrderError('Enter a whole number of points');
    if (points === 0) {
      return this.write(order.id, 'order.points_changed', () => {
        this.db.prepare('UPDATE orders SET loyalty = NULL WHERE id = ?').run(order.id);
        audit(this.db, 'order.points_removed', staff, { orderId });
      });
    }
    const status = this.loyaltyStatus(orderId);
    if (!status.canUse && !order.loyalty) throw new OrderError(status.reason ?? 'Points cannot be used');
    if (points < status.minRedeemPoints) throw new OrderError(`At least ${status.minRedeemPoints} points at a time`);
    if (points > status.maxPoints) throw new OrderError(`At most ${status.maxPoints} points on this order`);
    const loyalty = { customerId: order.customerId!, points, pointValueMinor: status.pointValueMinor, amountMinor: points * status.pointValueMinor };
    return this.write(order.id, 'order.points_changed', () => {
      this.db.prepare('UPDATE orders SET loyalty = ? WHERE id = ?').run(JSON.stringify(loyalty), order.id);
      audit(this.db, 'order.points_used', staff, { orderId, customerId: order.customerId, points });
    });
  }

  /**
   * Points the customer can use on this till now: the cloud's balance, less
   * points used on this till's paid orders the cloud had not counted when it
   * sent that balance. Two tills offline could still both use the same points;
   * the cloud then shows the balance below zero for a manager to see.
   */
  private loyaltyAvailable(customerId: string, orderId: string): number {
    const c = this.db.prepare('SELECT loyalty_points, loyalty_pulled_at FROM customer_cache WHERE id = ?').get(customerId) as { loyalty_points: number | null; loyalty_pulled_at: string | null } | undefined;
    const rows = this.db
      .prepare(
        `SELECT o.loyalty FROM orders o
          WHERE o.customer_id = ? AND o.status = 'PAID' AND o.loyalty IS NOT NULL AND o.id <> ?
            AND NOT EXISTS (SELECT 1 FROM outbox x WHERE x.aggregate_id = o.id AND x.status = 'SYNCED' AND x.synced_at < ? AND json_extract(x.payload, '$.status') = 'PAID')`,
      )
      .all(customerId, orderId, c?.loyalty_pulled_at ?? '') as { loyalty: string }[];
    const pending = rows.reduce((s, r) => s + (JSON.parse(r.loyalty) as { points: number }).points, 0);
    return Math.max(0, (c?.loyalty_points ?? 0) - pending);
  }

  /** The most an order can take off with points: the programme's share of what is left to pay for the items (not the service charge). */
  private loyaltyCapMinor(order: PosOrder): number {
    const ctx = this.ctx();
    const rules = ctx.promotions?.loyalty;
    if (!rules) return 0;
    const before = calculateOrder(ctx.pack, orderTaxInput({ ...order, loyalty: null, serviceCharge: null }) as OrderInput).totalMinor;
    return Math.floor((before * rules.maxRedeemBp) / 10000);
  }

  // ---------- kitchen (Stage 9) ----------

  /** Tickets the kitchen has not finished, oldest first; one station, or all. */
  kitchenTickets(station?: string): KitchenTicketView[] {
    const rows = this.db
      .prepare(
        `SELECT * FROM kitchen_tickets WHERE status != 'DONE' ${station ? 'AND station = ?' : ''} ORDER BY created_at, rowid`,
      )
      .all(...(station ? [station] : [])) as TicketRow[];
    return rows.map((t) => this.ticketView(t));
  }

  /** Recently finished tickets, newest first, so a cook can bring one back. */
  doneTickets(limit = 10): KitchenTicketView[] {
    const rows = this.db.prepare(`SELECT * FROM kitchen_tickets WHERE status = 'DONE' ORDER BY done_at DESC LIMIT ?`).all(limit) as TicketRow[];
    return rows.map((t) => this.ticketView(t));
  }

  ticket(ticketId: string): KitchenTicketView {
    const row = this.db.prepare('SELECT * FROM kitchen_tickets WHERE id = ?').get(ticketId) as TicketRow | undefined;
    if (!row) throw new OrderError('Ticket not found');
    return this.ticketView(row);
  }

  kitchenStations(): string[] {
    return (this.db.prepare('SELECT DISTINCT station FROM kitchen_tickets ORDER BY station').all() as { station: string }[]).map((r) => r.station);
  }

  /**
   * Moves a ticket on: NEW -> PREPARING -> READY -> DONE, or back one step
   * (a mistaken tap). Done from the kitchen screen on this PC; recorded in the
   * order and sent to the cloud with it.
   */
  setTicketStatus(ticketId: string, status: KitchenTicketStatus): KitchenTicketView {
    const t = this.ticket(ticketId);
    const order = ['NEW', 'PREPARING', 'READY', 'DONE'];
    const from = order.indexOf(t.status);
    const to = order.indexOf(status);
    if (to < 0 || Math.abs(to - from) !== 1) throw new OrderError(`A ticket cannot go from ${t.status} to ${status}`);
    const at = new Date(this.now()).toISOString();
    const column = { NEW: null, PREPARING: 'started_at', READY: 'ready_at', DONE: 'done_at' }[status];
    this.write(t.orderId, 'order.kitchen_status', () => {
      this.db.prepare(`UPDATE kitchen_tickets SET status = ?${column ? `, ${column} = coalesce(${column}, ?)` : ''} WHERE id = ?`).run(...[status, ...(column ? [at] : []), ticketId]);
      // Going back clears the later time so the kitchen's timings stay honest.
      if (to < from) {
        const clear = order.slice(to + 1).map((s) => ({ PREPARING: 'started_at', READY: 'ready_at', DONE: 'done_at' })[s as 'PREPARING']).filter(Boolean);
        this.db.prepare(`UPDATE kitchen_tickets SET ${clear.map((c) => `${c} = NULL`).join(', ')} WHERE id = ?`).run(ticketId);
      }
    }, false);
    return this.ticket(ticketId);
  }

  countTicketPrint(ticketId: string): void {
    this.db.prepare('UPDATE kitchen_tickets SET print_count = print_count + 1 WHERE id = ?').run(ticketId);
  }

  private ticketView(t: TicketRow): KitchenTicketView {
    const order = this.get(t.order_id);
    const ids = JSON.parse(t.line_ids) as string[];
    return {
      ...toTicket(t),
      orderId: order.id,
      receiptNo: order.receiptNo,
      channel: order.channel,
      tableLabel: order.tableLabel,
      customerName: order.customerName,
      printed: t.print_count > 0,
      lines: order.lines
        .filter((l) => ids.includes(l.id))
        .map((l) => ({
          id: l.id,
          quantity: l.quantity,
          name: l.name,
          variantName: l.variantName,
          modifiers: l.modifiers.map((m) => m.name),
          note: l.note,
          voided: t.kind === 'NEW' && l.voidedAt !== null,
        })),
    };
  }

  /** One ticket per kitchen station for these lines. Ticket numbers restart each trading day. */
  private addTickets(orderId: string, kind: 'NEW' | 'CANCEL', lines: PosOrderLine[]): void {
    const at = new Date(this.now()).toISOString();
    const day = (this.db.prepare('SELECT business_date AS d FROM orders WHERE id = ?').get(orderId) as { d: string }).d;
    const byStation = new Map<string, string[]>();
    for (const l of lines) {
      const station = l.kitchenStation ?? DEFAULT_KITCHEN_STATION;
      byStation.set(station, [...(byStation.get(station) ?? []), l.id]);
    }
    for (const [station, ids] of byStation) {
      const key = `kitchen_seq_${day}`;
      const number = Number(getMeta(this.db, key) ?? '0') + 1;
      setMeta(this.db, key, String(number));
      this.db
        .prepare(`INSERT INTO kitchen_tickets (id, order_id, station, number, kind, status, line_ids, created_at) VALUES (?, ?, ?, ?, ?, 'NEW', ?, ?)`)
        .run(uuidv7(this.now()), orderId, station, number, kind, JSON.stringify(ids), at);
    }
  }

  // ---------- invoice requests (Stage 10) ----------

  /**
   * The customer wants a VAT tax invoice (or an invoice with their name). The
   * till only records the request with the order; the cloud issues the
   * invoice when the paid order reaches it. Pass null to remove a request
   * before payment.
   */
  requestInvoice(orderId: string, input: InvoiceRequestInput | null): PosOrder {
    const staff = this.requireStaff(Permission.ORDER_TAKE);
    const order = this.get(orderId);
    if (order.status === 'VOIDED' || order.status === 'REFUNDED') throw new OrderError(`This order is ${order.status.toLowerCase()}`);
    if (order.status === 'PAID' && order.invoiceRequest) throw new OrderError('An invoice was already requested for this sale. A manager can change it in the dashboard.');
    let request: InvoiceRequest | null = null;
    if (input) {
      if (input.kind !== 'TAX_INVOICE' && input.kind !== 'COMMERCIAL_INVOICE') throw new OrderError('Choose the kind of invoice');
      const buyerName = text(input.buyerName, 200, 'Customer name');
      const buyerAddress = text(input.buyerAddress, 400, 'Address');
      if (!buyerName || !buyerAddress) throw new OrderError('Enter the customer\'s name and address as they should appear on the invoice');
      let buyerTin: string | null = null;
      if (input.kind === 'TAX_INVOICE') {
        const rules = this.ctx().pack.documents;
        if (!rules) throw new OrderError('Tax invoices are not available for this country yet');
        buyerTin = (input.buyerTin ?? '').replace(/[\s-]/g, '');
        const problem = rules.tinProblem(buyerTin);
        if (problem) throw new OrderError(problem);
      }
      request = { kind: input.kind, buyerTin, buyerName, buyerAddress, requestedBy: staff, requestedAt: new Date(this.now()).toISOString() };
    }
    return this.write(order.id, 'order.invoice_requested', () => {
      this.db.prepare('UPDATE orders SET invoice_request = ? WHERE id = ?').run(request ? JSON.stringify(request) : null, order.id);
      audit(this.db, 'order.invoice_requested', staff, { orderId, kind: request?.kind ?? null });
    }, false);
  }

  // ---------- payments (Stage 8) ----------

  /** What is still to pay: the total less approved payments. */
  static due(order: PosOrder): number {
    return order.totalMinor - order.payments.filter((p) => p.status === 'APPROVED').reduce((s, p) => s + p.amountMinor, 0);
  }

  /**
   * Takes one payment. Several payments may cover one order (split bill).
   * The order becomes PAID when approved payments reach the total.
   */
  async pay(orderId: string, input: PayInput): Promise<PosOrder> {
    const staff = this.requireStaff(Permission.PAYMENT_TAKE);
    const ctx = this.sellable();
    const order = this.editable(orderId);
    if (!ctx.shiftId) throw new OrderError('Open a shift first (Shift, then Open shift)');
    if (order.lines.every((l) => l.voidedAt)) throw new OrderError('Add an item first');
    if (order.payments.some((p) => p.status === 'PENDING')) {
      throw new OrderError('A card payment is still waiting for the card provider. Check it before taking another payment.');
    }
    const due = OrderService.due(order);
    const at = new Date(this.now()).toISOString();
    const base = { id: uuidv7(this.now()), takenBy: staff, takenAt: at, shiftId: ctx.shiftId, refundOf: null, cardLast4: null, reference: null, tenderedMinor: null, changeMinor: 0 };

    let payment: PosPayment;
    if (input.method === 'CASH') {
      const tendered = input.tenderedMinor;
      if (!Number.isSafeInteger(tendered) || tendered < 0) throw new OrderError('Enter the cash received');
      if (tendered === 0 && due > 0) throw new OrderError('Enter the cash received');
      const amount = Math.min(tendered, due);
      payment = { ...base, method: 'CASH', status: 'APPROVED', amountMinor: amount, tenderedMinor: tendered, changeMinor: tendered - amount };
    } else if (input.method === 'CARD_TERMINAL') {
      this.checkAmount(input.amountMinor, due);
      const reference = (input.reference ?? '').trim().toUpperCase();
      if (!/^[A-Z0-9]{4,12}$/.test(reference)) throw new OrderError('Enter the approval code from the card machine slip (4 to 12 letters or digits)');
      const last4 = input.cardLast4?.trim() || null;
      if (last4 !== null && !/^\d{4}$/.test(last4)) throw new OrderError('Last 4 digits of the card must be 4 digits');
      // The bank's machine approved it; DineFlow only records what the slip says.
      payment = { ...base, method: 'CARD_TERMINAL', status: 'APPROVED', amountMinor: input.amountMinor, reference, cardLast4: last4 };
    } else if (input.method === 'CARD_INTEGRATED') {
      this.checkAmount(input.amountMinor, due);
      if (!ctx.cards.configured()) throw new OrderError('No card provider is connected. Use the bank card machine or cash.');
      if (!ctx.online) {
        throw new OrderError('Card payments through DineFlow need the internet. Use the bank card machine and enter its approval code, or take cash.');
      }
      payment = { ...base, method: 'CARD_INTEGRATED', status: 'PENDING', amountMinor: input.amountMinor };
    } else {
      throw new OrderError('Choose how the customer pays');
    }

    // Saved before anything is sent to a card provider, so a crash mid-payment leaves a PENDING record, never nothing.
    let saved = this.write(order.id, 'order.payment_added', () => {
      this.insertPayment(order.id, payment);
      this.markPaidIfCovered(order.id, ctx.shiftId!);
    }, false);
    if (payment.method === 'CARD_INTEGRATED') {
      let result: CardResult;
      try {
        result = await ctx.cards.charge({ paymentId: payment.id, amountMinor: payment.amountMinor, currencyCode: ctx.currencyCode });
      } catch {
        result = { status: 'PENDING' }; // no answer: never treated as approved
      }
      saved = this.applyCardResult(order.id, payment.id, result);
    }
    return saved;
  }

  /**
   * Takes a voucher the till has already checked (online with the cloud, or
   * against its offline copy) as a VOUCHER payment. The voucher use goes to
   * the cloud with the order, which settles the balance once.
   */
  takeVoucher(orderId: string, t: VoucherTaken, onSaved?: (paymentId: string) => void): PosOrder {
    const staff = this.requireStaff(Permission.VOUCHER_REDEEM);
    const ctx = this.sellable();
    const order = this.editable(orderId);
    if (!ctx.shiftId) throw new OrderError('Open a shift first (Shift, then Open shift)');
    if (order.lines.every((l) => l.voidedAt)) throw new OrderError('Add an item first');
    if (order.payments.some((p) => p.status === 'PENDING')) throw new OrderError('A card payment is still waiting for the card provider. Check it before taking another payment.');
    if ((order.vouchers ?? []).some((v) => v.code === t.code)) throw new OrderError('This voucher is already on this bill');
    const due = OrderService.due(order);
    if (!Number.isSafeInteger(t.amountMinor) || t.amountMinor <= 0 || t.amountMinor > due) throw new OrderError('The voucher amount must be more than 0 and not more than what is due');
    const at = new Date(this.now()).toISOString();
    const payment: PosPayment = { id: uuidv7(this.now()), method: 'VOUCHER', status: 'APPROVED', amountMinor: t.amountMinor, tenderedMinor: null, changeMinor: 0, reference: t.code, cardLast4: null, takenBy: staff, takenAt: at, shiftId: ctx.shiftId, refundOf: null };
    const use: OrderVoucherUse = { code: t.code, kind: 'STORED_VALUE', paymentId: payment.id, amountMinor: t.amountMinor, mode: t.mode, reservationKey: t.reservationKey, appliedAt: at, appliedBy: staff, overrideBy: t.overrideBy, overrideReason: t.overrideReason };
    return this.write(order.id, 'order.payment_added', () => {
      this.insertPayment(order.id, payment);
      this.db.prepare('UPDATE orders SET vouchers = ? WHERE id = ?').run(JSON.stringify([...(order.vouchers ?? []), use]), order.id);
      onSaved?.(payment.id);
      this.markPaidIfCovered(order.id, ctx.shiftId!);
      audit(this.db, 'order.voucher_taken', staff, { orderId, code: formatMasked(t.code), amountMinor: t.amountMinor, mode: t.mode, overrideBy: t.overrideBy });
    }, false);
  }

  /** Asks the card provider again about a payment that got no answer. */
  async checkPendingCard(orderId: string): Promise<PosOrder> {
    this.requireStaff(Permission.PAYMENT_TAKE);
    const order = this.get(orderId);
    const pending = order.payments.find((p) => p.status === 'PENDING');
    if (!pending) return order;
    const ctx = this.ctx();
    let result: CardResult;
    try {
      result = await ctx.cards.status(pending.id);
    } catch {
      throw new OrderError('The card provider did not answer. Try again in a moment. Do not charge the card again.');
    }
    return this.applyCardResult(orderId, pending.id, result);
  }

  /**
   * Full refund of a paid order. Needs refund.issue (or a manager's PIN).
   * Cash comes out of the current shift's drawer; a bank card machine refund
   * is done on the machine and recorded here.
   */
  async refund(orderId: string, reason: string, approval?: Approval): Promise<PosOrder> {
    const staff = this.requireStaff();
    const ctx = this.ctx();
    const order = this.get(orderId);
    if (order.status !== 'PAID') throw new OrderError('Only a paid order can be refunded');
    if (!ctx.shiftId) throw new OrderError('Open a shift first');
    const why = text(reason, 200, 'Reason');
    if (!why) throw new OrderError('Give a reason for the refund');
    const approved = order.payments.filter((p) => p.status === 'APPROVED' && p.amountMinor > 0);
    if (approved.some((p) => p.method === 'CARD_INTEGRATED')) {
      throw new OrderError("This order was paid through the card provider. Refund it on the provider's portal.");
    }
    const by = await this.authorise(Permission.REFUND_ISSUE, approval, staff);
    const at = new Date(this.now()).toISOString();
    return this.write(order.id, 'order.refunded', () => {
      for (const p of approved) {
        this.insertPayment(order.id, {
          ...p,
          id: uuidv7(this.now()),
          amountMinor: -p.amountMinor,
          tenderedMinor: null,
          changeMinor: 0,
          takenBy: by,
          takenAt: at,
          shiftId: ctx.shiftId!,
          refundOf: p.id,
        });
      }
      this.db.prepare(`UPDATE orders SET status = 'REFUNDED', void_reason = ? WHERE id = ?`).run(why, order.id);
      // Vouchers paid with get their value back (the cloud does the same when the refund syncs).
      this.db.prepare('DELETE FROM voucher_local_use WHERE order_id = ?').run(order.id);
      audit(this.db, 'order.refunded', staff, { orderId, approvedBy: by, reason: why });
    }, false);
  }

  /** Counts a receipt print; the second and later prints say COPY. */
  countPrint(orderId: string): number {
    this.db.prepare('UPDATE orders SET print_count = print_count + 1 WHERE id = ?').run(orderId);
    return (this.db.prepare('SELECT print_count AS n FROM orders WHERE id = ?').get(orderId) as { n: number }).n;
  }

  /** Paid orders, newest first, for reprinting and refunds. */
  listRecent(limit = 30): OrderSummary[] {
    const rows = this.db
      .prepare(
        `SELECT o.id, o.receipt_no, o.status, o.channel, o.table_label, o.customer_name, o.total_minor, o.opened_at,
                (SELECT count(*) FROM order_lines l WHERE l.order_id = o.id AND l.voided_at IS NULL) AS line_count
         FROM orders o WHERE o.status IN ('PAID', 'REFUNDED') ORDER BY o.paid_at DESC LIMIT ?`,
      )
      .all(limit) as (Pick<OrderRow, 'id' | 'receipt_no' | 'status' | 'channel' | 'table_label' | 'customer_name' | 'total_minor' | 'opened_at'> & { line_count: number })[];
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

  private checkAmount(amount: number, due: number): void {
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > due) throw new OrderError('The card amount must be more than 0 and not more than what is due');
  }

  private insertPayment(orderId: string, p: PosPayment): void {
    this.db
      .prepare(
        `INSERT INTO payments (id, order_id, shift_id, method, status, amount_minor, tendered_minor, change_minor, reference, card_last4, taken_by, taken_at, refund_of)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(p.id, orderId, p.shiftId, p.method, p.status, p.amountMinor, p.tenderedMinor, p.changeMinor, p.reference, p.cardLast4, p.takenBy, p.takenAt, p.refundOf);
  }

  private markPaidIfCovered(orderId: string, shiftId: string): void {
    const total = (this.db.prepare('SELECT total_minor AS t FROM orders WHERE id = ?').get(orderId) as { t: number }).t;
    const paid = (this.db.prepare(`SELECT coalesce(sum(amount_minor), 0) AS p FROM payments WHERE order_id = ? AND status = 'APPROVED'`).get(orderId) as { p: number }).p;
    if (paid >= total) {
      this.db.prepare(`UPDATE orders SET status = 'PAID', paid_at = ?, shift_id = ? WHERE id = ?`).run(new Date(this.now()).toISOString(), shiftId, orderId);
    }
  }

  private applyCardResult(orderId: string, paymentId: string, result: CardResult): PosOrder {
    if (result.status === 'PENDING') return this.get(orderId);
    const shiftId = (this.db.prepare('SELECT shift_id AS s FROM payments WHERE id = ?').get(paymentId) as { s: string }).s;
    return this.write(orderId, 'order.payment_updated', () => {
      if (result.status === 'APPROVED') {
        this.db.prepare(`UPDATE payments SET status = 'APPROVED', reference = ?, card_last4 = ? WHERE id = ? AND status = 'PENDING'`).run(result.reference, result.cardLast4, paymentId);
        this.markPaidIfCovered(orderId, shiftId);
      } else {
        this.db.prepare(`UPDATE payments SET status = 'DECLINED', reference = ? WHERE id = ? AND status = 'PENDING'`).run(result.reason.slice(0, 64), paymentId);
      }
    }, false);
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
    if (order.status !== 'OPEN' && order.status !== 'SENT_TO_KITCHEN') throw new OrderError(`This order is ${order.status.toLowerCase()} and cannot be changed`);
    return order;
  }

  private line(order: PosOrder, lineId: string): PosOrderLine {
    const line = order.lines.find((l) => l.id === lineId);
    if (!line) throw new OrderError('Line not found');
    if (line.voidedAt) throw new OrderError('This item was voided');
    return line;
  }

  /**
   * The service charge an order starts with, as saved in the database. The
   * rate is fixed when the order is opened, so a change in the dashboard never
   * changes the bill of a table that is already eating.
   */
  private newServiceCharge(channel: PosOrder['channel']): string | null {
    const basisPoints = serviceChargeRate(this.ctx().serviceCharge, channel);
    return basisPoints > 0 ? JSON.stringify({ basisPoints, netMinor: 0, taxMinor: 0, totalMinor: 0 } satisfies OrderServiceCharge) : null;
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
      customerId: null as string | null,
    };
    // A saved customer: name and phone come from the till's customer list, so the order matches the customer.
    if (input.customerId) {
      const c = this.db.prepare('SELECT id, name, phone, delivery_address, status FROM customer_cache WHERE id = ?').get(input.customerId) as
        | { id: string; name: string; phone: string; delivery_address: string | null; status: string }
        | undefined;
      if (!c) throw new OrderError('This customer is not saved on this till');
      if (c.status !== 'ACTIVE') throw new OrderError('This customer is deactivated');
      d.customerId = c.id;
      d.customerName = c.name;
      d.customerPhone = c.phone;
      if (!d.deliveryAddress && channel === 'DELIVERY') d.deliveryAddress = c.delivery_address;
    }
    if (d.guests !== null && (!Number.isInteger(d.guests) || d.guests < 1 || d.guests > 500)) throw new OrderError('Guests must be 1 to 500');
    // A table is optional: many restaurants sell dine-in at the counter with no table number.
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
  private write(orderId: string, eventType: string, change: () => void, recalculate = true): PosOrder {
    this.db.transaction(() => {
      change();
      // Payments and refunds do not change prices; they never recalculate.
      if (recalculate) this.recalculate(orderId, this.ctx().pack);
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
    this.applyPromotions(orderId);
    this.fitPoints(orderId);
    const order = this.get(orderId);
    const input = orderTaxInput(order);
    const result = calculateOrder(pack, input as OrderInput);
    const setLine = this.db.prepare('UPDATE order_lines SET tax_minor = ?, total_minor = ? WHERE id = ?');
    for (const l of result.lines) setLine.run(l.taxMinor, l.totalMinor, l.id);
    this.db.prepare(`UPDATE order_lines SET tax_minor = 0, total_minor = 0 WHERE order_id = ? AND voided_at IS NOT NULL`).run(orderId);
    const charge = result.serviceCharge;
    const serviceCharge: OrderServiceCharge | null = order.serviceCharge
      ? { basisPoints: order.serviceCharge.basisPoints, netMinor: charge?.netMinor ?? 0, taxMinor: charge?.taxMinor ?? 0, totalMinor: charge?.totalMinor ?? 0 }
      : null;
    this.db
      .prepare('UPDATE orders SET net_minor = ?, tax_minor = ?, total_minor = ?, discount_minor = ?, tax_breakdown = ?, service_charge = ? WHERE id = ?')
      .run(result.netMinor, result.taxMinor, result.totalMinor, result.discountMinor, JSON.stringify(result.breakdown), serviceCharge ? JSON.stringify(serviceCharge) : null, orderId);
  }

  /**
   * Runs the promotion engine on the order: adds or takes away the free items
   * promotions give, saves each line's promotion discount and what applied.
   * The tax engine then works out tax on the discounted amounts as usual.
   * With no fresh promotion list (24 hours without the cloud), promotions
   * pause: free items they added come off and no promotion discount is given.
   */
  private applyPromotions(orderId: string): void {
    const ctx = this.ctx();
    const snap = ctx.promotions;
    const row = this.db.prepare('SELECT coupon_codes, excluded_promotions, customer_id FROM orders WHERE id = ?').get(orderId) as Pick<OrderRow, 'coupon_codes' | 'excluded_promotions' | 'customer_id'>;
    const couponCodes = JSON.parse(row.coupon_codes) as string[];
    const excluded = JSON.parse(row.excluded_promotions) as OrderPromotions['excluded'];
    const moment = localMoment(new Date(this.now()), ctx.timeZone);
    const base: OrderPromotions = { applied: [], skipped: [], orderDiscountMinor: 0, totalDiscountMinor: 0, ...moment, couponCodes, excluded, paused: snap?.paused ?? 'NOT_LOADED' };

    let result: PromotionResult | null = null;
    if (snap && !snap.paused && snap.definitions.length) {
      const menu = ctx.menu;
      const categoryOf = (id: string) => menu.products.find((p) => p.id === id)?.categoryId;
      const rewardPrices: Record<string, number> = {};
      for (const d of snap.definitions) for (const t of rewardTargets(d.reward)) {
        const p = t.productId ? menu.products.find((x) => x.id === t.productId) : undefined;
        if (!p) continue;
        const v = t.variantId ? p.variants.find((x) => x.id === t.variantId) : undefined;
        rewardPrices[rewardPriceKey(p.id, t.variantId ?? null)] = v?.priceMinor ?? p.priceMinor;
      }
      const promoCtx = {
        ...moment,
        branchId: ctx.branchId,
        customer: this.promotionCustomer(row.customer_id, orderId),
        couponCodes,
        coupons: this.couponUses(snap, orderId),
        usage: this.promotionUsage(snap, row.customer_id, orderId),
        excludedPromotionIds: excluded.map((e) => e.promotionId),
      };
      // Free items: add or take away what the engine asks for, then run again (the second run agrees).
      for (let round = 0; round < 3; round++) {
        result = evaluatePromotions(snap.definitions, promotionLinesOf(this.get(orderId).lines, categoryOf), promoCtx, rewardPrices);
        if (!this.syncRewardLines(orderId, result)) break;
      }
    } else {
      this.syncRewardLines(orderId, null);
    }

    const discounts = result?.lineDiscounts ?? {};
    const lines = this.get(orderId).lines;
    const setLine = this.db.prepare('UPDATE order_lines SET promo_discount_minor = ? WHERE id = ?');
    for (const l of lines) setLine.run(l.voidedAt ? 0 : (discounts[l.id] ?? 0), l.id);
    const names = new Map((snap?.definitions ?? []).map((d) => [d.id, d.name]));
    const promotions: OrderPromotions | null = result
      ? {
          ...base,
          paused: null,
          applied: result.applied.map((a) => ({ ...a, lines: a.lines.map((x) => ({ ...x })) })),
          skipped: result.skipped.filter((x) => x.reason !== 'ITEMS_MISSING').map((x) => ({ ...x, name: names.get(x.promotionId) ?? '' })),
          orderDiscountMinor: result.orderDiscountMinor,
          totalDiscountMinor: result.totalDiscountMinor,
        }
      : base.paused === 'NOT_LOADED' && !snap?.pulledAt
        ? null
        : { ...base, paused: snap?.paused ?? null };
    this.db.prepare('UPDATE orders SET promotions = ? WHERE id = ?').run(promotions ? JSON.stringify(promotions) : null, orderId);
  }

  /**
   * Keeps the points on an order valid after a change: the customer changed
   * or left, or the order got smaller than the points. Points come off or
   * go down; they never go up by themselves.
   */
  private fitPoints(orderId: string): void {
    const order = this.get(orderId);
    const used = order.loyalty;
    if (!used) return;
    const rules = this.ctx().promotions?.loyalty;
    if (!rules || order.customerId !== used.customerId) {
      this.db.prepare('UPDATE orders SET loyalty = NULL WHERE id = ?').run(orderId);
      return;
    }
    if (used.rewardId) {
      // A reward stays only while it can still be used: same value, and still allowed (item still on the order, enough points).
      const now = this.rewardOptions(order, this.loyaltyAvailable(used.customerId, orderId), this.customerTier(used.customerId)).find((r) => r.id === used.rewardId);
      if (!now?.usable) this.db.prepare('UPDATE orders SET loyalty = NULL WHERE id = ?').run(orderId);
      else if (now.valueMinor !== used.amountMinor) this.db.prepare('UPDATE orders SET loyalty = ? WHERE id = ?').run(JSON.stringify({ ...used, amountMinor: Math.min(used.amountMinor, now.valueMinor) }), orderId);
      return;
    }
    const most = Math.min(used.points, this.loyaltyAvailable(used.customerId, orderId), Math.floor(this.loyaltyCapMinor(order) / used.pointValueMinor));
    const points = most >= rules.minRedeemPoints ? most : 0;
    if (points === used.points) return;
    this.db.prepare('UPDATE orders SET loyalty = ? WHERE id = ?').run(points ? JSON.stringify({ ...used, points, amountMinor: points * used.pointValueMinor }) : null, orderId);
  }

  /** Makes the order's free promotion items match the engine. Returns true when it changed anything. */
  private syncRewardLines(orderId: string, result: PromotionResult | null): boolean {
    const order = this.get(orderId);
    const menu = this.ctx().menu;
    const rewardLines = order.lines.filter((l) => l.rewardOf && !l.voidedAt);
    // The engine lists only what must change. With no result (promotions paused), every free item goes.
    const wanted = new Map<string, { promotionId: string; productId: string; variantId: string | null; quantity: number }>();
    for (const c of result?.rewardLines ?? []) wanted.set(`${c.promotionId}|${rewardPriceKey(c.productId, c.variantId)}`, c);
    if (!result) for (const l of rewardLines) wanted.set(`${l.rewardOf}|${rewardPriceKey(l.productId, l.variantId)}`, { promotionId: l.rewardOf!, productId: l.productId, variantId: l.variantId, quantity: 0 });
    let changed = false;
    for (const [key, want] of wanted) {
      const have = rewardLines.filter((l) => `${l.rewardOf}|${rewardPriceKey(l.productId, l.variantId)}` === key);
      let count = have.reduce((s, l) => s + l.quantity, 0);
      if (count === want.quantity) continue;
      changed = true;
      // Too many: lower unsent lines first; a free item already sent to the kitchen is voided (the kitchen gets a cancel ticket).
      for (const l of [...have].sort((a, b) => Number(!!a.sentAt) - Number(!!b.sentAt))) {
        if (count <= want.quantity) break;
        const remove = Math.min(l.quantity, count - want.quantity);
        if (!l.sentAt && remove < l.quantity) this.db.prepare('UPDATE order_lines SET quantity = ? WHERE id = ?').run(l.quantity - remove, l.id);
        else if (!l.sentAt) this.db.prepare('DELETE FROM order_lines WHERE id = ?').run(l.id);
        else {
          this.db.prepare('UPDATE order_lines SET voided_at = ?, voided_by = ?, void_reason = ? WHERE id = ?').run(new Date(this.now()).toISOString(), this.auth.current()?.staffId ?? 'system', 'Promotion no longer applies', l.id);
          this.addTickets(orderId, 'CANCEL', [l]);
        }
        count -= l.sentAt ? l.quantity : remove;
      }
      // Too few: add more to an unsent free line, or a new line at the menu price (the promotion makes it free).
      if (count < want.quantity) {
        const unsent = have.find((l) => !l.sentAt);
        if (unsent) {
          this.db.prepare('UPDATE order_lines SET quantity = quantity + ? WHERE id = ?').run(want.quantity - count, unsent.id);
          continue;
        }
        const product = menu.products.find((p) => p.id === want.productId);
        if (!product) continue;
        const variant = want.variantId ? product.variants.find((v) => v.id === want.variantId) : undefined;
        if (product.variants.length && !variant) continue;
        const position = (this.db.prepare('SELECT coalesce(max(position), 0) + 1 AS p FROM order_lines WHERE order_id = ?').get(orderId) as { p: number }).p;
        this.db
          .prepare(
            `INSERT INTO order_lines (id, order_id, position, product_id, variant_id, name, variant_name, modifiers, quantity,
               unit_price_minor, price_mode, tax_category, unit_code, kitchen_station, note, reward_of)
             VALUES (?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?, ?, ?, ?, NULL, ?)`,
          )
          .run(
            uuidv7(this.now()), orderId, position, product.id, variant?.id ?? null, product.name, variant?.name ?? null, want.quantity - count,
            variant?.priceMinor ?? product.priceMinor, product.priceMode, product.taxCategory, product.unitCode, product.kitchenStation, want.promotionId,
          );
      }
    }
    return changed;
  }

  /** The customer as promotions see them: groups, and paid orders before this one (the cloud's count or this till's, whichever is more). */
  private promotionCustomer(customerId: string | null, orderId: string) {
    if (!customerId) return null;
    const c = this.db.prepare('SELECT paid_orders, segments FROM customer_cache WHERE id = ?').get(customerId) as { paid_orders: number | null; segments: string } | undefined;
    const local = (this.db.prepare(`SELECT count(*) AS n FROM orders WHERE customer_id = ? AND status = 'PAID' AND id <> ?`).get(customerId, orderId) as { n: number }).n;
    const loyalty = this.db.prepare('SELECT loyalty_points, loyalty_tier FROM customer_cache WHERE id = ?').get(customerId) as { loyalty_points: number | null; loyalty_tier: string | null } | undefined;
    const member = loyalty?.loyalty_points;
    return { id: customerId, segments: JSON.parse(c?.segments ?? '[]') as string[], previousOrders: Math.max(c?.paid_orders ?? 0, local), loyaltyMember: member !== null && member !== undefined, loyaltyTier: loyalty?.loyalty_tier ?? null };
  }

  /** Issued coupon codes with their uses: the cloud's count, plus this till's paid orders since the list came. */
  private couponUses(snap: PromotionSnapshot, orderId: string) {
    const coupons = Object.fromEntries(Object.entries(snap.coupons ?? {}).map(([k, v]) => [k, { ...v }]));
    if (!Object.keys(coupons).length || !snap.pulledAt) return coupons;
    const rows = this.db.prepare(`SELECT promotions FROM orders WHERE status = 'PAID' AND promotions IS NOT NULL AND paid_at >= ? AND id <> ?`).all(snap.pulledAt, orderId) as { promotions: string }[];
    for (const r of rows) for (const a of (JSON.parse(r.promotions) as OrderPromotions).applied) if (a.couponCode && coupons[a.couponCode]) coupons[a.couponCode]!.uses++;
    return coupons;
  }

  /**
   * How much each promotion has been used: the cloud's count when the list
   * was pulled, plus this till's paid orders since then. Per customer, this
   * till's own orders. The cloud flags anything an offline till got wrong.
   */
  private promotionUsage(snap: PromotionSnapshot, customerId: string | null, orderId: string): Record<string, PromotionUsage> {
    const usage: Record<string, PromotionUsage> = {};
    for (const d of snap.definitions) usage[d.id] = { total: snap.cloudUsage[d.id]?.total ?? 0, byCustomer: 0, discountMinor: snap.cloudUsage[d.id]?.discountMinor ?? 0 };
    const rows = this.db
      .prepare(`SELECT customer_id, paid_at, promotions FROM orders WHERE status = 'PAID' AND promotions IS NOT NULL AND id <> ?`)
      .all(orderId) as { customer_id: string | null; paid_at: string | null; promotions: string }[];
    for (const r of rows) {
      const p = JSON.parse(r.promotions) as OrderPromotions;
      for (const a of p.applied) {
        const u = usage[a.promotionId];
        if (!u) continue;
        if (snap.pulledAt && r.paid_at && r.paid_at >= snap.pulledAt) {
          u.total++;
          u.discountMinor += a.discountMinor;
        }
        if (customerId && r.customer_id === customerId) u.byCustomer++;
      }
    }
    return usage;
  }
}

function rewardTargets(reward: PromotionReward): PromotionTarget[] {
  if (reward.kind === 'BUY_GET') return [...reward.buy, ...reward.get];
  if (reward.kind === 'COMBO') return reward.components.flatMap((c) => c.targets);
  return reward.targets;
}

function toTicket(t: TicketRow): KitchenTicket {
  return {
    id: t.id,
    station: t.station,
    number: t.number,
    kind: t.kind,
    status: t.status,
    lineIds: JSON.parse(t.line_ids) as string[],
    createdAt: t.created_at,
    startedAt: t.started_at,
    readyAt: t.ready_at,
    doneAt: t.done_at,
  };
}

function toOrder(r: OrderRow, lines: LineRow[], payments: PaymentRow[], tickets: TicketRow[]): PosOrder {
  return {
    id: r.id,
    receiptNo: r.receipt_no,
    status: r.status,
    channel: r.channel,
    tableLabel: r.table_label,
    guests: r.guests,
    customerName: r.customer_name,
    customerPhone: r.customer_phone,
    customerId: r.customer_id ?? null,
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
    paidAt: r.paid_at,
    shiftId: r.shift_id,
    kitchenTickets: tickets.map(toTicket),
    invoiceRequest: r.invoice_request ? (JSON.parse(r.invoice_request) as InvoiceRequest) : null,
    promotions: r.promotions ? (JSON.parse(r.promotions) as OrderPromotions) : null,
    loyalty: r.loyalty ? (JSON.parse(r.loyalty) as OrderLoyaltyRedemption) : null,
    vouchers: JSON.parse(r.vouchers ?? '[]') as OrderVoucherUse[],
    serviceCharge: r.service_charge ? (JSON.parse(r.service_charge) as OrderServiceCharge) : null,
    payments: payments.map((p) => ({
      id: p.id,
      method: p.method,
      status: p.status,
      amountMinor: p.amount_minor,
      tenderedMinor: p.tendered_minor,
      changeMinor: p.change_minor,
      reference: p.reference,
      cardLast4: p.card_last4,
      takenBy: p.taken_by,
      takenAt: p.taken_at,
      shiftId: p.shift_id,
      refundOf: p.refund_of,
    })),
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
      rewardOf: l.reward_of ?? null,
      promoDiscountMinor: l.promo_discount_minor ?? 0,
    })),
  };
}

/** A voucher code for logs and receipts: only the last 4 characters show. */
export function formatMasked(code: string): string {
  return code.length <= 4 ? code : `${'*'.repeat(Math.min(8, code.length - 4))}${code.slice(-4)}`;
}
