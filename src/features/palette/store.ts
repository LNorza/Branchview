import { create } from 'zustand';

export type PaletteMode = 'commands' | 'branches' | 'repos' | 'merge' | 'delete';

interface PaletteState { mode: PaletteMode | null; open: (m: PaletteMode) => void; close: () => void }

export const usePalette = create<PaletteState>((set) => ({
  mode: null,
  open: (mode) => set({ mode }),
  close: () => set({ mode: null }),
}));
