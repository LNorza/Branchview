import { create } from 'zustand';

export type View = 'history' | 'run' | 'env';

/** Qué se ve en la columna central. */
export const useUi = create<{ view: View; setView: (v: View) => void }>((set) => ({
  view: 'history',
  setView: (view) => set({ view }),
}));
