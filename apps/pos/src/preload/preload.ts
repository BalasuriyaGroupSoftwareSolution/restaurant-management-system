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
};

contextBridge.exposeInMainWorld('dineflow', Object.freeze(bridge));
