import type { IpcMain, IpcMainInvokeEvent } from 'electron';
import { IpcChannel } from '../shared/ipc-contract.js';
import { CUSTOMER_VIEW_GET, type CustomerDisplayStatus, type CustomerView } from '../shared/customer-display.js';
import { isTrustedSender } from './security.js';
import type { PayOutcome, PosService } from './pos/pos-service.js';
import { OrderError } from './pos/order-service.js';
import { SaleNotConfirmedError } from './pos/voucher-sales.js';
import type { SellGiftVoucherResult } from '../shared/voucher-sales.js';
import type { AddLineInput, Approval, InvoiceRequestInput, NewOrderInput, OrderDiscountInput, OrderResult, PayInput, PosOrder, VoucherPayInput } from '../shared/orders.js';
import type { CustomerRegistrationInput, CustomerSaveResult, PayResult, ShiftResult } from '../shared/ipc-contract.js';
import type { PosShift } from '@dineflow/shared-types';

function id(value: unknown): string {
  return text(value, 64);
}

function obj<T>(value: unknown): T {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('Invalid input');
  return value as T;
}

function int(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value)) throw new Error('Invalid input');
  return value;
}

function approval(value: unknown): Approval | undefined {
  if (value === undefined || value === null) return undefined;
  const a = obj<Approval>(value);
  return { staffId: id(a.staffId), pin: text(a.pin, 8) };
}

function optText(value: unknown, max: number): string | null | undefined {
  if (value === undefined || value === null) return value as null | undefined;
  if (typeof value !== 'string' || value.length > max) throw new Error('Invalid input');
  return value;
}

function newOrder(value: unknown): NewOrderInput {
  const v = obj<NewOrderInput>(value);
  return {
    channel: text(v.channel, 12) as NewOrderInput['channel'],
    tableLabel: optText(v.tableLabel, 40),
    guests: v.guests === undefined || v.guests === null ? null : int(v.guests),
    customerName: optText(v.customerName, 200),
    customerPhone: optText(v.customerPhone, 60),
    customerId: optText(v.customerId, 36),
    deliveryAddress: optText(v.deliveryAddress, 600),
    note: optText(v.note, 600),
  };
}

function customerInput(value: unknown): CustomerRegistrationInput {
  const v = obj<CustomerRegistrationInput>(value);
  return {
    name: text(v.name, 120),
    phone: text(v.phone, 30),
    deliveryAddress: optText(v.deliveryAddress, 400),
    email: optText(v.email, 254),
    marketingConsent: v.marketingConsent === undefined ? undefined : v.marketingConsent === true,
  };
}

function discount(value: unknown): OrderDiscountInput {
  if (value === null || value === undefined) return null;
  const d = obj<{
    type: unknown;
    basisPoints?: unknown;
    amountMinor?: unknown;
  }>(value);
  if (d.type === 'PERCENT') return { type: 'PERCENT', basisPoints: int(d.basisPoints) };
  if (d.type === 'AMOUNT') return { type: 'AMOUNT', amountMinor: int(d.amountMinor) };
  throw new Error('Invalid input');
}

/** Turns an order action into { ok, order } or { ok: false, message } for the screens. */
async function orderAction(work: () => PosOrder | Promise<PosOrder>): Promise<OrderResult> {
  try {
    return { ok: true, order: await work() };
  } catch (error) {
    if (error instanceof OrderError)
      return {
        ok: false,
        message: error.message,
        needsApproval: error.needsApproval,
      };
    throw error;
  }
}

function voucherPayInput(value: unknown): VoucherPayInput {
  const v = obj<Record<string, unknown>>(value);
  const amount = v.amountMinor === undefined || v.amountMinor === null ? null : int(v.amountMinor);
  return { code: text(v.code, 40), amountMinor: amount, approval: approval(v.approval) ?? null, overrideReason: optText(v.overrideReason, 200) ?? null };
}

function payInput(value: unknown): PayInput {
  const v = obj<Record<string, unknown>>(value);
  if (v.method === 'CASH') return { method: 'CASH', tenderedMinor: int(v.tenderedMinor) };
  if (v.method === 'CARD_TERMINAL') {
    return {
      method: 'CARD_TERMINAL',
      amountMinor: int(v.amountMinor),
      reference: text(v.reference, 20),
      cardLast4: optText(v.cardLast4, 4) ?? null,
    };
  }
  if (v.method === 'CARD_INTEGRATED') return { method: 'CARD_INTEGRATED', amountMinor: int(v.amountMinor) };
  throw new Error('Invalid input');
}

function invoiceInput(value: unknown): InvoiceRequestInput | null {
  if (value === null) return null;
  const v = obj<Record<string, unknown>>(value);
  if (v.kind !== 'TAX_INVOICE' && v.kind !== 'COMMERCIAL_INVOICE') throw new Error('Invalid input');
  const str = (x: unknown, max: number) => {
    if (typeof x !== 'string' || x.length > max) throw new Error('Invalid input');
    return x;
  };
  return {
    kind: v.kind,
    buyerTin: optText(v.buyerTin, 20) ?? null,
    buyerName: str(v.buyerName, 200),
    buyerAddress: str(v.buyerAddress, 400),
  };
}

async function payAction(work: () => Promise<PayOutcome>): Promise<PayResult> {
  try {
    return { ok: true, ...(await work()) };
  } catch (error) {
    if (error instanceof OrderError)
      return {
        ok: false,
        message: error.message,
        needsApproval: error.needsApproval,
      };
    throw error;
  }
}

async function shiftAction(work: () => PosShift | Promise<PosShift>): Promise<ShiftResult> {
  try {
    return { ok: true, shift: await work() };
  } catch (error) {
    if (error instanceof OrderError)
      return {
        ok: false,
        message: error.message,
        needsApproval: error.needsApproval,
      };
    throw error;
  }
}

function text(value: unknown, max: number): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > max) throw new Error('Invalid input');
  return value;
}

/** The customer display window, as the screens may use it (see customer-display.ts). */
export interface CustomerDisplayPort {
  show(view: CustomerView): void;
  current(): CustomerView;
  status(): CustomerDisplayStatus;
  place(): void;
  openPreview(): void;
}

/**
 * Registers every channel the screens may call. Each handler checks who is
 * calling and what it was given; nothing is passed to the database or the
 * file system without that check.
 */
export function registerIpc(ipcMain: IpcMain, pos: () => PosService, appUrl: () => string, listSystemPrinters: () => Promise<string[]> = () => Promise.resolve([]), openKitchenWindow: () => void = () => undefined, customerDisplay?: CustomerDisplayPort): void {
  /** After a change that may create kitchen tickets: print them, and say so if that failed. */
  const withTickets = async (work: () => PosOrder | Promise<PosOrder>): Promise<OrderResult> => {
    const result = await orderAction(work);
    if (!result.ok) return result;
    const printed = await pos().printKitchenTickets(result.order.id);
    return printed.ok ? result : { ...result, notice: printed.message };
  };
  const handle = (channel: IpcChannel | typeof CUSTOMER_VIEW_GET, handler: (...args: unknown[]) => unknown) => {
    ipcMain.handle(channel, (event: IpcMainInvokeEvent, ...args: unknown[]) => {
      const frame = event.senderFrame;
      if (!frame || !isTrustedSender(frame.url, frame.parent === null, appUrl())) {
        throw new Error('Refused: request did not come from the POS window');
      }
      return handler(...args);
    });
  };

  handle(IpcChannel.GET_STATE, () => pos().state());
  handle(IpcChannel.PAIR, (apiUrl, code) => pos().pair(text(apiUrl, 300), text(code, 20)));
  handle(IpcChannel.LIST_STAFF, () => pos().pin.listStaff());
  handle(IpcChannel.SIGN_IN, (staffId, pin) => pos().pin.signIn(text(staffId, 40), text(pin, 8)));
  handle(IpcChannel.SIGN_OUT, () => pos().pin.signOut());
  handle(IpcChannel.CHECK_IN, () => pos().checkIn());
  handle(IpcChannel.GET_MENU, () => pos().menu());
  handle(IpcChannel.PULL_MENU, () => pos().pullMenu());
  handle(IpcChannel.CUSTOMER_SEARCH, (query) => pos().searchCustomers(optText(query, 100) ?? ''));
  handle(IpcChannel.CUSTOMER_GET, (id) => pos().getCustomer(text(id, 36)));
  handle(IpcChannel.CUSTOMER_SUMMARY, (id) => pos().customerSummary(text(id, 36)));
  handle(IpcChannel.CUSTOMER_SAVE, async (input): Promise<CustomerSaveResult> => {
    try {
      return {
        ok: true,
        ...(await pos().saveCustomer(customerInput(input))),
      };
    } catch (error) {
      return {
        ok: false,
        message: error instanceof Error ? error.message : String(error),
      };
    }
  });
  handle(IpcChannel.BACKUP_NOW, () => {
    if (!pos().pin.can('settings.manage') && !pos().pin.can('shift.open_close')) {
      return {
        ok: false,
        message: 'You do not have permission to make a backup',
      };
    }
    return pos().backupNow();
  });
  handle(IpcChannel.ORDER_LIST_OPEN, () => pos().orders.listOpen());
  handle(IpcChannel.ORDER_GET, (orderId) => {
    try {
      return pos().orders.get(id(orderId));
    } catch (error) {
      if (error instanceof OrderError) return null;
      throw error;
    }
  });
  handle(IpcChannel.ORDER_CREATE, (input) => orderAction(() => pos().orders.create(newOrder(input))));
  handle(IpcChannel.ORDER_UPDATE_DETAILS, (orderId, input) => orderAction(() => pos().orders.updateDetails(id(orderId), newOrder(input))));
  handle(IpcChannel.ORDER_ADD_LINE, (orderId, input) =>
    orderAction(() => {
      const v = obj<AddLineInput>(input);
      const modifierIds = v.modifierIds === undefined ? [] : v.modifierIds;
      if (!Array.isArray(modifierIds) || modifierIds.length > 50) throw new Error('Invalid input');
      return pos().orders.addLine(id(orderId), {
        productId: id(v.productId),
        variantId: v.variantId === undefined || v.variantId === null ? null : id(v.variantId),
        modifierIds: modifierIds.map(id),
        quantity: int(v.quantity),
        note: optText(v.note, 400),
      });
    }),
  );
  handle(IpcChannel.ORDER_UPDATE_LINE, (orderId, lineId, changes) =>
    orderAction(() => {
      const c = obj<{ quantity?: unknown; note?: unknown }>(changes);
      return pos().orders.updateLine(id(orderId), id(lineId), {
        quantity: c.quantity === undefined ? undefined : int(c.quantity),
        note: optText(c.note, 400),
      });
    }),
  );
  handle(IpcChannel.ORDER_VOID_LINE, (orderId, lineId, reason, appr) => withTickets(() => pos().orders.voidLine(id(orderId), id(lineId), text(reason, 400), approval(appr))));
  handle(IpcChannel.ORDER_LINE_DISCOUNT, (orderId, lineId, amount, appr) => orderAction(() => pos().orders.setLineDiscount(id(orderId), id(lineId), int(amount), approval(appr))));
  handle(IpcChannel.ORDER_DISCOUNT, (orderId, d, appr) => orderAction(() => pos().orders.setOrderDiscount(id(orderId), discount(d), approval(appr))));
  handle(IpcChannel.ORDER_REMOVE_PROMOTION, (orderId, promotionId, appr) => orderAction(() => pos().orders.removePromotion(id(orderId), id(promotionId), approval(appr))));
  handle(IpcChannel.ORDER_RESTORE_PROMOTION, (orderId, promotionId) => orderAction(() => pos().orders.restorePromotion(id(orderId), id(promotionId))));
  handle(IpcChannel.ORDER_COUPONS, (orderId, codes) => orderAction(() => pos().orders.setCouponCodes(id(orderId), Array.isArray(codes) ? codes.slice(0, 10).map((c) => text(c, 40)) : [])));
  handle(IpcChannel.ORDER_LOYALTY_STATUS, (orderId) => pos().orders.loyaltyStatus(id(orderId)));
  handle(IpcChannel.ORDER_USE_POINTS, (orderId, points) => orderAction(() => pos().orders.usePoints(id(orderId), int(points))));
  handle(IpcChannel.ORDER_USE_REWARD, (orderId, rewardId) => orderAction(() => pos().orders.useReward(id(orderId), id(rewardId))));
  handle(IpcChannel.PROMOTION_STATUS, () => pos().promotionStatus());
  handle(IpcChannel.ORDER_SEND, (orderId) => withTickets(() => pos().orders.sendToKitchen(id(orderId))));
  handle(IpcChannel.ORDER_VOID, (orderId, reason, appr) => withTickets(() => pos().orders.voidOrder(id(orderId), text(reason, 400), approval(appr))));
  handle(IpcChannel.ORDER_SPLIT, async (orderId, items) => {
    if (!Array.isArray(items) || items.length > 500) throw new Error('Invalid input');
    let receiptNo = '';
    const result = await orderAction(() => {
      const split = pos().orders.splitBill(id(orderId), items.map((i) => {
        const v = obj<{ lineId?: unknown; quantity?: unknown }>(i);
        return { lineId: id(v.lineId), quantity: int(v.quantity) };
      }));
      receiptNo = split.created.receiptNo;
      // A ticket the printer had not printed yet is now on two bills; print both parts.
      void pos().printKitchenTickets(split.created.id);
      return split.order;
    });
    return result.ok ? { ...result, notice: `New bill ${receiptNo} made. It is in the open orders.` } : result;
  });
  handle(IpcChannel.ORDER_JOIN, (orderId, otherId) => withTickets(() => pos().orders.joinBill(id(orderId), id(otherId))));
  handle(IpcChannel.PAY, (orderId, input) => payAction(() => pos().pay(id(orderId), payInput(input))));
  handle(IpcChannel.PAY_CHECK_CARD, (orderId) => orderAction(() => pos().orders.checkPendingCard(id(orderId))));
  handle(IpcChannel.VOUCHER_STATUS, () => pos().voucherStatus());
  handle(IpcChannel.VOUCHER_CHECK, async (orderId, code) => {
    try {
      return await pos().checkVoucher(id(orderId), text(code, 40));
    } catch (error) {
      if (error instanceof OrderError) return { ok: false, reason: 'ERROR', message: error.message, voucher: null, overridable: false, mode: 'OFFLINE' };
      throw error;
    }
  });
  handle(IpcChannel.VOUCHER_PAY, (orderId, input) => payAction(() => pos().payVoucher(id(orderId), voucherPayInput(input))));
  handle(IpcChannel.REFUND, (orderId, reason, appr) => orderAction(() => pos().orders.refund(id(orderId), text(reason, 400), approval(appr))));
  handle(IpcChannel.LIST_RECENT, () => pos().orders.listRecent());
  handle(IpcChannel.PRINT_RECEIPT, (orderId) => pos().printReceipt(id(orderId)));
  handle(IpcChannel.INVOICE_REQUEST, (orderId, input) => orderAction(() => pos().requestInvoice(id(orderId), invoiceInput(input))));
  handle(IpcChannel.INVOICE_ISSUE, async (orderId) => {
    try {
      return { ok: true, ...(await pos().issueTaxInvoice(id(orderId))) };
    } catch (error) {
      return {
        ok: false,
        message: error instanceof Error ? error.message : String(error),
      };
    }
  });
  handle(IpcChannel.INVOICE_DOCUMENTS, (orderId) => pos().fetchTaxDocuments(id(orderId)));
  handle(IpcChannel.INVOICE_PRINT, (documentId) => pos().printTaxDocument(id(documentId)));
  handle(IpcChannel.SHIFT_CURRENT, () => pos().shifts.current());
  handle(IpcChannel.SHIFT_OPEN, (amount) => shiftAction(() => pos().shifts.open(int(amount))));
  handle(IpcChannel.SHIFT_CLOSE, (amount, note) => shiftAction(() => pos().shifts.close(int(amount), optText(note, 400) ?? null)));
  handle(IpcChannel.SHIFT_CASH, (type, amount, reason, appr) =>
    shiftAction(async () => {
      if (type !== 'PAY_IN' && type !== 'PAY_OUT' && type !== 'NO_SALE') throw new Error('Invalid input');
      const shift = await pos().shifts.cashMovement(type, int(amount), text(reason, 400), approval(appr));
      await pos().openDrawer();
      return shift;
    }),
  );
  handle(IpcChannel.SHIFT_PRINT, (shiftId) => pos().printShift(id(shiftId)));
  handle(IpcChannel.GIFT_SALE_STATUS, () => pos().giftVoucherSaleStatus());
  handle(IpcChannel.GIFT_SALE_LIST, () => pos().giftVoucherSales());
  handle(IpcChannel.GIFT_SALE_SELL, async (input): Promise<SellGiftVoucherResult> => {
    const v = obj<Record<string, unknown>>(input);
    if (v.method !== 'CASH' && v.method !== 'CARD') throw new Error('Invalid input');
    try {
      return {
        ok: true,
        ...(await pos().sellGiftVoucher({
          campaignId: id(v.campaignId),
          amountMinor: int(v.amountMinor),
          method: v.method,
          issuedTo: optText(v.issuedTo, 120) ?? null,
          retrySaleId: v.retrySaleId === undefined || v.retrySaleId === null ? undefined : id(v.retrySaleId),
        })),
      };
    } catch (error) {
      if (error instanceof SaleNotConfirmedError) return { ok: false, message: error.message, pendingSaleId: error.saleId };
      if (error instanceof OrderError) return { ok: false, message: error.message, pendingSaleId: null };
      throw error;
    }
  });
  handle(IpcChannel.GIFT_SALE_ABANDON, (saleId) => {
    try {
      pos().abandonGiftVoucherSale(id(saleId));
      return { ok: true };
    } catch (error) {
      if (error instanceof OrderError) return { ok: false, message: error.message };
      throw error;
    }
  });
  handle(IpcChannel.GIFT_SALE_VOID, async (saleId, reason, appr) => {
    try {
      return { ok: true, sale: await pos().voidGiftVoucherSale(id(saleId), text(reason, 200), approval(appr)) };
    } catch (error) {
      if (error instanceof OrderError) return { ok: false, message: error.message, needsApproval: error.needsApproval };
      throw error;
    }
  });
  handle(IpcChannel.PRINTER_GET, () => pos().printerConfig());
  handle(IpcChannel.PRINTER_SET, (config) => pos().setPrinter(obj(config)));
  handle(IpcChannel.PRINTER_TEST, (station) => pos().testPrint(station === undefined || station === null ? undefined : text(station, 40)));
  handle(IpcChannel.PRINTER_LIST_SYSTEM, () => listSystemPrinters());
  handle(IpcChannel.KITCHEN_LIST, (station) => pos().orders.kitchenTickets(station === undefined || station === null ? undefined : text(station, 40)));
  handle(IpcChannel.KITCHEN_DONE, () => pos().orders.doneTickets());
  handle(IpcChannel.KITCHEN_SET_STATUS, (ticketId, status) => {
    if (status !== 'NEW' && status !== 'PREPARING' && status !== 'READY' && status !== 'DONE') throw new Error('Invalid input');
    try {
      return {
        ok: true,
        ticket: pos().orders.setTicketStatus(id(ticketId), status),
      };
    } catch (error) {
      if (error instanceof OrderError) return { ok: false, message: error.message };
      throw error;
    }
  });
  handle(IpcChannel.KITCHEN_REPRINT, (ticketId) => pos().reprintKitchenTicket(id(ticketId)));
  handle(IpcChannel.KITCHEN_PRINTERS, () => pos().kitchenPrinters());
  handle(IpcChannel.KITCHEN_STATIONS, () => pos().kitchenStations());
  handle(IpcChannel.HUB_STATUS, () => pos().hubStatus());
  handle(IpcChannel.HUB_SET, (enabled, port) => {
    if (typeof enabled !== 'boolean' || (port !== undefined && (typeof port !== 'number' || !Number.isInteger(port)))) throw new Error('Invalid input');
    return pos().setHub(enabled, port);
  });
  handle(IpcChannel.HUB_PAIR, () => pos().hubPairingCode());
  handle(IpcChannel.HUB_REMOVE, (deviceId) => pos().hubRemoveDevice(text(deviceId, 40)));
  handle(IpcChannel.HUB_CONNECT, (address, code) => pos().hubConnect(text(address, 300), text(code, 6)));
  handle(IpcChannel.HUB_DISCONNECT, () => pos().hubDisconnect());
  handle(IpcChannel.HUB_CLOUD, (enabled) => {
    if (typeof enabled !== 'boolean') throw new Error('Invalid input');
    return pos().setKitchenCloud(enabled);
  });
  handle(IpcChannel.ATTENDANCE_STATUS, () => pos().attendanceStatus());
  handle(IpcChannel.SALE_ITEMS, () => pos().saleItems());
  handle(IpcChannel.SALE_SET, (productId, soldOut) => pos().setSoldOut(text(productId, 40), soldOut === true));
  handle(IpcChannel.INCOMING_LIST, () => pos().incomingOrders());
  handle(IpcChannel.INCOMING_ACCEPT, (id) => pos().acceptIncoming(text(id, 40)));
  handle(IpcChannel.INCOMING_AUTO, (on) => pos().setAutoTakeWaiter(on === true));
  handle(IpcChannel.INCOMING_REJECT, (id, reason) => pos().rejectIncoming(text(id, 40), text(reason, 200)));
  handle(IpcChannel.ATTENDANCE_CLOCK, (staffId, pin) => pos().attendance.clock(text(staffId, 40), text(pin, 8)));
  handle(IpcChannel.TABLES_PLANS, () => pos().floorPlans());
  handle(IpcChannel.TABLES_BOOKINGS, () => pos().reservations());
  handle(IpcChannel.KITCHEN_PRINTER_SET, (station, config) => pos().setKitchenPrinter(text(station, 40), obj(config)));
  handle(IpcChannel.KITCHEN_OPEN_WINDOW, () => openKitchenWindow());
  handle(IpcChannel.CUSTOMER_DISPLAY_SHOW, (orderId, stage) => {
    if (stage !== 'ORDER' && stage !== 'PAYING' && stage !== 'PAID') throw new Error('Invalid input');
    const view = pos().showCustomer(orderId === null ? null : id(orderId), stage);
    customerDisplay?.show(view);
  });
  if (customerDisplay) {
    handle(CUSTOMER_VIEW_GET, () => customerDisplay.current());
    handle(IpcChannel.CUSTOMER_DISPLAY_STATUS, () => customerDisplay.status());
    handle(IpcChannel.CUSTOMER_DISPLAY_SET, (config) => {
      const result = pos().setCustomerDisplay(config);
      if (result.ok) customerDisplay.place();
      return result;
    });
    handle(IpcChannel.CUSTOMER_DISPLAY_PREVIEW, () => customerDisplay.openPreview());
  }
  handle(IpcChannel.LIST_BACKUPS, () => pos().listBackups());
  handle(IpcChannel.RESTORE_BACKUP, (file) => {
    if (!pos().pin.can('settings.manage')) {
      return {
        ok: false,
        message: 'Only a manager with settings permission can restore a backup',
      };
    }
    return pos().restore(text(file, 80));
  });
  handle(IpcChannel.UPDATE_CHECK, () => pos().checkForUpdate());
  handle(IpcChannel.UPDATE_INSTALL, () => {
    if (!pos().pin.can('settings.manage')) {
      return {
        ok: false,
        message: 'Only a manager with settings permission can install an update',
      };
    }
    return pos().installUpdate();
  });
  handle(IpcChannel.UPDATE_POSTPONE, () => {
    if (!pos().pin.can('settings.manage')) {
      return { ok: false, message: 'Only a manager with settings permission can postpone an update' };
    }
    return pos().postponeUpdate();
  });
}
