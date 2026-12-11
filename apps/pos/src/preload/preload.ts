import { contextBridge, ipcRenderer } from 'electron';
import { IpcChannel, type DineflowBridge } from '../shared/ipc-contract.js';

// The only API the screens get. No ipcRenderer, no Node.js: just these calls.
const bridge: DineflowBridge = {
  getState: () => ipcRenderer.invoke(IpcChannel.GET_STATE),
  pair: (apiUrl, pairingCode) => ipcRenderer.invoke(IpcChannel.PAIR, apiUrl, pairingCode),
  listStaff: () => ipcRenderer.invoke(IpcChannel.LIST_STAFF),
  signIn: (staffId, pin) => ipcRenderer.invoke(IpcChannel.SIGN_IN, staffId, pin),
  signOut: () => ipcRenderer.invoke(IpcChannel.SIGN_OUT),
  checkIn: () => ipcRenderer.invoke(IpcChannel.CHECK_IN),
  backupNow: () => ipcRenderer.invoke(IpcChannel.BACKUP_NOW),
  listBackups: () => ipcRenderer.invoke(IpcChannel.LIST_BACKUPS),
  restoreBackup: (file) => ipcRenderer.invoke(IpcChannel.RESTORE_BACKUP, file),
  getMenu: () => ipcRenderer.invoke(IpcChannel.GET_MENU),
  pullMenu: () => ipcRenderer.invoke(IpcChannel.PULL_MENU),
  customers: Object.freeze({
    search: (query) => ipcRenderer.invoke(IpcChannel.CUSTOMER_SEARCH, query),
    save: (input) => ipcRenderer.invoke(IpcChannel.CUSTOMER_SAVE, input),
    get: (customerId) => ipcRenderer.invoke(IpcChannel.CUSTOMER_GET, customerId),
    summary: (customerId) => ipcRenderer.invoke(IpcChannel.CUSTOMER_SUMMARY, customerId),
  }),
  updates: Object.freeze({
    check: () => ipcRenderer.invoke(IpcChannel.UPDATE_CHECK),
    install: () => ipcRenderer.invoke(IpcChannel.UPDATE_INSTALL),
  }),
  orders: Object.freeze({
    listOpen: () => ipcRenderer.invoke(IpcChannel.ORDER_LIST_OPEN),
    get: (orderId) => ipcRenderer.invoke(IpcChannel.ORDER_GET, orderId),
    create: (input) => ipcRenderer.invoke(IpcChannel.ORDER_CREATE, input),
    updateDetails: (orderId, input) => ipcRenderer.invoke(IpcChannel.ORDER_UPDATE_DETAILS, orderId, input),
    addLine: (orderId, input) => ipcRenderer.invoke(IpcChannel.ORDER_ADD_LINE, orderId, input),
    updateLine: (orderId, lineId, changes) => ipcRenderer.invoke(IpcChannel.ORDER_UPDATE_LINE, orderId, lineId, changes),
    voidLine: (orderId, lineId, reason, approval) => ipcRenderer.invoke(IpcChannel.ORDER_VOID_LINE, orderId, lineId, reason, approval),
    setLineDiscount: (orderId, lineId, amountMinor, approval) => ipcRenderer.invoke(IpcChannel.ORDER_LINE_DISCOUNT, orderId, lineId, amountMinor, approval),
    setOrderDiscount: (orderId, discount, approval) => ipcRenderer.invoke(IpcChannel.ORDER_DISCOUNT, orderId, discount, approval),
    removePromotion: (orderId, promotionId, approval) => ipcRenderer.invoke(IpcChannel.ORDER_REMOVE_PROMOTION, orderId, promotionId, approval),
    restorePromotion: (orderId, promotionId) => ipcRenderer.invoke(IpcChannel.ORDER_RESTORE_PROMOTION, orderId, promotionId),
    setCouponCodes: (orderId, codes) => ipcRenderer.invoke(IpcChannel.ORDER_COUPONS, orderId, codes),
    promotionStatus: () => ipcRenderer.invoke(IpcChannel.PROMOTION_STATUS),
    sendToKitchen: (orderId) => ipcRenderer.invoke(IpcChannel.ORDER_SEND, orderId),
    voidOrder: (orderId, reason, approval) => ipcRenderer.invoke(IpcChannel.ORDER_VOID, orderId, reason, approval),
  }),
  payments: Object.freeze({
    pay: (orderId, input) => ipcRenderer.invoke(IpcChannel.PAY, orderId, input),
    checkCard: (orderId) => ipcRenderer.invoke(IpcChannel.PAY_CHECK_CARD, orderId),
    refund: (orderId, reason, approval) => ipcRenderer.invoke(IpcChannel.REFUND, orderId, reason, approval),
    listRecent: () => ipcRenderer.invoke(IpcChannel.LIST_RECENT),
    printReceipt: (orderId) => ipcRenderer.invoke(IpcChannel.PRINT_RECEIPT, orderId),
    requestInvoice: (orderId, input) => ipcRenderer.invoke(IpcChannel.INVOICE_REQUEST, orderId, input),
    issueInvoice: (orderId) => ipcRenderer.invoke(IpcChannel.INVOICE_ISSUE, orderId),
    documents: (orderId) => ipcRenderer.invoke(IpcChannel.INVOICE_DOCUMENTS, orderId),
    printDocument: (documentId) => ipcRenderer.invoke(IpcChannel.INVOICE_PRINT, documentId),
  }),
  shifts: Object.freeze({
    current: () => ipcRenderer.invoke(IpcChannel.SHIFT_CURRENT),
    open: (openingFloatMinor) => ipcRenderer.invoke(IpcChannel.SHIFT_OPEN, openingFloatMinor),
    close: (countedCashMinor, note) => ipcRenderer.invoke(IpcChannel.SHIFT_CLOSE, countedCashMinor, note),
    cash: (type, amountMinor, reason, approval) => ipcRenderer.invoke(IpcChannel.SHIFT_CASH, type, amountMinor, reason, approval),
    print: (shiftId) => ipcRenderer.invoke(IpcChannel.SHIFT_PRINT, shiftId),
  }),
  kitchen: Object.freeze({
    list: (station) => ipcRenderer.invoke(IpcChannel.KITCHEN_LIST, station),
    done: () => ipcRenderer.invoke(IpcChannel.KITCHEN_DONE),
    setStatus: (ticketId, status) => ipcRenderer.invoke(IpcChannel.KITCHEN_SET_STATUS, ticketId, status),
    reprint: (ticketId) => ipcRenderer.invoke(IpcChannel.KITCHEN_REPRINT, ticketId),
    printers: () => ipcRenderer.invoke(IpcChannel.KITCHEN_PRINTERS),
    setPrinter: (station, config) => ipcRenderer.invoke(IpcChannel.KITCHEN_PRINTER_SET, station, config),
    openWindow: () => ipcRenderer.invoke(IpcChannel.KITCHEN_OPEN_WINDOW),
  }),
  printer: Object.freeze({
    get: () => ipcRenderer.invoke(IpcChannel.PRINTER_GET),
    set: (config) => ipcRenderer.invoke(IpcChannel.PRINTER_SET, config),
    test: () => ipcRenderer.invoke(IpcChannel.PRINTER_TEST),
    listSystem: () => ipcRenderer.invoke(IpcChannel.PRINTER_LIST_SYSTEM),
  }),
};

contextBridge.exposeInMainWorld('dineflow', Object.freeze(bridge));
