import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import { CUSTOMER_VIEW_CHANGED, CUSTOMER_VIEW_GET, type CustomerBridge, type CustomerView } from '../shared/customer-display.js';

// The customer's window can only read what the till chose to show. It has no
// window.dineflow, so nothing on that screen can reach orders, staff or settings.
const bridge: CustomerBridge = {
  getView: () => ipcRenderer.invoke(CUSTOMER_VIEW_GET),
  onView: (listener) => {
    const handler = (_event: IpcRendererEvent, view: CustomerView) => listener(view);
    ipcRenderer.on(CUSTOMER_VIEW_CHANGED, handler);
    return () => ipcRenderer.removeListener(CUSTOMER_VIEW_CHANGED, handler);
  },
};

contextBridge.exposeInMainWorld('dineflowCustomer', Object.freeze(bridge));
