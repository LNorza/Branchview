import { create } from 'zustand';
import { api, errorCode, errorMessage } from '../api';
import type { BranchInfo, CommitDetail, DiffSide, FileDiff, Graph, RepoEntry, RepoStatus, StashEntry } from '../api/types';
import { explainGitError } from '../lib/explain';
import { ask, choose, confirm, showErrorDialog, toast } from '../ui';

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

  branches: BranchInfo[];
  loadBranches: () => Promise<void>;
  /** Cambia de rama (o va a un commit); si hay cambios sin guardar pregunta qué hacer con ellos. */
  switchTo: (target: { name: string; remote?: boolean; detach?: boolean }) => Promise<boolean>;
  createBranch: (name?: string, from?: string | null) => Promise<void>;
  deleteBranch: (name: string) => Promise<void>;
  renameBranch: () => Promise<void>;
  mergeBranch: (name: string) => Promise<void>;
  createTag: (target: string) => Promise<void>;
  deleteTag: (name: string) => Promise<void>;

  init: () => Promise<void>;
  addRepo: () => Promise<void>;
  addFolder: () => Promise<void>;
  removeRepo: (path: string) => Promise<void>;
  select: (path: string) => Promise<void>;
  /** Vuelve a leer el repo abierto (lo llama el vigilante y el foco de la ventana). */
  refresh: () => Promise<void>;
  loadMore: () => Promise<void>;
  /** Repos con una operación del tablero en curso; «*» = todos. */
  boardBusy: string[];
  /** Relee el estado de todos los repos de la lista (con pocas lecturas a la vez). */
  refreshStatuses: () => Promise<void>;
  boardOp: (path: string, op: 'fetch' | 'pull' | 'push') => Promise<void>;
  fetchAll: () => Promise<void>;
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
  branches: [],
  boardBusy: [],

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

  refreshStatuses: async () => {
    const queue = [...get().repos];
    const worker = async () => {
      for (let r = queue.shift(); r; r = queue.shift()) {
        const st = await api.status(r.path).catch(() => undefined);
        if (st) set((s) => ({ statuses: { ...s.statuses, [r.path]: st } }));
      }
    };
    await Promise.all([worker(), worker(), worker()]);
  },

  boardOp: async (path, op) => {
    if (get().boardBusy.includes(path) || get().boardBusy.includes('*')) return;
    set((s) => ({ boardBusy: [...s.boardBusy, path] }));
    const name = get().repos.find((r) => r.path === path)?.name ?? path;
    try {
      await (op === 'fetch' ? api.fetch(path) : op === 'pull' ? api.pull(path, false) : api.push(path));
      toast.success(`${name}: ${op === 'fetch' ? 'revisado' : op === 'pull' ? 'cambios traídos' : 'cambios subidos'}`);
    } catch (e) {
      report(e, `${name}: no se pudo completar`);
    } finally {
      set((s) => ({ boardBusy: s.boardBusy.filter((p) => p !== path) }));
      const st = await api.status(path).catch(() => undefined);
      if (st) set((s) => ({ statuses: { ...s.statuses, [path]: st } }));
      if (get().current === path) void get().refresh();
    }
  },

  fetchAll: async () => {
    if (get().boardBusy.length > 0) return;
    set({ boardBusy: ['*'] });
    const queue = [...get().repos];
    let failed = 0;
    const worker = async () => {
      for (let r = queue.shift(); r; r = queue.shift()) {
        try { await api.fetch(r.path); } catch { failed++; }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    set({ boardBusy: [] });
    await get().refreshStatuses();
    if (get().current) void get().refresh();
    if (failed) toast.error(`No se pudo revisar ${failed} repositorio(s): sin conexión o sin permisos.`);
    else toast.success('Todos los repositorios revisados');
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

  loadBranches: async () => {
    const { current } = get();
    if (!current) return;
    const branches = await guard(() => api.branches(current));
    if (branches && get().current === current) set({ branches });
  },

  switchTo: async (target) => {
    const { current, statuses } = get();
    const st = current ? statuses[current] : undefined;
    if (!current || !st) return false;
    if (!target.detach && target.name === st.branch) return true;
    if (st.state) {
      toast.error(`Hay un ${st.state} a medias: termínalo o cancélalo antes de cambiar de rama.`);
      return false;
    }
    const dirty = st.staged.length + st.unstaged.length + st.untracked.length + st.conflicts.length > 0;
    let autoStash = false;
    if (dirty) {
      const pick = await choose({
        title: `Cambiar a «${target.name}»`,
        description: 'Tienes cambios sin guardar en un commit. ¿Qué hacemos con ellos?',
        options: [
          { id: 'stash', label: 'Guardarlos en stash y cambiar' },
          { id: 'carry', label: 'Llevarlos conmigo', variant: 'primary' },
        ],
      });
      if (!pick) return false;
      autoStash = pick === 'stash';
    }
    const from = st.branch;
    const ok = await run(set, get, 'Cambiando de rama', (p) => api.switchBranch(p, target.name, { ...target, autoStash }),
      { title: `No se pudo cambiar a «${target.name}»` });
    if (!ok) return false;
    void get().loadBranches();
    const name = target.remote ? target.name.slice(target.name.indexOf('/') + 1) : target.name;
    toast.info(`Ahora estás en «${name}»`, from ? { action: { label: `Volver a «${from}»`, run: () => void get().switchTo({ name: from }) } } : undefined);
    // Si al irse de esta rama se guardaron sus cambios, se ofrece recuperarlos.
    const stashes = await api.stashList(current).catch(() => [] as StashEntry[]);
    const mine = stashes.find((x) => x.message.includes(`branchview: cambios en ${name}`));
    if (mine) toast.info(`Tenías cambios guardados en «${name}»`, { action: { label: 'Recuperarlos', run: () => void get().stashApply(mine.index, true) } });
    return true;
  },

  createBranch: async (name, from) => {
    const n = name ?? (await ask({ title: 'Nueva rama', label: from ? `Nombre de la rama (parte de ${from.slice(0, 7)})` : 'Nombre de la rama', placeholder: 'feature/mi-rama', confirmLabel: 'Crear y cambiar' }));
    if (!n) return;
    // Crear la rama desde donde estás conserva los cambios sin tocarlos: no hace falta preguntar.
    if (await run(set, get, 'Creando rama', (p) => api.createBranch(p, n, from ?? null, true), { title: 'No se pudo crear la rama' })) {
      toast.success(`Rama «${n}» creada`);
      void get().loadBranches();
    }
  },

  deleteBranch: async (name) => {
    const b = get().branches.find((x) => x.name === name);
    const ok = await confirm({
      title: `Eliminar la rama «${name}»`,
      description: b && b.ahead > 0 ? `Tiene ${b.ahead} commit(s) sin subir que pueden perderse si no están en otra rama.` : 'Se elimina la rama local; los commits que estén en otras ramas no se tocan.',
      confirmLabel: 'Eliminar rama',
      danger: true,
    });
    if (!ok) return;
    const path = get().current;
    if (!path) return;
    // Sin forzar primero: si git avisa de commits sin fusionar, se pide una confirmación aparte.
    try {
      await run2(set, get, 'Eliminando rama', () => api.deleteBranch(path, name, false));
    } catch (e) {
      if (/not fully merged/i.test(errorMessage(e))) {
        const force = await confirm({ title: 'Commits sin fusionar', description: `«${name}» tiene commits que no están en ninguna otra rama. Si la eliminas se perderán.`, confirmLabel: 'Eliminar de todos modos', danger: true });
        if (force) await run(set, get, 'Eliminando rama', (p) => api.deleteBranch(p, name, true));
      } else report(e, 'No se pudo eliminar la rama');
    }
    void get().loadBranches();
  },

  renameBranch: async () => {
    const cur = get().current ? get().statuses[get().current!]?.branch : null;
    if (!cur) return;
    const n = await ask({ title: `Renombrar «${cur}»`, label: 'Nuevo nombre', initial: cur, confirmLabel: 'Renombrar' });
    if (!n || n === cur) return;
    if (await run(set, get, 'Renombrando', (p) => api.renameBranch(p, cur, n), { title: 'No se pudo renombrar' })) void get().loadBranches();
  },

  createTag: async (target) => {
    const n = await ask({ title: 'Nueva etiqueta', label: `Nombre de la etiqueta (en ${target.slice(0, 7)})`, placeholder: 'v1.0.0', confirmLabel: 'Crear etiqueta' });
    if (n && (await run(set, get, 'Creando etiqueta', (p) => api.tagCreate(p, n, target), { title: 'No se pudo crear la etiqueta' }))) toast.success(`Etiqueta «${n}» creada`);
  },

  deleteTag: async (name) => {
    const ok = await confirm({ title: `Eliminar la etiqueta «${name}»`, description: 'Solo se borra la etiqueta local; los commits no se tocan.', confirmLabel: 'Eliminar etiqueta', danger: true });
    if (ok) await run(set, get, 'Eliminando etiqueta', (p) => api.tagDelete(p, name));
  },

  mergeBranch: async (name) => {
    const st = get().current ? get().statuses[get().current!] : undefined;
    if (!st?.branch) return;
    const ok = await confirm({ title: `Fusionar «${name}» en «${st.branch}»`, description: `Los commits de «${name}» se incorporan a «${st.branch}». Si hay conflictos, se te indicará cómo resolverlos.`, confirmLabel: 'Fusionar' });
    if (ok && (await run(set, get, 'Fusionando', (p) => api.merge(p, name), { title: `No se pudo fusionar «${name}»` }))) toast.success(`«${name}» fusionada en «${st.branch}»`);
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


/** Como `run`, pero deja que el error llegue al llamador (para reintentar con otras opciones). */
async function run2(set: Set, get: () => State, label: string, fn: () => Promise<unknown>): Promise<void> {
  if (get().busy) return;
  const path = get().current;
  set({ busy: label });
  try {
    await fn();
  } finally {
    set({ busy: null });
    if (get().current === path) await get().refresh();
  }
}
