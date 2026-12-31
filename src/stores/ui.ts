import { create } from 'zustand';

export type View = 'history' | 'run' | 'env';

/** Qué se ve en la columna central. */
interface UiState {
  view: View;
  setView: (v: View) => void;
  /** Tablero de todos los repos (reemplaza el contenido principal). */
  board: boolean;
  setBoard: (b: boolean) => void;
}

export const useUi = create<UiState>((set) => ({
  view: 'history',
  setView: (view) => set({ view, board: false }),
  board: false,
  setBoard: (board) => set({ board }),
}));
