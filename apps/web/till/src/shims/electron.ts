import { invoke } from '../till-link';

/** Lets the till's own preload script (apps/pos/src/preload) give the screens window.dineflow. */
export const contextBridge = {
  exposeInMainWorld(name: string, api: unknown): void {
    Object.defineProperty(window, name, { value: api, writable: false });
  },
};
export const ipcRenderer = { invoke };
