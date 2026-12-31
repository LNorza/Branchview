import { create } from 'zustand';
import { api, errorCode, errorMessage } from '../api';
import type { CommitDetail, DiffSide, FileDiff, Graph, RepoEntry, RepoStatus, StashEntry } from '../api/types';
import { explainGitError } from '../lib/explain';
import { confirm, showErrorDialog, toast } from '../ui';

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
  tab: 'changes' | 'stash';
  stashes: StashEntry[];
  /** Nombre de la operación en curso (deshabilita los botones para evitar dobles clics). */
  busy: string | null;

  setTab: (t: 'changes' | 'stash') => void;
  stage: (files: string[]) => Promise<void>;
  unstage: (files: string[]) => Promise<void>;
  discard: (file: string, side: DiffSide) => Promise<void>;
  makeCommit: (message: string, andPush: boolean) => Promise<boolean>;
  fetch: () => Promise<void>;
  pull: (rebase: boolean) => Promise<void>;
  push: () => Promise<void>;
  /** Trae y reaplica tus commits, y luego sube. */
  sync: () => Promise<void>;
  mergeAbort: () => Promise<void>;
  loadStashes: () => Promise<void>;
  stashSave: (message: string, untracked: boolean) => Promise<void>;
  stashApply: (index: number, pop: boolean) => Promise<void>;
  stashDrop: (index: number) => Promise<void>;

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

/** Los errores de git (`cli`) se muestran en un diálogo con explicación y detalle copiable; el resto, en un aviso. */
export function report(e: unknown, title = 'No se pudo completar la operación'): void {
  const detail = errorMessage(e);
  if (errorCode(e) === 'cli') showErrorDialog({ title, hint: explainGitError(detail), detail });
  else toast.error(detail);
}

const guard = async <T>(f: () => Promise<T>, title?: string): Promise<T | undefined> => {
  try {
    return await f();
  } catch (e) {
    report(e, title);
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
  tab: 'changes',
  stashes: [],
  busy: null,

  setTab: (tab) => {
    set({ tab });
    if (tab === 'stash') void get().loadStashes();
  },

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

  stage: async (files) => { await run(set, get, 'Preparando', (p) => api.stage(p, files)); },
  unstage: async (files) => { await run(set, get, 'Quitando', (p) => api.unstage(p, files)); },

  discard: async (file, side) => {
    const untracked = side === 'untracked';
    const ok = await confirm({
      title: untracked ? 'Borrar archivo nuevo' : 'Descartar cambios',
      description: untracked
        ? `«${file}» no está en ningún commit: se borrará del disco y no se podrá recuperar.`
        : `Se perderán los cambios de «${file}» que no están preparados. No se puede deshacer.`,
      confirmLabel: untracked ? 'Borrar' : 'Descartar',
      danger: true,
    });
    if (!ok) return;
    await run(set, get, 'Descartando', (p) => (untracked ? api.deleteUntracked(p, [file]) : api.discard(p, [file])));
  },

  makeCommit: async (message, andPush) => {
    const before = get().current ? get().statuses[get().current!]?.head : null;
    let id: string | undefined;
    const ok = await run(set, get, 'Haciendo commit', async (p) => {
      id = await api.commit(p, message);
      if (andPush) await api.push(p);
    }, { title: andPush ? 'El commit se hizo, pero no se pudo subir' : 'No se pudo hacer el commit' });
    if (ok && id) {
      const path = get().current;
      toast.success(andPush ? 'Commit hecho y subido' : 'Commit hecho', andPush || !path || !before ? undefined : {
        action: { label: 'Deshacer', run: () => void run(set, get, 'Deshaciendo commit', (p) => api.undoCommit(p, id!), { path, title: 'No se pudo deshacer' }) },
      });
    }
    return ok;
  },

  fetch: async () => { if (await run(set, get, 'Buscando cambios', (p) => api.fetch(p))) toast.info('Revisado: sin novedades pendientes'); },
  pull: async (rebase) => { if (await run(set, get, 'Trayendo cambios', (p) => api.pull(p, rebase))) toast.success('Cambios traídos'); },
  push: async () => { if (await run(set, get, 'Subiendo', (p) => api.push(p))) toast.success('Cambios subidos'); },

  sync: async () => {
    const ok = await run(set, get, 'Sincronizando', async (p) => {
      await api.fetch(p);
      await api.pull(p, true);
      await api.push(p);
    });
    if (ok) toast.success('Rama sincronizada con el servidor');
  },

  mergeAbort: async () => {
    const ok = await confirm({ title: 'Cancelar el merge', description: 'Se vuelve al estado anterior al merge. Lo que resolviste hasta ahora se pierde.', confirmLabel: 'Cancelar merge', danger: true });
    if (ok) await run(set, get, 'Cancelando merge', (p) => api.mergeAbort(p));
  },

  loadStashes: async () => {
    const { current } = get();
    if (!current) return;
    const stashes = await guard(() => api.stashList(current));
    if (stashes && get().current === current) set({ stashes });
  },
  stashSave: async (message, untracked) => {
    if (await run(set, get, 'Guardando en stash', (p) => api.stashSave(p, message, untracked))) toast.success('Cambios guardados en stash');
  },
  stashApply: async (index, pop) => { await run(set, get, pop ? 'Aplicando y quitando' : 'Aplicando', (p) => api.stashApply(p, index, pop)); },
  stashDrop: async (index) => {
    const ok = await confirm({ title: 'Eliminar stash', description: 'Se borrará este stash y no se podrá recuperar.', confirmLabel: 'Eliminar', danger: true });
    if (ok) await run(set, get, 'Eliminando stash', (p) => api.stashDrop(p, index));
  },
}));

type Set = (partial: Partial<State>) => void;

/** Ejecuta una operación sobre el repo abierto: marca «ocupado», muestra errores y relee el estado al terminar. */
async function run(
  set: Set,
  get: () => State,
  label: string,
  fn: (path: string) => Promise<unknown>,
  o: { path?: string; title?: string } = {},
): Promise<boolean> {
  const path = o.path ?? get().current;
  if (!path || get().busy) return false;
  set({ busy: label });
  try {
    await fn(path);
    return true;
  } catch (e) {
    report(e, o.title);
    return false;
  } finally {
    set({ busy: null });
    // Se relee siempre: aunque falle (p. ej. un merge a medias) el estado del repo pudo cambiar.
    if (get().current === path) {
      await get().refresh();
      if (get().tab === 'stash') await get().loadStashes();
    }
  }
}
