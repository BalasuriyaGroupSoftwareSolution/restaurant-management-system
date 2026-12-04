import type { DineflowBridge } from '../shared/ipc-contract';

declare global {
  interface Window {
    dineflow: DineflowBridge;
  }
}

export {};
