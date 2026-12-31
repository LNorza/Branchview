import { create } from 'zustand';
import { api, errorMessage } from '../api';
import type { CommitDetail, DiffSide, FileDiff, Graph, RepoEntry, RepoStatus } from '../api/types';
import { toast } from '../ui';

export type Selection =
  | { kind: 'commit'; id: string }
  | { kind: 'file'; path: string; side: DiffSide }
  | null;

const PAGE = 300;

interface State {
  repos: RepoEntry[];
  /** Estado por ruta, para los indicadores de la lista lateral. */
  statuses: Record<string, RepoStatus>;
  current: string | null;
  graph: Graph | null;
  limit: number;
  selection: Selection;
  commit: CommitDetail | null;
  diff: FileDiff | null;
  loading: boolean;

  init: () => Promise<void>;
  addRepo: () => Promise<void>;
  addFolder: () => Promise<void>;
  removeRepo: (path: string) => Promise<void>;
  select: (path: string) => Promise<void>;
  /** Vuelve a leer el repo abierto (lo llama el vigilante y el foco de la ventana). */
  refresh: () => Promise<void>;
  loadMore: () => Promise<void>;
  selectCommit: (id: string) => Promise<void>;
  selectFile: (path: string, side: DiffSide) => Promise<void>;
  clearSelection: () => void;
}

const guard = async <T>(f: () => Promise<T>): Promise<T | undefined> => {
  try {
    return await f();
  } catch (e) {
    toast.error(errorMessage(e));
    return undefined;
  }
};

export const useRepos = create<State>((set, get) => ({
  repos: [],
  statuses: {},
  current: null,
  graph: null,
  limit: PAGE,
  selection: null,
  commit: null,
  diff: null,
  loading: false,

  init: async () => {
    const repos = await guard(api.listRepos);
    if (!repos) return;
    set({ repos });
    void Promise.all(repos.map(async (r) => {
      const st = await api.status(r.path).catch(() => undefined);
      if (st) set((s) => ({ statuses: { ...s.statuses, [r.path]: st } }));
    }));
    const last = localStorage.getItem('bv.current');
    const first = repos.find((r) => r.path === last) ?? repos[0];
    if (first) await get().select(first.path);
  },

  addRepo: async () => {
    const dir = await api.pickFolder();
    if (!dir) return;
    const repos = await guard(() => api.addRepo(dir));
    if (repos) { set({ repos }); await get().select(dir); }
  },

  addFolder: async () => {
    const dir = await api.pickFolder();
    if (!dir) return;
    const repos = await guard(() => api.addFolder(dir));
    if (repos) {
      set({ repos });
      toast.success(`${repos.length} repositorio(s) en la lista`);
      if (!get().current && repos[0]) await get().select(repos[0].path);
    }
  },

  removeRepo: async (path) => {
    const repos = await guard(() => api.removeRepo(path));
    if (!repos) return;
    set({ repos });
    if (get().current === path) {
      set({ current: null, graph: null, selection: null, commit: null, diff: null });
      void api.watch(null);
      if (repos[0]) await get().select(repos[0].path);
    }
  },

  select: async (path) => {
    localStorage.setItem('bv.current', path);
    set({ current: path, graph: null, limit: PAGE, selection: null, commit: null, diff: null, loading: true });
    void api.watch(path).catch((e) => toast.error(errorMessage(e)));
    await get().refresh();
  },

  refresh: async () => {
    const { current, limit, selection } = get();
    if (!current) return;
    const [st, graph] = await Promise.all([
      guard(() => api.status(current)),
      guard(() => api.graph(current, limit)),
    ]);
    // Si el usuario cambió de repo mientras se leía, se descarta el resultado.
    if (get().current !== current) return;
    set((s) => ({ loading: false, ...(st ? { statuses: { ...s.statuses, [current]: st } } : {}), ...(graph ? { graph } : {}) }));
    // Mantener abierto el detalle que se estaba mirando.
    if (selection?.kind === 'file') await get().selectFile(selection.path, selection.side);
  },

  loadMore: async () => {
    const { current, graph } = get();
    if (!current || !graph?.truncated) return;
    set({ limit: get().limit + PAGE });
    await get().refresh();
  },

  selectCommit: async (id) => {
    const { current } = get();
    if (!current) return;
    set({ selection: { kind: 'commit', id }, diff: null });
    const commit = await guard(() => api.commitDetail(current, id));
    if (commit && get().selection?.kind === 'commit') set({ commit });
  },

  selectFile: async (path, side) => {
    const { current } = get();
    if (!current) return;
    set({ selection: { kind: 'file', path, side }, commit: null });
    const diff = await guard(() => api.fileDiff(current, path, side));
    if (diff && get().selection?.kind === 'file') set({ diff });
  },

  clearSelection: () => set({ selection: null, commit: null, diff: null }),
}));
