import type { IpcMain, IpcMainInvokeEvent } from 'electron';
import { IpcChannel } from '../shared/ipc-contract.js';
import { isTrustedSender } from './security.js';
import type { PosService } from './pos/pos-service.js';
import { OrderError } from './pos/order-service.js';
import type { AddLineInput, Approval, NewOrderInput, OrderDiscountInput, OrderResult, PosOrder } from '../shared/orders.js';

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
    deliveryAddress: optText(v.deliveryAddress, 600),
    note: optText(v.note, 600),
  };
}

function discount(value: unknown): OrderDiscountInput {
  if (value === null || value === undefined) return null;
  const d = obj<{ type: unknown; basisPoints?: unknown; amountMinor?: unknown }>(value);
  if (d.type === 'PERCENT') return { type: 'PERCENT', basisPoints: int(d.basisPoints) };
  if (d.type === 'AMOUNT') return { type: 'AMOUNT', amountMinor: int(d.amountMinor) };
  throw new Error('Invalid input');
}

/** Turns an order action into { ok, order } or { ok: false, message } for the screens. */
async function orderAction(work: () => PosOrder | Promise<PosOrder>): Promise<OrderResult> {
  try {
    return { ok: true, order: await work() };
  } catch (error) {
    if (error instanceof OrderError) return { ok: false, message: error.message, needsApproval: error.needsApproval };
    throw error;
  }
}

function text(value: unknown, max: number): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > max) throw new Error('Invalid input');
  return value;
}

/**
 * Registers every channel the screens may call. Each handler checks who is
 * calling and what it was given; nothing is passed to the database or the
 * file system without that check.
 */
export function registerIpc(ipcMain: IpcMain, pos: () => PosService, appUrl: () => string): void {
  const handle = (channel: IpcChannel, handler: (...args: unknown[]) => unknown) => {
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
  handle(IpcChannel.BACKUP_NOW, () => {
    if (!pos().pin.can('settings.manage') && !pos().pin.can('shift.open_close')) {
      return { ok: false, message: 'You do not have permission to make a backup' };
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
  handle(IpcChannel.ORDER_VOID_LINE, (orderId, lineId, reason, appr) =>
    orderAction(() => pos().orders.voidLine(id(orderId), id(lineId), text(reason, 400), approval(appr))),
  );
  handle(IpcChannel.ORDER_LINE_DISCOUNT, (orderId, lineId, amount, appr) =>
    orderAction(() => pos().orders.setLineDiscount(id(orderId), id(lineId), int(amount), approval(appr))),
  );
  handle(IpcChannel.ORDER_DISCOUNT, (orderId, d, appr) =>
    orderAction(() => pos().orders.setOrderDiscount(id(orderId), discount(d), approval(appr))),
  );
  handle(IpcChannel.ORDER_SEND, (orderId) => orderAction(() => pos().orders.sendToKitchen(id(orderId))));
  handle(IpcChannel.ORDER_VOID, (orderId, reason, appr) => orderAction(() => pos().orders.voidOrder(id(orderId), text(reason, 400), approval(appr))));
  handle(IpcChannel.LIST_BACKUPS, () => pos().listBackups());
  handle(IpcChannel.RESTORE_BACKUP, (file) => {
    if (!pos().pin.can('settings.manage')) {
      return { ok: false, message: 'Only a manager with settings permission can restore a backup' };
    }
    return pos().restore(text(file, 80));
  });
}
