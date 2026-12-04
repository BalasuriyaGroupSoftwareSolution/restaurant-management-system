import { create } from 'zustand';
import type { PosState } from '../shared/ipc-contract';

interface PosStore {
  state: PosState | null;
  refresh: () => Promise<void>;
}

/** The till's state as the main process reports it. The screens never decide on their own if selling is allowed. */
export const usePos = create<PosStore>((set) => ({
  state: null,
  refresh: async () => set({ state: await window.dineflow.getState() }),
}));
