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
  orders: Object.freeze({
    listOpen: () => ipcRenderer.invoke(IpcChannel.ORDER_LIST_OPEN),
    get: (orderId) => ipcRenderer.invoke(IpcChannel.ORDER_GET, orderId),
    create: (input) => ipcRenderer.invoke(IpcChannel.ORDER_CREATE, input),
    updateDetails: (orderId, input) => ipcRenderer.invoke(IpcChannel.ORDER_UPDATE_DETAILS, orderId, input),
    addLine: (orderId, input) => ipcRenderer.invoke(IpcChannel.ORDER_ADD_LINE, orderId, input),
    updateLine: (orderId, lineId, changes) => ipcRenderer.invoke(IpcChannel.ORDER_UPDATE_LINE, orderId, lineId, changes),
    voidLine: (orderId, lineId, reason, approval) => ipcRenderer.invoke(IpcChannel.ORDER_VOID_LINE, orderId, lineId, reason, approval),
    setLineDiscount: (orderId, lineId, amountMinor, approval) =>
      ipcRenderer.invoke(IpcChannel.ORDER_LINE_DISCOUNT, orderId, lineId, amountMinor, approval),
    setOrderDiscount: (orderId, discount, approval) => ipcRenderer.invoke(IpcChannel.ORDER_DISCOUNT, orderId, discount, approval),
    sendToKitchen: (orderId) => ipcRenderer.invoke(IpcChannel.ORDER_SEND, orderId),
    voidOrder: (orderId, reason, approval) => ipcRenderer.invoke(IpcChannel.ORDER_VOID, orderId, reason, approval),
  }),
};

contextBridge.exposeInMainWorld('dineflow', Object.freeze(bridge));
