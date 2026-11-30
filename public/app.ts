import type { Branch, CommitDetail, CommitFile, DiffKind, DiffResult, FileChange, GraphData, RepoEntry, RepoStatus, ScanResult, MergeResult, Stash } from '../src/types';

interface PatchState extends Partial<DiffResult> { loading?: boolean; error?: string }
interface DiffState extends PatchState { file: string; kind: DiffKind }
interface CommitView { hash: string; detail?: CommitDetail; error?: string; file?: CommitFile; patch: PatchState | null }
interface AppState {
  repos: RepoEntry[];
  current: string | null;
  status: RepoStatus | null;
  graph: GraphData | null;
  limit: number;
  view: 'graph' | 'diff' | 'commit';
  diff: DiffState | null;
  commit: CommitView | null;
  scrolls: Record<string, number>;
  branches: Branch[];
  stashes: Stash[];
  tab: 'changes' | 'branches' | 'stash';
  newBranch: string;
  stashMsg: string;
  stashUntracked: boolean;
  drafts: Record<string, string>;
  busy: boolean;
}
const state: AppState = { repos: [], current: null, status: null, graph: null, limit: 300, view: 'graph', diff: null, commit: null, scrolls: {}, drafts: {}, busy: false, branches: [], stashes: [], tab: 'changes', newBranch: '', stashMsg: '', stashUntracked: true };

function $<T extends HTMLElement = HTMLElement>(sel: string): T {
  const el = document.querySelector<T>(sel);
  if (!el) throw new Error('Falta el elemento ' + sel);
  return el;
}

const errMsg = (e: unknown): string => (e instanceof Error ? e.message : String(e));

function cur(): string {
  if (!state.current) throw new Error('No hay repo seleccionado');
  return state.current;
}

type Attrs = Record<string, unknown> | null;
type Kid = Node | string | number | null | undefined | false | Kid[];

function append(el: Element, k: Kid): void {
  if (k == null || k === false) return;
  if (Array.isArray(k)) { for (const x of k) append(el, x); return; }
  el.append(typeof k === 'object' ? k : document.createTextNode(String(k)));
}

// Crea elementos sin innerHTML: nombres de archivos y mensajes de commit nunca se interpretan como HTML.
function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs?: Attrs, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = String(v);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v as EventListener);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  append(el, kids);
  return el;
}

interface ApiOptions { method?: string; body?: object | null }

async function api<T = Record<string, never>>(url: string, opts: ApiOptions = {}): Promise<T> {
  const method = opts.method ?? 'GET';
  const init: RequestInit = { method, headers: {} };
  if (method !== 'GET') {
    init.headers = { 'X-Requested-With': 'branchview', 'Content-Type': 'application/json' };
    init.body = JSON.stringify(opts.body ?? {});
  }
  const r = await fetch(url, init);
  const data = (await r.json().catch(() => ({}))) as { error?: string };
  if (r.status === 404 && data.error === 'No encontrado') throw new Error('El servidor no reconoce esta acción: probablemente corre una versión anterior. Reinícialo (Ctrl+C y npm start).');
  if (!r.ok) throw new Error(data.error || `Error ${r.status}`);
  return data as T;
}
const qs = (o: Record<string, string | number>): string =>
  new URLSearchParams(Object.entries(o).map(([k, v]) => [k, String(v)])).toString();

// ---------- Sidebar ----------
async function loadRepos(): Promise<void> {
  const { repos } = await api<{ repos: RepoEntry[] }>('/api/repos');
  state.repos = repos;
  renderSidebar();
  if (!state.current && repos.length) {
    let last: string | null = null;
    try { last = localStorage.getItem('bv.last'); } catch { /* sin localStorage */ }
    void selectRepo((repos.find((r) => r.path === last) ?? repos[0]!).path);
  } else if (state.current && !repos.some((r) => r.path === state.current)) {
    state.current = null;
    $('#main').replaceChildren(h('div', { class: 'empty' }, 'Agrega un repo con ＋ para empezar.'));
  }
}

function renderSidebar(): void {
  const ul = $('#repo-list');
  ul.replaceChildren(...state.repos.map((r) => {
    const sub = 'error' in r
      ? h('span', { class: 'ind err' }, '⚠ ', r.error.split('\n')[0])
      : [
          h('span', { class: 'branch mono', title: r.branch }, r.branch || '—'),
          r.changes ? h('span', { class: 'ind dirty', title: 'Cambios sin commit' }, `● ${r.changes}`) : null,
          r.ahead ? h('span', { class: 'ind up', title: 'Commits sin subir' }, `↑${r.ahead}`) : null,
          r.behind ? h('span', { class: 'ind down', title: 'Commits por bajar' }, `↓${r.behind}`) : null,
        ];
    return h('li', { class: r.path === state.current ? 'active' : '', title: r.path, onclick: () => void selectRepo(r.path) },
      h('div', { class: 'r-name' }, r.name),
      h('div', { class: 'r-sub' }, sub),
      h('button', { class: 'r-x', title: 'Quitar de la lista (no borra nada)', onclick: (e: Event) => { e.stopPropagation(); void removeRepo(r); } }, '×'));
  }));
}

async function removeRepo(r: RepoEntry): Promise<void> {
  if (!confirm(`¿Quitar "${r.name}" de la lista?\nNo se borra nada en disco.`)) return;
  await api('/api/repos', { method: 'DELETE', body: { path: r.path } });
  if (state.current === r.path) state.current = null;
  await loadRepos();
}

// ---------- Repo ----------
async function selectRepo(p: string): Promise<void> {
  state.current = p; state.limit = 300; state.view = 'graph'; state.diff = null; state.commit = null; state.scrolls = {}; state.tab = 'changes';
  try { localStorage.setItem('bv.last', p); } catch { /* sin localStorage */ }
  renderSidebar();
  await loadRepo();
}

async function loadRepo(): Promise<void> {
  const p = state.current;
  if (!p) return;
  try {
    const [status, graph, br, st] = await Promise.all([
      api<RepoStatus>('/api/status?' + qs({ path: p })),
      api<GraphData>('/api/graph?' + qs({ path: p, limit: state.limit })),
      api<{ branches: Branch[] }>('/api/branches?' + qs({ path: p })).catch(() => ({ branches: [] as Branch[] })),
      api<{ stashes: Stash[] }>('/api/stashes?' + qs({ path: p })).catch(() => ({ stashes: [] as Stash[] })),
    ]);
    if (state.current !== p) return;
    state.status = status; state.graph = graph; state.branches = br.branches; state.stashes = st.stashes;
    renderMain();
  } catch (e) {
    $('#main').replaceChildren(h('div', { class: 'empty' }, '⚠ ' + errMsg(e)));
  }
}

async function refreshAll(): Promise<void> {
  await loadRepos();
  await loadRepo();
}

function renderMain(): void {
  const s = state.status, g = state.graph;
  if (!s || !g) return;
  const repo = state.repos.find((r) => r.path === state.current);
  const head = h('div', { class: 'head' },
    h('h2', null, repo ? repo.name : ''),
    h('span', { class: 'pill mono' }, '⎇ ', s.branch),
    s.hasUpstream
      ? h('span', { class: 'path mono' }, '→ ', s.upstream)
      : h('span', { class: 'pill up' }, 'sin upstream'),
    s.ahead ? h('span', { class: 'pill up', title: 'Commits sin subir (push)' }, `↑ ${s.ahead} por subir`) : null,
    s.behind ? h('span', { class: 'pill down', title: 'Commits por bajar (pull)' }, `↓ ${s.behind} por bajar`) : null,
    h('span', { class: 'path' }, state.current),
    h('span', { class: 'spacer' }),
    h('button', { id: 'btn-fetch', onclick: () => void doFetch(), title: 'git fetch --all --prune: actualiza lo que sabemos del remoto' }, 'Fetch'),
    h('button', { onclick: () => void act('Pull', 'pull', null, 'Pull…'), disabled: !s.hasUpstream, title: s.hasUpstream ? 'git pull --ff-only: solo avanza si no hay divergencia' : 'La rama no tiene upstream' }, s.behind ? `Pull ↓${s.behind}` : 'Pull'),
    h('button', { onclick: () => void act('Push', 'push', null, 'Push…'), disabled: s.hasUpstream && !s.ahead, title: s.hasUpstream ? 'git push' : 'Publica la rama y configura su upstream' }, s.ahead ? `Push ↑${s.ahead}` : 'Push'),
    h('button', { onclick: () => void refreshAll(), title: 'Releer estado local' }, '⟳'));

  const center = state.view === 'commit' && state.commit ? renderCommit(state.commit)
    : state.view === 'diff' && state.diff ? renderDiff(state.diff) : renderGraph(g);
  const body = h('div', { class: 'body' }, center, renderPanel(s));
  // Conserva la posición de scroll de las listas al volver a pintar (refrescos, cambio de vista).
  for (const sel of KEEP_SCROLL) { const old = document.querySelector(sel); if (old) state.scrolls[sel] = old.scrollTop; }
  const banner = mergeBanner(s);
  $('#main').replaceChildren(head, ...(banner ? [banner] : []), body);
  for (const sel of KEEP_SCROLL) { const el = document.querySelector(sel); if (el) el.scrollTop = state.scrolls[sel] ?? 0; }
}
const KEEP_SCROLL = ['.graph-scroll', '.cfiles', '.changes'];

async function doFetch(): Promise<void> {
  const b = $<HTMLButtonElement>('#btn-fetch');
  b.disabled = true; b.textContent = 'Fetch…';
  try { await api('/api/fetch', { method: 'POST', body: { path: cur() } }); }
  catch (e) { alert('Fetch falló:\n' + errMsg(e)); }
  await refreshAll();
}

// Ejecuta una acción de escritura sobre el repo actual, muestra el error si falla y refresca.
async function act<T extends object = object>(label: string, action: string, body: object | null, busyText?: string): Promise<T | undefined> {
  if (state.busy) return undefined;
  state.busy = true;
  let result: T | undefined;
  const b = document.activeElement;
  if (busyText && b instanceof HTMLButtonElement) { b.disabled = true; b.textContent = busyText; }
  try { result = await api<T>('/api/' + action, { method: 'POST', body: { path: cur(), ...body } }); }
  catch (e) { alert(`${label} falló:\n${errMsg(e)}`); }
  state.busy = false;
  await refreshAll();
  return result;
}

// ---------- Cambios ----------
const STATUS_LABEL: Record<string, string> = { M: 'modificado', A: 'agregado', D: 'eliminado', R: 'renombrado', C: 'copiado', T: 'tipo cambiado', U: 'conflicto', '?': 'sin seguimiento' };

interface HeadBtn { label: string; title: string; fn: () => void }

function section(title: string, files: FileChange[], kind: DiffKind, headBtn?: HeadBtn): HTMLElement | null {
  if (!files.length) return null;
  const staged = kind === 'staged';
  return h('div', { class: 'sec' },
    h('h4', null, h('span', null, title),
      h('span', { class: 'sec-r' },
        headBtn ? h('button', { class: 'mini', onclick: headBtn.fn, title: headBtn.title }, headBtn.label) : null,
        files.length)),
    files.map((f) => {
      const i = f.file.lastIndexOf('/');
      const dir = i >= 0 ? f.file.slice(0, i + 1) : '';
      const name = i >= 0 ? f.file.slice(i + 1) : f.file;
      const st = f.status === '?' ? 'q' : f.status;
      const paths = f.orig ? [f.file, f.orig] : [f.file]; // en renombrados, también el nombre anterior
      return h('div', { class: 'file', title: `${f.file} — ${STATUS_LABEL[f.status] || f.status}`, onclick: () => void openDiff(f.file, kind) },
        h('span', { class: 'st ' + st }, f.status),
        h('span', { class: 'fn' }, h('span', { class: 'dir' }, dir), name),
        h('button', {
          class: 'mini fbtn', title: staged ? 'Quitar de preparados' : 'Preparar (stage)',
          onclick: (e: Event) => { e.stopPropagation(); void act(staged ? 'Unstage' : 'Stage', staged ? 'unstage' : 'stage', { files: paths }); },
        }, staged ? '−' : '+'));
    }));
}

function commitBox(s: RepoStatus): HTMLElement {
  const n = s.staged.length;
  const key = cur();
  if (s.merging && state.drafts[key] === undefined && s.mergeMessage) state.drafts[key] = s.mergeMessage;
  const ta = h('textarea', {
    id: 'commit-msg', rows: 3, placeholder: 'Mensaje del commit (Ctrl+Enter para confirmar)',
    oninput: (e: Event) => { state.drafts[key] = (e.target as HTMLTextAreaElement).value; },
    onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void doCommit(); } },
  });
  ta.value = state.drafts[key] ?? '';
  return h('div', { class: 'commit' }, ta,
    h('button', { class: 'primary', disabled: n === 0 && !s.merging, onclick: () => void doCommit(), title: s.merging ? 'Terminar el merge con este commit' : n ? 'Commit de los archivos preparados' : 'Prepara archivos con +' },
      s.merging ? 'Commit del merge' : n ? `Commit (${n})` : 'Commit'));
}

async function doCommit(): Promise<void> {
  const key = cur();
  const msg = (state.drafts[key] ?? '').trim();
  if (!msg) { alert('Escribe un mensaje para el commit.'); return; }
  if (state.busy) return;
  state.busy = true;
  try {
    await api('/api/commit', { method: 'POST', body: { path: key, message: msg } });
    delete state.drafts[key];
  } catch (e) { alert('Commit falló:\n' + errMsg(e)); }
  state.busy = false;
  await refreshAll();
}

function changesTab(s: RepoStatus): Kid[] {
  const total = s.staged.length + s.unstaged.length + s.untracked.length + s.conflicts.length;
  const files = (list: FileChange[]): string[] => list.flatMap((f) => (f.orig ? [f.file, f.orig] : [f.file]));
  const stageBtn = (list: FileChange[]): HeadBtn => ({ label: 'Preparar todo', title: 'Stage de todos los de esta sección', fn: () => void act('Stage', 'stage', { files: files(list) }) });
  return [
    commitBox(s),
    total === 0 ? h('div', { class: 'clean' }, '✓ Sin cambios pendientes') : null,
    section('Conflictos', s.conflicts, 'unstaged', { label: 'Marcar resueltos', title: 'git add de los archivos en conflicto', fn: () => void act('Stage', 'stage', { files: files(s.conflicts) }) }),
    section('Preparados (staged)', s.staged, 'staged', { label: 'Quitar todo', title: 'Sacar todo de preparados', fn: () => void act('Unstage', 'unstage', { all: true }) }),
    section('Cambios', s.unstaged, 'unstaged', stageBtn(s.unstaged)),
    section('Sin seguimiento', s.untracked, 'untracked', stageBtn(s.untracked)),
  ];
}

function renderPanel(s: RepoStatus): HTMLElement {
  const total = s.staged.length + s.unstaged.length + s.untracked.length + s.conflicts.length;
  const tab = (id: AppState['tab'], label: string): HTMLElement =>
    h('button', { class: 'tab' + (state.tab === id ? ' on' : ''), onclick: () => { state.tab = id; state.scrolls['.changes'] = 0; renderMain(); } }, label);
  const content = state.tab === 'branches' ? branchesTab(s) : state.tab === 'stash' ? stashTab(s) : changesTab(s);
  return h('div', { class: 'changes' },
    h('div', { class: 'tabs' },
      tab('changes', total ? `Cambios (${total})` : 'Cambios'),
      tab('branches', `Ramas (${state.branches.filter((b) => b.kind === 'local').length})`),
      tab('stash', state.stashes.length ? `Stash (${state.stashes.length})` : 'Stash')),
    content);
}

// ---------- Merge ----------
function mergeBanner(s: RepoStatus): HTMLElement | null {
  if (!s.merging) return null;
  const n = s.conflicts.length;
  return h('div', { class: 'banner' },
    h('span', null, n
      ? `⚠ Merge en curso: ${n} archivo(s) con conflicto. Resuélvelos en tu editor, márcalos como resueltos (+) y haz commit.`
      : 'Merge en curso sin conflictos pendientes: haz commit para terminarlo.'),
    h('button', {
      onclick: () => { if (confirm('¿Abortar el merge? Se descartan los cambios que trajo.')) void act('Abortar merge', 'merge-abort', null); },
    }, 'Abortar merge'));
}

// ---------- Ramas ----------
async function mergeInto(b: Branch, s: RepoStatus): Promise<void> {
  if (!confirm(`¿Fusionar "${b.name}" en "${s.branch}"?`)) return;
  const r = await act<MergeResult>('Merge', 'merge', { name: b.name });
  if (r?.conflicts) alert('El merge tiene conflictos.\nResuélvelos, márcalos como resueltos y haz commit (o aborta el merge).');
}

async function deleteBranch(b: Branch): Promise<void> {
  if (!confirm(`¿Eliminar la rama local "${b.name}"?`)) return;
  const call = (force: boolean): Promise<unknown> => api('/api/branch-delete', { method: 'POST', body: { path: cur(), name: b.name, force } });
  try { await call(false); }
  catch (e) {
    if (/not fully merged/.test(errMsg(e))) {
      if (confirm(`"${b.name}" tiene commits que no están en ninguna otra rama.\n¿Eliminarla de todos modos? Esos commits se perderán.`)) {
        try { await call(true); } catch (e2) { alert('Eliminar falló:\n' + errMsg(e2)); }
      }
    } else alert('Eliminar falló:\n' + errMsg(e));
  }
  await refreshAll();
}

function branchRow(b: Branch, s: RepoStatus): HTMLElement {
  return h('div', { class: 'brow' + (b.current ? ' cur' : ''), title: `${b.name}\n${b.hash} ${b.subject}` },
    h('div', { class: 'bmain' },
      h('span', { class: 'bname mono' }, (b.current ? '● ' : '') + b.name),
      b.ahead ? h('span', { class: 'ind up', title: 'Commits sin subir' }, `↑${b.ahead}`) : null,
      b.behind ? h('span', { class: 'ind down', title: 'Commits por bajar' }, `↓${b.behind}`) : null,
      b.gone ? h('span', { class: 'ind err', title: 'Su rama remota ya no existe' }, 'sin remoto') : null),
    h('div', { class: 'bsub' }, b.subject),
    b.current ? null : h('div', { class: 'bact' },
      h('button', { class: 'mini', onclick: () => void act('Cambiar de rama', 'branch-switch', { name: b.name }), title: b.kind === 'remote' ? 'Crea una rama local que siga a esta' : 'git switch' }, 'Cambiar'),
      h('button', { class: 'mini', onclick: () => void mergeInto(b, s), disabled: s.merging, title: `Fusionar ${b.name} en ${s.branch}` }, 'Fusionar'),
      b.kind === 'local' ? h('button', { class: 'mini', onclick: () => void deleteBranch(b), title: 'Eliminar rama local' }, '×') : null));
}

function branchesTab(s: RepoStatus): HTMLElement {
  const locals = state.branches.filter((b) => b.kind === 'local');
  const have = new Set(locals.map((b) => b.name));
  const remotes = state.branches.filter((b) => b.kind === 'remote' && !have.has(b.name.slice(b.name.indexOf('/') + 1)));
  const create = async (): Promise<void> => {
    const name = state.newBranch.trim();
    if (!name) return;
    if (await act('Crear rama', 'branch-create', { name }) !== undefined) state.newBranch = '';
    renderMain();
  };
  const input = h('input', {
    type: 'text', placeholder: 'Nueva rama desde ' + (s.branch ?? 'HEAD'), autocomplete: 'off',
    oninput: (e: Event) => { state.newBranch = (e.target as HTMLInputElement).value; },
    onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') void create(); },
  });
  input.value = state.newBranch;
  return h('div', { class: 'tabbody' },
    h('div', { class: 'inline' }, input, h('button', { class: 'primary', onclick: () => void create() }, 'Crear')),
    h('div', { class: 'sec' }, h('h4', null, h('span', null, 'Locales'), h('span', null, locals.length))),
    locals.length ? locals.map((b) => branchRow(b, s)) : h('div', { class: 'clean' }, 'Sin ramas todavía'),
    remotes.length ? [h('div', { class: 'sec' }, h('h4', null, h('span', null, 'Remotas sin rama local'), h('span', null, remotes.length))), remotes.map((b) => branchRow(b, s))] : null);
}

// ---------- Stash ----------
function stashTab(s: RepoStatus): HTMLElement {
  const tracked = s.staged.length + s.unstaged.length;
  const can = !s.conflicts.length && (tracked > 0 || (state.stashUntracked && s.untracked.length > 0));
  const input = h('input', {
    type: 'text', placeholder: 'Mensaje (opcional)', autocomplete: 'off',
    oninput: (e: Event) => { state.stashMsg = (e.target as HTMLInputElement).value; },
  });
  input.value = state.stashMsg;
  const save = async (): Promise<void> => {
    if (await act('Guardar en stash', 'stash-push', { message: state.stashMsg, untracked: state.stashUntracked }) !== undefined) state.stashMsg = '';
    renderMain();
  };
  const chk = h('input', { type: 'checkbox', checked: state.stashUntracked, onchange: (e: Event) => { state.stashUntracked = (e.target as HTMLInputElement).checked; renderMain(); } });
  return h('div', { class: 'tabbody' },
    h('div', { class: 'inline' }, input, h('button', { class: 'primary', disabled: !can, onclick: () => void save(), title: can ? 'git stash push' : 'No hay cambios para guardar' }, 'Guardar')),
    h('label', { class: 'chk' }, chk, ' Incluir archivos sin seguimiento'),
    h('div', { class: 'sec' }, h('h4', null, h('span', null, 'Guardados'),
      h('span', { class: 'sec-r' },
        state.stashes.length ? h('button', {
          class: 'mini', title: 'Elimina todos los stash (no se puede deshacer)',
          onclick: () => { if (confirm(`¿Vaciar el stash?\nSe eliminarán ${state.stashes.length} stash y no se podrán recuperar.`)) void act('Vaciar stash', 'stash-clear', null); },
        }, 'Vaciar') : null,
        state.stashes.length))),
    state.stashes.length ? state.stashes.map((x) => h('div', { class: 'brow', title: 'Clic para ver qué contiene' },
      h('div', { class: 'bmain clickable', onclick: () => void openCommit(x.hash) }, h('span', { class: 'bname' }, x.message)),
      h('div', { class: 'bsub' }, ago(x.time)),
      h('div', { class: 'bact' },
        h('button', { class: 'mini', onclick: () => void act('Aplicar stash', 'stash-apply', { hash: x.hash }), title: 'Aplica los cambios y conserva el stash' }, 'Aplicar'),
        h('button', { class: 'mini', onclick: () => void act('Pop del stash', 'stash-pop', { hash: x.hash }), title: 'Aplica los cambios y elimina el stash' }, 'Pop'),
        h('button', { class: 'mini', onclick: () => { if (confirm('¿Eliminar este stash? No se puede deshacer.')) void act('Eliminar stash', 'stash-drop', { hash: x.hash }); }, title: 'Eliminar' }, '×'))))
      : h('div', { class: 'clean' }, 'No hay nada guardado'));
}

async function openDiff(file: string, kind: DiffKind): Promise<void> {
  state.view = 'diff'; state.diff = { file, kind, loading: true };
  renderMain();
  try {
    const d = await api<DiffResult>('/api/diff?' + qs({ path: cur(), file, kind }));
    state.diff = { file, kind, ...d };
  } catch (e) { state.diff = { file, kind, error: errMsg(e) }; }
  if (state.view === 'diff') renderMain();
}

function diffBody(p: PatchState, extra = ''): HTMLElement {
  const lines = p.loading ? ['Cargando…'] : p.error ? ['⚠ ' + p.error] : (p.diff || '(sin diferencias que mostrar)').split('\n');
  const cls = (l: string): string => l.startsWith('+++') || l.startsWith('---') || l.startsWith('diff ') || l.startsWith('index ') ? 'meta'
    : l.startsWith('@@') ? 'hunk' : l.startsWith('+') ? 'add' : l.startsWith('-') ? 'del' : '';
  return h('div', { class: ('diff mono ' + extra).trim() }, lines.map((l) => h('div', { class: cls(l) }, l || ' ')));
}

function renderDiff(d: DiffState): HTMLElement {
  return h('div', { class: 'graph-wrap' },
    h('div', { class: 'diff-head' },
      h('button', { onclick: () => { state.view = 'graph'; state.diff = null; renderMain(); } }, '← Grafo'),
      h('strong', { class: 'mono' }, d.file),
      h('span', { class: 'pill' }, d.kind === 'staged' ? 'preparado' : d.kind === 'untracked' ? 'nuevo' : 'cambios'),
      d.truncated ? h('span', { class: 'pill up' }, 'recortado') : null),
    diffBody(d));
}

// ---------- Detalle de commit ----------
function backToGraph(): void { state.view = 'graph'; state.diff = null; state.commit = null; renderMain(); }

async function openCommit(hash: string): Promise<void> {
  const c: CommitView = { hash, patch: null };
  state.commit = c; state.view = 'commit'; state.scrolls['.cfiles'] = 0;
  renderMain();
  try { c.detail = await api<CommitDetail>('/api/commit-detail?' + qs({ path: cur(), hash })); }
  catch (e) { c.error = errMsg(e); }
  if (state.commit !== c) return;
  renderMain();
  const first = c.detail?.files[0];
  if (first) void openCommitFile(c, first);
}

async function openCommitFile(c: CommitView, f: CommitFile): Promise<void> {
  c.file = f; c.patch = { loading: true };
  if (state.commit === c) renderMain();
  try {
    const q: Record<string, string> = { path: cur(), hash: c.hash, file: f.file };
    if (f.orig) q.orig = f.orig;
    c.patch = await api<DiffResult>('/api/commit-diff?' + qs(q));
  } catch (e) { c.patch = { error: errMsg(e) }; }
  if (state.commit === c && c.file === f) renderMain();
}

function renderCommit(c: CommitView): HTMLElement {
  const d = c.detail;
  const back = h('button', { onclick: backToGraph, title: 'Volver al grafo (Esc)' }, '← Grafo');
  if (!d) {
    return h('div', { class: 'graph-wrap' },
      h('div', { class: 'diff-head' }, back, h('strong', { class: 'mono' }, c.hash.slice(0, 7))),
      h('div', { class: 'clean' }, c.error ? '⚠ ' + c.error : 'Cargando…'));
  }
  const nl = d.message.indexOf('\n');
  const subject = nl >= 0 ? d.message.slice(0, nl) : d.message;
  const body = nl >= 0 ? d.message.slice(nl + 1).trim() : '';
  const info = h('div', { class: 'cinfo' },
    h('div', { class: 'csub' }, subject || '(sin mensaje)'),
    body ? h('div', { class: 'cbody' }, body) : null,
    h('div', { class: 'cmeta' },
      h('span', null, d.author, d.email ? ` <${d.email}>` : ''),
      h('span', null, ago(d.time)),
      h('span', { class: 'mono', title: d.hash }, d.hash.slice(0, 7)),
      d.parents.length ? h('span', null, d.parents.length > 1 ? 'padres ' : 'padre ', h('span', { class: 'mono' }, d.parents.map((p) => p.slice(0, 7)).join(' + '))) : h('span', null, 'commit inicial')));
  const files = h('div', { class: 'cfiles' },
    h('div', { class: 'sec' }, h('h4', null, h('span', null, d.parents.length > 1 ? 'Archivos (frente al primer padre)' : 'Archivos modificados'), h('span', null, d.files.length + (d.filesTruncated ? '+' : '')))),
    d.files.length === 0 ? h('div', { class: 'clean' }, 'Sin cambios en archivos') : null,
    d.files.map((f) => {
      const i = f.file.lastIndexOf('/');
      return h('div', { class: 'file' + (c.file === f ? ' sel' : ''), title: `${f.file} — ${STATUS_LABEL[f.status] || f.status}`, onclick: () => void openCommitFile(c, f) },
        h('span', { class: 'st ' + f.status }, f.status),
        h('span', { class: 'fn' }, h('span', { class: 'dir' }, i >= 0 ? f.file.slice(0, i + 1) : ''), i >= 0 ? f.file.slice(i + 1) : f.file,
          f.orig ? h('span', { class: 'dir' }, ` ← ${f.orig}`) : null));
    }));
  return h('div', { class: 'graph-wrap' },
    h('div', { class: 'diff-head' }, back, h('strong', { class: 'mono' }, d.hash.slice(0, 7)),
      d.parents.length > 1 ? h('span', { class: 'pill' }, 'merge') : null,
      c.patch?.truncated ? h('span', { class: 'pill up' }, 'diff recortado') : null),
    info, files,
    c.patch ? diffBody(c.patch) : h('div', { class: 'clean' }, d.files.length ? 'Selecciona un archivo para ver su diff' : ''));
}

// ---------- Grafo ----------
const LANE = 16, ROW = 28, PAD = 14;
const COLORS = ['#3b82f6', '#ef4444', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#14b8a6', '#f97316'];
const SVG_NS = 'http://www.w3.org/2000/svg';
function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
  return el;
}

function ago(ms: number): string {
  const d = new Date(ms);
  return d.toLocaleDateString('es', { day: '2-digit', month: 'short', year: 'numeric' }) + ' ' +
    d.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
}

function renderGraph(g: GraphData): HTMLElement {
  const width = PAD * 2 + Math.max(g.maxCols, 2) * LANE;
  const x = (i: number): number => PAD + i * LANE;
  const root = svg('svg', { width, height: Math.max(g.rows.length, 1) * ROW });
  const edgeLayer = svg('g', { fill: 'none', 'stroke-width': 2, 'stroke-linecap': 'round' });
  const nodeLayer = svg('g', {});
  root.append(edgeLayer, nodeLayer);

  g.rows.forEach((r, n) => {
    const y0 = n * ROW, ym = y0 + ROW / 2, yb = y0 + ROW;
    for (const e of r.edges) {
      let d: string;
      if (e.t === 'pass') d = `M${x(e.from)} ${y0}V${yb}`;
      else if (e.t === 'in') d = e.from === e.to ? `M${x(e.from)} ${y0}V${ym}` : `M${x(e.from)} ${y0}C${x(e.from)} ${ym} ${x(e.to)} ${y0} ${x(e.to)} ${ym}`;
      else d = e.from === e.to ? `M${x(e.from)} ${ym}V${yb}` : `M${x(e.from)} ${ym}C${x(e.from)} ${yb} ${x(e.to)} ${ym} ${x(e.to)} ${yb}`;
      edgeLayer.append(svg('path', { d, stroke: COLORS[e.color % COLORS.length]! }));
    }
    const c = COLORS[r.color % COLORS.length]!, cx = x(r.col);
    if (r.state === 'unpushed') {
      nodeLayer.append(svg('circle', { cx, cy: ym, r: 8, fill: 'none', stroke: '#f59e0b', 'stroke-width': 2 }));
      nodeLayer.append(svg('circle', { cx, cy: ym, r: 4.5, fill: c }));
    } else if (r.state === 'unpulled') {
      nodeLayer.append(svg('circle', { cx, cy: ym, r: 5, fill: 'var(--bg)', stroke: c, 'stroke-width': 2, 'stroke-dasharray': '3 2' }));
    } else {
      nodeLayer.append(svg('circle', { cx, cy: ym, r: 4.5, fill: c }));
    }
    if (r.parents.length > 1) nodeLayer.append(svg('circle', { cx, cy: ym, r: 1.8, fill: 'var(--bg)' }));
  });

  const rows = h('div', { class: 'rows' }, g.rows.map((r) => h('div', { class: 'crow ' + r.state, title: r.hash, onclick: () => void openCommit(r.hash) },
    r.refs.map((f) => h('span', { class: 'badge ' + (f.type === 'branch' ? (f.current ? 'cur' : 'branch') : f.type === 'head' ? 'cur' : f.type) }, f.type === 'tag' ? '🏷 ' + f.name : f.name)),
    h('span', { class: 'subj' }, r.subject),
    h('span', { class: 'meta' }, h('span', null, r.author), h('span', null, ago(r.time)), h('span', { class: 'mono' }, r.hash.slice(0, 7))))));

  const hasRemote = g.remotes.length > 0;
  const legend = h('div', { class: 'legend' },
    h('span', null, '◉ ', h('b', null, 'Anillo naranja'), ' = commit local sin subir', hasRemote ? ` (${g.counts.unpushed})` : ''),
    h('span', null, '◌ ', h('b', null, 'Punteado azul'), ' = en el remoto, aún no en local', hasRemote ? ` (${g.counts.unpulled})` : ''),
    h('span', null, '● Sincronizado'),
    hasRemote ? null : h('span', { class: 'ind up' }, 'Este repo no tiene remoto configurado'));

  return h('div', { class: 'graph-wrap' }, legend,
    h('div', { class: 'graph-scroll' }, root, rows),
    g.hasMore ? h('button', { class: 'more', onclick: () => { state.limit += 500; void loadRepo(); } }, 'Cargar más commits') : null);
}

// ---------- Agregar repos ----------
const dlg = $<HTMLDialogElement>('#dlg-add');
function msg(t: string, err = false): void { const m = $('#add-msg'); m.textContent = t; m.className = 'msg' + (err ? ' err' : ''); }

$('#btn-add').onclick = () => { $('#scan-list').replaceChildren(); $('#add-selected').hidden = true; msg(''); dlg.showModal(); $('#add-path').focus(); };
$('#btn-refresh-all').onclick = () => void refreshAll();

$('#add-direct').onclick = async () => {
  try {
    const { added } = await api<{ added: string[] }>('/api/repos', { method: 'POST', body: { path: $<HTMLInputElement>('#add-path').value } });
    dlg.close(); state.current = added[0] ?? state.current;
    await refreshAll();
  } catch (e) { msg(errMsg(e), true); }
};

$('#add-scan').onclick = async () => {
  msg('Buscando…');
  try {
    const { found } = await api<{ found: ScanResult[] }>('/api/scan', { method: 'POST', body: { path: $<HTMLInputElement>('#add-path').value } });
    msg(found.length ? `${found.length} repo(s) encontrados` : 'No se encontraron repos');
    $('#scan-list').replaceChildren(...found.map((f) => h('li', null,
      h('label', null, h('input', { type: 'checkbox', value: f.path, checked: !f.added, disabled: f.added }),
        h('b', null, f.name), h('span', { class: 'path mono' }, f.path, f.added ? ' (ya agregado)' : '')))));
    $('#add-selected').hidden = !found.some((f) => !f.added);
  } catch (e) { msg(errMsg(e), true); }
};

$('#add-selected').onclick = async () => {
  const paths = [...document.querySelectorAll<HTMLInputElement>('#scan-list input:checked')].map((i) => i.value);
  if (!paths.length) return msg('Selecciona al menos uno', true);
  try {
    const { added } = await api<{ added: string[] }>('/api/repos', { method: 'POST', body: { paths } });
    dlg.close(); if (!state.current) state.current = added[0] ?? null;
    await refreshAll();
  } catch (e) { msg(errMsg(e), true); }
};

$('#add-path').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#add-scan').click(); } });
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || dlg.open || state.view === 'graph') return;
  if (state.view === 'commit') backToGraph(); else { state.view = 'graph'; state.diff = null; renderMain(); }
});
window.addEventListener('focus', () => { if (state.repos.length) refreshAll().catch(() => {}); });

loadRepos().catch((e: unknown) => $('#main').replaceChildren(h('div', { class: 'empty' }, '⚠ ' + errMsg(e))));
