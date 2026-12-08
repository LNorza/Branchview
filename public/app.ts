import type { Branch, CommitDetail, CommitFile, DiffKind, DiffResult, FileChange, GraphData, RepoEntry, RepoStatus, ScanResult, MergeResult, RebaseResult, EnvContent, EnvFile, RepoSummary, RunInfo, RunLine, RunLog, SearchHit, Settings, Stash, UpdateInfo } from '../src/types';

interface PatchState extends Partial<DiffResult> { loading?: boolean; error?: string }
interface DiffState extends PatchState { file: string; kind: DiffKind }
interface SearchView { q: string; hits?: SearchHit[]; loading?: boolean; error?: string }
interface CommitView { from: 'graph' | 'search'; hash: string; detail?: CommitDetail; error?: string; file?: CommitFile; patch: PatchState | null }
interface EnvEdit { file: string; original: string; content: string; ignored: boolean; loading?: boolean; error?: string }
interface RunState {
  path: string; el: HTMLElement; since: number; info: RunInfo | null; cmd: string | null; stick: boolean; scroll: number;
  filter: string;
  filterEl: HTMLInputElement;
}
interface AppState {
  repos: RepoEntry[];
  current: string | null;
  status: RepoStatus | null;
  graph: GraphData | null;
  limit: number;
  view: 'graph' | 'diff' | 'commit' | 'search' | 'env' | 'run';
  diff: DiffState | null;
  commit: CommitView | null;
  scrolls: Record<string, number>;
  branches: Branch[];
  stashes: Stash[];
  tab: 'changes' | 'branches' | 'stash' | 'env' | 'run';
  run: RunState | null;
  envFiles: EnvFile[] | null;
  env: EnvEdit | null;
  newEnv: string;
  newBranch: string;
  stashMsg: string;
  stashUntracked: boolean;
  board: boolean;
  boardOnlyPending: boolean;
  boardBusy: string[];
  search: SearchView | null;
  searchText: string;
  repoFilter: string;
  auto: boolean;
  drafts: Record<string, string>;
  busy: boolean;
}
const state: AppState = { repos: [], current: null, status: null, graph: null, limit: 300, view: 'graph', diff: null, commit: null, scrolls: {}, drafts: {}, busy: false, branches: [], stashes: [], tab: 'changes', run: null, envFiles: null, env: null, newEnv: '', newBranch: '', stashMsg: '', stashUntracked: true,
  board: false, boardOnlyPending: false, boardBusy: [], search: null, searchText: '', repoFilter: '', auto: true };

function $<T extends HTMLElement = HTMLElement>(sel: string): T {
  const el = document.querySelector<T>(sel);
  if (!el) throw new Error('Falta el elemento ' + sel);
  return el;
}

const errMsg = (e: unknown): string => (e instanceof Error ? e.message : String(e));
/** Explicación en lenguaje claro que el servidor adjunta a los errores de git que reconoce. */
const hintOf = (e: unknown): string | null => (e instanceof Error && 'hint' in e && typeof e.hint === 'string' ? e.hint : null);

// Mensajes y errores en un diálogo propio en lugar de alert(): el texto se puede seleccionar, copiar y desplazar
// (la salida de un hook con pruebas puede tener cientos de líneas). La primera línea es el título.
const msgDlg = $<HTMLDialogElement>('#dlg-msg');
const msgBody = $<HTMLPreElement>('#msg-body');
function showMsg(text: string, hint: string | null = null): void {
  // eslint-disable-next-line no-control-regex
  const clean = text.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '');
  const nl = clean.indexOf('\n');
  const title = nl < 0 ? clean : clean.slice(0, nl);
  const body = nl < 0 ? '' : clean.slice(nl + 1).replace(/^\n+/, '');
  $('#msg-copied').textContent = '';
  if (msgDlg.open) { // ya hay uno abierto: se añade debajo en vez de perderlo
    msgBody.textContent = [msgBody.textContent, title, body].filter(Boolean).join('\n\n');
    return;
  }
  $('#msg-title').textContent = title;
  const hintEl = $('#msg-hint');
  hintEl.textContent = hint ?? '';
  hintEl.hidden = !hint;
  $('#msg-detail').hidden = !hint || !body; // con explicación, el texto de git pasa a ser el «detalle»
  msgBody.textContent = body;
  msgDlg.showModal();
  // La causa real de un fallo (p. ej. qué paso del hook falló) suele estar al final: se muestra ese tramo.
  msgBody.scrollTop = msgBody.scrollHeight;
}
$('#msg-copy').addEventListener('click', () => {
  const text = [$('#msg-title').textContent, $('#msg-hint').hidden ? '' : $('#msg-hint').textContent, msgBody.textContent].filter(Boolean).join('\n\n');
  navigator.clipboard.writeText(text).then(
    () => { $('#msg-copied').textContent = 'Copiado'; },
    () => { // sin permiso de portapapeles: deja el texto seleccionado para Ctrl+C
      const sel = getSelection(); const r = document.createRange(); r.selectNodeContents(msgBody);
      sel?.removeAllRanges(); sel?.addRange(r); $('#msg-copied').textContent = 'Selecciónalo y usa Ctrl+C';
    });
});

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

// Iconos de Lucide (https://lucide.dev, ISC), inline para no depender de nada externo.
const ICONS: Record<string, string> = {
  play: '<polygon points="6 3 20 12 6 21 6 3"/>',
  square: '<rect width="14" height="14" x="5" y="5" rx="2"/>',
  'rotate-cw': '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>',
  'rotate-ccw': '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  terminal: '<polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  'refresh-cw': '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  'layout-grid': '<rect width="7" height="7" x="3" y="3" rx="1"/><rect width="7" height="7" x="14" y="3" rx="1"/><rect width="7" height="7" x="14" y="14" rx="1"/><rect width="7" height="7" x="3" y="14" rx="1"/>',
  'circle-help': '<circle cx="12" cy="12" r="10"/><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>',
  'git-branch': '<line x1="6" x2="6" y1="3" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/>',
  'arrow-up': '<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>',
  'arrow-down': '<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>',
  'arrow-left': '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
  dot: '<circle cx="12" cy="12" r="5" fill="currentColor"/>',
  'external-link': '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  settings: '<path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z"/><circle cx="12" cy="12" r="3"/>',
  'chevron-down': '<path d="m6 9 6 6 6-6"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  'cloud-off': '<path d="m2 2 20 20"/><path d="M5.78 5.78A7 7 0 0 0 9 19h8.5a4.5 4.5 0 0 0 1.31-.2"/><path d="M21.53 16.11A4.5 4.5 0 0 0 17.5 10h-1.79A7 7 0 0 0 10.2 5.27"/>',
  'cloud-upload': '<path d="M12 13v8"/><path d="M4 14.9A7 7 0 1 1 15.7 8h1.8a4.5 4.5 0 0 1 2.5 8.2"/><path d="m8 17 4-4 4 4"/>',
  loader: '<path d="M21 12a9 9 0 1 1-6.22-8.56"/>',
  copy: '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
};
function icon(name: string, size = 14): SVGSVGElement {
  const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', class: 'ico', 'aria-hidden': 'true' })) el.setAttribute(k, String(v));
  el.innerHTML = ICONS[name] ?? ''; // solo constantes de arriba, nunca datos del repo
  return el;
}
/** Texto + icono centrados en una sola línea. */
const withIcon = (name: string, label?: string): Kid[] => label ? [icon(name), h('span', null, label)] : [icon(name)];

interface ApiOptions { method?: string; body?: object | null }

async function api<T = Record<string, never>>(url: string, opts: ApiOptions = {}): Promise<T> {
  const method = opts.method ?? 'GET';
  const init: RequestInit = { method, headers: {} };
  if (method !== 'GET') {
    init.headers = { 'X-Requested-With': 'branchview', 'Content-Type': 'application/json' };
    init.body = JSON.stringify(opts.body ?? {});
  }
  const r = await fetch(url, init);
  const data = (await r.json().catch(() => ({}))) as { error?: string; hint?: string | null };
  if (r.status === 404 && data.error === 'No encontrado') throw new Error('El servidor no reconoce esta acción: probablemente corre una versión anterior. Reinícialo (Ctrl+C y npm start).');
  if (!r.ok) throw Object.assign(new Error(data.error || `Error ${r.status}`), { hint: data.hint ?? null });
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
    $('#main').replaceChildren(h('div', { class: 'empty' }, 'Agrega un repo con el botón + para empezar.'));
  }
}

function renderSidebar(): void {
  const ul = $('#repo-list');
  const f = state.repoFilter.trim().toLowerCase();
  const shown = state.repos.filter((r) => !f || r.name.toLowerCase().includes(f) || ('branch' in r && (r.branch ?? '').toLowerCase().includes(f)));
  if (!shown.length && state.repos.length) { ul.replaceChildren(h('li', { class: 'none' }, 'Ningún repo coincide')); return; }
  ul.replaceChildren(...shown.map((r) => {
    const sub = 'error' in r
      ? h('span', { class: 'ind err' }, r.error.split('\n')[0])
      : [
          h('span', { class: 'branch mono', title: r.branch }, r.branch || '—'),
          r.conflicts ? h('span', { class: 'ind err', title: 'Archivos con conflicto' }, `⚠ ${r.conflicts} en conflicto`) : null,
          r.changes ? h('span', { class: 'ind dirty', title: 'Archivos modificados que aún no están en un commit' }, `${r.changes} ${r.changes === 1 ? 'cambio' : 'cambios'}`) : null,
          r.ahead ? h('span', { class: 'ind up', title: 'Commits que aún no subes al servidor' }, [icon('arrow-up', 11), `${r.ahead} por subir`]) : null,
          r.behind ? h('span', { class: 'ind down', title: 'Commits nuevos en el servidor que aún no traes' }, [icon('arrow-down', 11), `${r.behind} por traer`]) : null,
          r.running ? runChip(r) : null,
        ];
    return h('li', { class: r.path === state.current ? 'active' : '', title: r.path, onclick: () => void selectRepo(r.path) },
      h('div', { class: 'r-name' }, r.name),
      h('div', { class: 'r-row' }, h('div', { class: 'r-sub' }, sub), 'error' in r ? null : sidebarRunControls(r)),
      h('button', { class: 'r-x', title: 'Quitar de la lista (no borra nada)', onclick: (e: Event) => { e.stopPropagation(); void removeRepo(r); } }, icon('x', 12)));
  }));
}

/** «● :3000» (abre la app) o «● corriendo» mientras el proceso del repo está en ejecución. */
function runChip(r: RepoSummary): HTMLElement {
  const port = r.url ? (/:(\d+)/.exec(r.url.replace(/^https?:\/\//, ''))?.[1] ?? null) : null;
  const inner: Kid[] = [h('span', { class: 'rdot' }), port ? `:${port}` : 'corriendo'];
  return r.url
    ? h('a', { class: 'ind run rchip', href: r.url, target: '_blank', rel: 'noopener noreferrer', title: `En ejecución · abrir ${r.url} en el navegador`, onclick: (e: Event) => e.stopPropagation() }, inner)
    : h('span', { class: 'ind run rchip', title: 'Proceso en ejecución (pestaña Run)' }, inner);
}

// Control del proceso de cada repo, directamente en la lista lateral.
const runBusy = new Set<string>();

function sidebarRunControls(r: RepoSummary): HTMLElement {
  const busy = runBusy.has(r.path);
  const btn = (ic: string, title: string, fn: () => void, extra = ''): HTMLElement =>
    h('button', { class: 'mini ibtn ' + extra, disabled: busy, title, 'aria-label': title, onclick: (e: Event) => { e.stopPropagation(); fn(); } }, icon(ic, 13));
  if (r.running) return h('div', { class: 'r-run' },
    btn('square', 'Detener: cierra el proceso y todos sus hijos', () => void sidebarRun(r, 'run-stop')),
    btn('rotate-cw', 'Reiniciar: detiene y vuelve a lanzar', () => void sidebarRun(r, 'run-restart')));
  if (!r.command) return h('div', { class: 'r-run' },
    btn('terminal', 'Configurar el comando para ejecutar este repo', () => void openRunConfig(r.path)));
  return h('div', { class: 'r-run' },
    btn('play', 'Iniciar: ' + r.command, () => void sidebarRun(r, 'run-start'), 'go'));
}

const sidebarRun = (r: RepoSummary, action: RunAction): Promise<void> => runProcess(r.path, r.name, action);

type RunAction = 'run-start' | 'run-stop' | 'run-restart';
/** Inicia, detiene o reinicia el proceso de un repo (desde la lista lateral o desde la barra del log). */
async function runProcess(path: string, name: string, action: RunAction): Promise<void> {
  if (runBusy.has(path)) return;
  runBusy.add(path); renderSidebar();
  if (state.run?.path === path && state.view === 'run') renderMain();
  try { await api('/api/' + action, { method: 'POST', body: { path } }); }
  catch (e) { showMsg(`${name}: ${errMsg(e)}`, hintOf(e)); }
  runBusy.delete(path);
  await loadRepos().catch(() => { /* se reintenta en el siguiente ciclo */ });
  if (state.run?.path === path) { if (state.view === 'run') renderMain(); void pollRun(); }
}

async function openRunConfig(path: string): Promise<void> {
  if (state.current !== path) await selectRepo(path);
  setTab('run');
}

async function removeRepo(r: RepoEntry): Promise<void> {
  if (!confirm(`¿Quitar "${r.name}" de la lista?\nNo se borra nada en disco.`)) return;
  await api('/api/repos', { method: 'DELETE', body: { path: r.path } });
  if (state.current === r.path) state.current = null;
  await loadRepos();
}

// ---------- Repo ----------
async function selectRepo(p: string): Promise<void> {
  if (p !== state.current && !confirmDiscardEnv()) return;
  state.envFiles = null; state.env = null; state.run = null;
  state.current = p; state.limit = 300; state.view = 'graph'; state.diff = null; state.commit = null; state.scrolls = {}; state.tab = 'changes';
  state.board = false; state.search = null; state.searchText = '';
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
      api<GraphData>('/api/graph?' + qs({ path: p, limit: state.limit, scope: graphScope })),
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
  if (state.board) { renderBoard(); return; }
  const s = state.status, g = state.graph;
  if (!s || !g) return;
  const repo = state.repos.find((r) => r.path === state.current);
  const head = h('div', { class: 'head' },
    h('h2', null, repo ? repo.name : ''),
    h('span', { class: 'pill mono' }, icon('git-branch', 12), h('span', null, s.branch)),
    s.hasUpstream ? h('span', { class: 'path mono', title: 'Rama del servidor con la que se compara' }, '→ ', s.upstream) : null,
    h('span', { class: 'path', title: state.current ?? '' }, state.current),
    h('span', { class: 'spacer' }),
    searchBox(),
    moreMenu(s),
    h('button', { onclick: () => void refreshAll(), title: 'Releer el estado local', 'aria-label': 'Releer el estado local' }, icon('refresh-cw')));

  const center = state.view === 'commit' && state.commit ? renderCommit(state.commit)
    : state.view === 'search' && state.search ? renderSearch(state.search)
    : state.view === 'env' && state.env ? renderEnv(state.env)
    : state.view === 'run' && state.run ? renderRunLog(state.run)
    : state.view === 'diff' && state.diff ? renderDiff(state.diff) : renderGraph(g);
  const body = h('div', { class: 'body' }, center, renderPanel(s));
  // Conserva la posición de scroll de las listas al volver a pintar (refrescos, cambio de vista).
  for (const sel of KEEP_SCROLL) { const old = document.querySelector(sel); if (old) state.scrolls[sel] = old.scrollTop; }
  const banner = mergeBanner(s) ?? rebaseBanner(s) ?? syncBar(s, g);
  paint(head, banner, body);
  for (const sel of KEEP_SCROLL) { const el = document.querySelector(sel); if (el) el.scrollTop = state.scrolls[sel] ?? 0; }
  if (state.view === 'run' && state.run) state.run.el.scrollTop = state.run.stick ? state.run.el.scrollHeight : state.run.scroll; // al reinsertarse el log, el navegador pierde su scroll
}
const KEEP_SCROLL = ['.graph-scroll', '.cfiles', '.changes'];

/** Reemplaza el contenido principal conservando el foco (y el cursor) del campo que se esté escribiendo. */
function paint(...nodes: Node[]): void {
  const ae = document.activeElement;
  const typing = (ae instanceof HTMLInputElement && ['text', 'search'].includes(ae.type)) || ae instanceof HTMLTextAreaElement ? ae : null;
  const keep = typing && typing.id ? { id: typing.id, start: typing.selectionStart, end: typing.selectionEnd } : null;
  $('#main').replaceChildren(...nodes);
  if (keep) {
    const el = document.getElementById(keep.id);
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      el.focus();
      try { el.setSelectionRange(keep.start ?? el.value.length, keep.end ?? el.value.length); } catch { /* sin selección */ }
    }
  }
}

// ---------- Barra de estado y sincronización ----------
// En lugar de botones con nombres de git, una frase que dice cómo está la rama frente al servidor
// y un único botón con la acción que toca. Las acciones sueltas siguen en el menú «Más».

/** Qué está haciendo la sincronización ahora mismo (se muestra en la barra), o null. */
let syncing: string | null = null;

/** "hace 5 min", "hace 2 h", "hace 3 días". */
function since(ms: number): string {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return 'hace un momento';
  if (s < 3600) return `hace ${Math.floor(s / 60)} min`;
  if (s < 86400) return `hace ${Math.floor(s / 3600)} h`;
  const d = Math.floor(s / 86400);
  return d === 1 ? 'ayer' : `hace ${d} días`;
}

const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

async function doFetch(): Promise<void> {
  if (state.busy) return;
  await runSync('Buscando cambios en el servidor…', async () => { await api('/api/fetch', { method: 'POST', body: { path: cur() } }); }, 'Buscar cambios');
}

/** Ejecuta un paso de sincronización mostrando el progreso en la barra; los errores van al diálogo. */
async function runSync(text: string, fn: () => Promise<void>, label: string): Promise<boolean> {
  if (state.busy) return false;
  state.busy = true; syncing = text; renderMain();
  let ok = true;
  try { await fn(); }
  catch (e) { ok = false; showMsg(`${label} falló:\n${errMsg(e)}`, hintOf(e)); }
  state.busy = false; syncing = null;
  await refreshAll();
  return ok;
}

/** Sincronizar: consulta el servidor y, según lo que haya, trae, sube o hace las dos cosas. */
async function sync(): Promise<void> {
  const path = cur();
  const post = (action: string): Promise<unknown> => api('/api/' + action, { method: 'POST', body: { path } });
  await runSync('Buscando cambios en el servidor…', async () => {
    await post('fetch');
    let s = await api<RepoStatus>('/api/status?' + qs({ path }));
    if (!s.hasUpstream) { syncing = 'Publicando la rama…'; renderMain(); await post('push'); return; }
    if (s.ahead && s.behind) {
      syncing = null; renderMain();
      if (!confirm(`Tu rama y el servidor tienen cambios distintos:\n· ${plural(s.ahead, 'commit tuyo', 'commits tuyos')} sin subir\n· ${plural(s.behind, 'commit nuevo', 'commits nuevos')} en el servidor\n\nSe traerán los del servidor, tus commits se volverán a aplicar encima (git pull --rebase) y después se subirán.\n¿Continuar?`)) return;
      syncing = 'Trayendo cambios y reaplicando tus commits…'; renderMain();
      const r = await api<RebaseResult>('/api/pull-rebase', { method: 'POST', body: { path } });
      if (r.conflicts) { showMsg('Hay conflictos entre tus cambios y los del servidor.\nResuélvelos en tu editor, márcalos como resueltos (+) y pulsa Continuar rebase en la barra amarilla.'); return; }
      s = await api<RepoStatus>('/api/status?' + qs({ path }));
    } else if (s.behind) {
      syncing = `Trayendo ${plural(s.behind, 'cambio', 'cambios')}…`; renderMain();
      await post('pull');
      s = await api<RepoStatus>('/api/status?' + qs({ path }));
    }
    if (s.ahead) { syncing = `Subiendo ${plural(s.ahead, 'commit', 'commits')}…`; renderMain(); await post('push'); }
  }, 'Sincronizar');
}

function syncBar(s: RepoStatus, g: GraphData): HTMLElement {
  const dirty = s.staged.length + s.unstaged.length + s.untracked.length;
  const checked = s.fetchedAt ? `Revisado en el servidor ${since(s.fetchedAt)}` : 'Aún no se ha revisado el servidor';
  let tone = 'ok', title: string, sub = checked, ic = 'check';
  let actionBtn: HTMLElement | null = null;
  const primary = (label: string, iconName: string, tip: string, fn: () => void): HTMLElement =>
    h('button', { class: 'primary', disabled: state.busy, title: tip, onclick: fn }, withIcon(iconName, label));

  if (!g.remotes.length) {
    tone = 'info'; ic = 'cloud-off';
    title = 'Este repo no está conectado a ningún servidor';
    sub = 'Tus commits solo existen en esta computadora.';
  } else if (!s.hasUpstream) {
    tone = 'warn'; ic = 'cloud-upload';
    title = `La rama «${s.branch}» todavía no está en el servidor`;
    sub = 'Publícala para respaldarla y que otros puedan verla.';
    actionBtn = primary('Publicar rama', 'arrow-up', 'git push -u origin HEAD', () => void runSync('Publicando la rama…', async () => { await api('/api/push', { method: 'POST', body: { path: cur() } }); }, 'Publicar'));
  } else if (s.ahead && s.behind) {
    tone = 'warn'; ic = 'git-branch';
    title = `Tu rama y el servidor tienen cambios distintos`;
    sub = `${plural(s.ahead, 'commit tuyo', 'commits tuyos')} sin subir y ${plural(s.behind, 'commit nuevo', 'commits nuevos')} en el servidor. ${checked}.`;
    actionBtn = primary('Sincronizar', 'refresh-cw', 'git fetch, git pull --rebase y git push (pide confirmación)', () => void sync());
  } else if (s.behind) {
    tone = 'down'; ic = 'arrow-down';
    title = `Hay ${plural(s.behind, 'cambio nuevo', 'cambios nuevos')} en el servidor`;
    sub = `Tráelos para trabajar sobre la última versión. ${checked}.`;
    actionBtn = primary(`Traer ${s.behind}`, 'arrow-down', 'git pull --ff-only', () => void sync());
  } else if (s.ahead) {
    tone = 'up'; ic = 'arrow-up';
    title = `Tienes ${plural(s.ahead, 'commit', 'commits')} sin subir`;
    sub = `Súbelos para respaldarlos en el servidor. ${checked}.`;
    actionBtn = primary(`Subir ${s.ahead}`, 'arrow-up', 'git push (antes revisa si hay cambios nuevos en el servidor)', () => void sync());
  } else {
    title = 'Todo al día con el servidor';
    actionBtn = h('button', { disabled: state.busy, title: 'git fetch --all --prune', onclick: () => void sync() }, withIcon('refresh-cw', 'Buscar cambios'));
  }
  if (syncing) { title = syncing; sub = 'Espera un momento…'; tone = 'busy'; ic = 'loader'; }
  const extra = dirty && !syncing
    ? h('button', { class: 'linkish', onclick: () => setTab('changes'), title: 'Ver los archivos modificados' },
        `${plural(dirty, 'archivo modificado', 'archivos modificados')} sin commit`)
    : null;
  return h('div', { class: 'syncbar ' + tone, role: 'status' },
    h('span', { class: 'sb-ico' }, icon(ic, 18)),
    h('div', { class: 'sb-text' }, h('div', { class: 'sb-title' }, title), h('div', { class: 'sb-sub' }, sub, extra ? [' · ', extra] : null)),
    actionBtn);
}

/** Acciones sueltas de git, para quien las necesite: el día a día va por la barra de estado. */
function moreMenu(s: RepoStatus): HTMLElement {
  const item = (label: string, cmd: string, fn: () => void, disabled = false): HTMLElement =>
    h('button', { class: 'mitem', disabled: disabled || state.busy, onclick: (e: Event) => { (e.currentTarget as HTMLElement).closest('details')?.removeAttribute('open'); fn(); } },
      h('span', null, label), h('span', { class: 'mono mcmd' }, cmd));
  const noUp = !s.hasUpstream;
  return h('details', { class: 'more-menu' },
    h('summary', { title: 'Más acciones de git' }, 'Más', icon('chevron-down', 12)),
    h('div', { class: 'menu' },
      item('Buscar cambios en el servidor', 'git fetch --all --prune', () => void doFetch()),
      item('Traer cambios', 'git pull --ff-only', () => void act('Traer', 'pull', null), noUp),
      item('Traer y reaplicar mis commits', 'git pull --rebase', () => void pullRebase(s), noUp || s.rebasing || s.merging),
      item(noUp ? 'Publicar rama' : 'Subir commits', noUp ? 'git push -u' : 'git push', () => void act('Subir', 'push', null), !noUp && !s.ahead)));
}
// Cierra el menú «Más» al hacer clic fuera o con Esc.
document.addEventListener('click', (e) => {
  for (const d of Array.from(document.querySelectorAll('details.more-menu[open]'))) if (!d.contains(e.target as Node)) d.removeAttribute('open');
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  const open = document.querySelector('details.more-menu[open]');
  if (open) { open.removeAttribute('open'); e.stopImmediatePropagation(); }
}, true);

// Ejecuta una acción de escritura sobre el repo actual, muestra el error si falla y refresca.
async function act<T extends object = object>(label: string, action: string, body: object | null, busyText?: string): Promise<T | undefined> {
  if (state.busy) return undefined;
  state.busy = true;
  let result: T | undefined;
  const b = document.activeElement;
  if (busyText && b instanceof HTMLButtonElement) { b.disabled = true; b.textContent = busyText; }
  try { result = await api<T>('/api/' + action, { method: 'POST', body: { path: cur(), ...body } }); }
  catch (e) { showMsg(`${label} falló:\n${errMsg(e)}`, hintOf(e)); }
  state.busy = false;
  await refreshAll();
  return result;
}

// ---------- Cambios ----------
const STATUS_LABEL: Record<string, string> = { M: 'modificado', A: 'agregado', D: 'eliminado', R: 'renombrado', C: 'copiado', T: 'tipo cambiado', U: 'conflicto', '?': 'sin seguimiento' };

// Lista única de archivos con casilla: marcada = entra en el próximo commit (git add), desmarcada = no (git reset).
// Un archivo con una parte marcada y otra no (staging parcial hecho desde la terminal) se muestra a medias.
interface ChangeRow { file: string; paths: string[]; status: string; mark: 'on' | 'off' | 'part'; kind: DiffKind }

const FRIENDLY: Record<string, string> = { M: 'editado', A: 'nuevo', D: 'borrado', R: 'renombrado', C: 'copiado', T: 'tipo cambiado', U: 'conflicto', '?': 'nuevo' };

function changeRows(s: RepoStatus): ChangeRow[] {
  const rows = new Map<string, ChangeRow>();
  const paths = (f: FileChange): string[] => (f.orig ? [f.file, f.orig] : [f.file]); // en renombrados, también el nombre anterior
  for (const f of s.staged) rows.set(f.file, { file: f.file, paths: paths(f), status: f.status, mark: 'on', kind: 'staged' });
  for (const f of s.unstaged) {
    const r = rows.get(f.file);
    if (r) { r.mark = 'part'; r.kind = 'unstaged'; } else rows.set(f.file, { file: f.file, paths: paths(f), status: f.status, mark: 'off', kind: 'unstaged' });
  }
  for (const f of s.untracked) {
    const r = rows.get(f.file); // p. ej. «git rm --cached»: borrado preparado y el archivo sigue en disco
    if (r) r.mark = 'part'; else rows.set(f.file, { file: f.file, paths: [f.file], status: '?', mark: 'off', kind: 'untracked' });
  }
  return [...rows.values()].sort((a, b) => a.file.localeCompare(b.file));
}

function fileName(file: string): Kid[] {
  const i = file.lastIndexOf('/');
  return [h('span', { class: 'dir' }, i >= 0 ? file.slice(0, i + 1) : ''), i >= 0 ? file.slice(i + 1) : file];
}

function changeRow(r: ChangeRow): HTMLElement {
  const box = h('input', {
    type: 'checkbox', checked: r.mark === 'on', 'aria-label': `Incluir ${r.file} en el commit`,
    title: r.mark === 'part' ? 'Solo una parte de este archivo está incluida: márcalo para incluirlo completo' : r.mark === 'on' ? 'Se incluirá en el commit (clic para quitarlo)' : 'Clic para incluirlo en el commit',
    onclick: (e: Event) => e.stopPropagation(),
    onchange: () => void act(r.mark === 'on' ? 'Quitar del commit' : 'Incluir en el commit', r.mark === 'on' ? 'unstage' : 'stage', { files: r.paths }),
  });
  box.indeterminate = r.mark === 'part';
  const sel = state.view === 'diff' && state.diff?.file === r.file;
  const st = r.status === '?' ? 'q' : r.status;
  return h('div', { class: 'file crow-file' + (sel ? ' sel' : '') + (r.mark !== 'off' ? ' on' : ''), title: `${r.file} — ${FRIENDLY[r.status] ?? r.status}. Clic para ver los cambios.`, onclick: () => void openDiff(r.file, r.kind) },
    box,
    h('span', { class: 'fn' }, fileName(r.file)),
    h('span', { class: 'ftag ' + st }, FRIENDLY[r.status] ?? r.status));
}

// Tipos de Conventional Commits con una explicación corta para quien no los conoce.
const COMMIT_TYPES: [string, string][] = [
  ['feat', 'Nueva función'], ['fix', 'Corrección de un error'], ['docs', 'Documentación'], ['style', 'Formato, sin cambiar lógica'],
  ['refactor', 'Reorganizar código sin cambiar qué hace'], ['perf', 'Mejora de rendimiento'], ['test', 'Pruebas'],
  ['build', 'Build o dependencias'], ['ci', 'Integración continua'], ['chore', 'Mantenimiento'], ['revert', 'Revertir un cambio'],
];
const CONVENTIONAL = /^[a-z]+(\([^)]*\))?!?: /;
interface CommitMeta { type: string; scope: string }
const commitMeta: Record<string, CommitMeta> = {};
const metaFor = (key: string): CommitMeta => (commitMeta[key] ??= { type: '', scope: '' });

/** Mensaje final: «tipo(ámbito): descripción», salvo que la descripción ya traiga su propio prefijo. */
function composeMessage(key: string, merging: boolean): string {
  const text = (state.drafts[key] ?? '').trim();
  const m = metaFor(key);
  if (!text || merging || !m.type || CONVENTIONAL.test(text)) return text;
  const scope = m.scope.trim().replace(/[()\s]+/g, '-');
  return `${m.type}${scope ? `(${scope})` : ''}: ${text}`;
}

function commitBox(s: RepoStatus, rows: ChangeRow[]): HTMLElement {
  const key = cur();
  if (s.merging && state.drafts[key] === undefined && s.mergeMessage) state.drafts[key] = s.mergeMessage;
  const meta = metaFor(key);
  const n = rows.filter((r) => r.mark !== 'off').length;
  const preview = h('div', { class: 'cpreview mono' });
  const hint = h('div', { class: 'chint' });
  const commitBtn = h('button', { class: 'primary', onclick: () => void doCommit(false), title: 'Ctrl+Enter' });
  const pushBtn = h('button', { onclick: () => void doCommit(true), title: 'Hace el commit y lo sube al servidor (Ctrl+Shift+Enter)' }, withIcon('arrow-up', 'Commit y subir'));
  // Se actualiza al teclear sin repintar el panel (así no se pierde el foco).
  const update = (): void => {
    const msg = composeMessage(key, s.merging);
    const reason = s.merging ? (msg ? '' : 'Escribe el mensaje del merge.')
      : !n ? (rows.length ? 'Marca los archivos que quieres incluir.' : 'No hay cambios que guardar.')
      : !msg ? 'Escribe qué cambiaste.' : '';
    commitBtn.disabled = pushBtn.disabled = !!reason || state.busy;
    hint.textContent = reason;
    preview.textContent = msg && msg !== (state.drafts[key] ?? '').trim() ? 'Se guardará como: ' + msg.split('\n')[0] : '';
  };
  commitBtn.replaceChildren(s.merging ? 'Commit del merge' : n ? `Commit (${n} ${n === 1 ? 'archivo' : 'archivos'})` : 'Commit');
  const ta = h('textarea', {
    id: 'commit-msg', rows: 3, placeholder: s.merging ? 'Mensaje del merge' : '¿Qué cambiaste? (p. ej. agrega el botón de exportar)',
    oninput: (e: Event) => { state.drafts[key] = (e.target as HTMLTextAreaElement).value; update(); },
    onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); if (!commitBtn.disabled) void doCommit(e.shiftKey); } },
  });
  ta.value = state.drafts[key] ?? '';
  const type = h('select', { id: 'commit-type', title: 'Tipo de cambio (Conventional Commits)', 'aria-label': 'Tipo de cambio',
    onchange: (e: Event) => { meta.type = (e.target as HTMLSelectElement).value; scope.disabled = !meta.type; update(); } },
    h('option', { value: '' }, 'Tipo de cambio…'),
    COMMIT_TYPES.map(([v, d]) => h('option', { value: v, selected: meta.type === v }, `${v} — ${d}`)));
  const scope = h('input', { id: 'commit-scope', type: 'text', placeholder: 'ámbito (opcional)', spellcheck: false, disabled: !meta.type,
    title: 'Parte del proyecto que tocaste, p. ej. run, ui, auth', oninput: (e: Event) => { meta.scope = (e.target as HTMLInputElement).value; update(); } });
  scope.value = meta.scope;
  update();
  return h('div', { class: 'commit' },
    s.merging ? null : h('div', { class: 'ctype' }, type, scope),
    ta, preview,
    h('div', { class: 'cbtns' }, commitBtn, s.merging || !state.graph?.remotes.length ? null : pushBtn),
    hint);
}

async function doCommit(andPush: boolean): Promise<void> {
  const key = cur();
  const s = state.status;
  const msg = composeMessage(key, !!s?.merging);
  if (!msg || state.busy) return;
  state.busy = true;
  let ok = false;
  try {
    await api('/api/commit', { method: 'POST', body: { path: key, message: msg } });
    delete state.drafts[key];
    ok = true;
  } catch (e) { showMsg('Commit falló:\n' + errMsg(e), hintOf(e)); }
  state.busy = false;
  await refreshAll();
  if (ok && andPush) await sync();
}

function changesTab(s: RepoStatus): Kid[] {
  const rows = changeRows(s);
  const on = rows.filter((r) => r.mark === 'on').length;
  const all = h('input', { type: 'checkbox', checked: rows.length > 0 && on === rows.length, 'aria-label': 'Incluir todos los archivos',
    onchange: () => void act(on === rows.length ? 'Quitar todo' : 'Incluir todo', on === rows.length ? 'unstage' : 'stage', { all: true }) });
  all.indeterminate = on > 0 && on < rows.length || rows.some((r) => r.mark === 'part') && on < rows.length;
  return [
    commitBox(s, rows),
    s.conflicts.length ? h('div', { class: 'sec' },
      h('h4', null, h('span', null, '⚠ Con conflicto'), h('span', { class: 'sec-r' }, s.conflicts.length)),
      h('div', { class: 'chelp' }, 'Ábrelos en tu editor, elige qué versión queda y marca cada uno como resuelto.'),
      s.conflicts.map((f) => h('div', { class: 'file', title: f.file, onclick: () => void openDiff(f.file, 'unstaged') },
        h('span', { class: 'fn' }, fileName(f.file)),
        h('button', { class: 'mini', title: 'git add: marca el conflicto como resuelto', onclick: (e: Event) => { e.stopPropagation(); void act('Marcar resuelto', 'stage', { files: [f.file] }); } }, 'Resuelto')))) : null,
    rows.length ? h('div', { class: 'sec' },
      h('h4', null,
        h('label', { class: 'chk-all', title: 'Marcar o desmarcar todos' }, all, h('span', null, 'Archivos modificados')),
        h('span', { class: 'sec-r' }, `${rows.filter((r) => r.mark !== 'off').length} de ${rows.length} en el commit`)),
      rows.map(changeRow))
      : s.conflicts.length ? null : h('div', { class: 'clean' }, '✓ No hay cambios: todo lo que tienes ya está guardado en commits.'),
  ];
}

function renderPanel(s: RepoStatus): HTMLElement {
  const total = changeRows(s).length + s.conflicts.length; // un archivo a medio preparar cuenta una sola vez
  // Pestañas en una sola línea: nombre + número en una pastilla (antes «Cambios (2)» se partía en dos renglones).
  const tab = (id: AppState['tab'], label: string, count?: number, extra?: Kid): HTMLElement =>
    h('button', { class: 'tab' + (state.tab === id ? ' on' : ''), onclick: () => setTab(id), 'aria-pressed': state.tab === id ? 'true' : 'false' },
      label, count ? h('span', { class: 'tcount' }, String(count)) : null, extra);
  const content = state.tab === 'branches' ? branchesTab(s) : state.tab === 'stash' ? stashTab(s) : state.tab === 'env' ? envTab() : state.tab === 'run' ? runTab(s) : changesTab(s);
  const running = state.repos.some((r) => r.path === state.current && 'running' in r && r.running);
  return h('div', { class: 'changes' },
    h('div', { class: 'tabs' },
      tab('changes', 'Cambios', total),
      tab('branches', 'Ramas', state.branches.filter((b) => b.kind === 'local').length),
      tab('stash', 'Stash', state.stashes.length),
      tab('env', 'Env', state.envFiles?.length),
      tab('run', 'Run', undefined, running ? h('span', { class: 'tdot', title: 'En ejecución' }) : null)),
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

// ---------- Run ----------
function setTab(id: AppState['tab']): void {
  if (id === 'run' && state.view === 'env') { if (!confirmDiscardEnv()) return; state.env = null; }
  state.tab = id; state.scrolls['.changes'] = 0;
  if (id === 'env') void loadEnvFiles();
  if (id === 'run') { state.view = 'run'; void pollRun(); }
  else if (state.view === 'run') state.view = 'graph';
  renderMain();
}

const runKey = (i: RunInfo | null): string => i ? [i.running, i.stopping, i.startedAt, i.code, i.signal, i.command, i.suggested, i.url].join('|') : '';

const MAX_DOM_LINES = 2000;

/** El elemento del log se crea una sola vez y se reutiliza en cada repintado: así no se reconstruyen miles de líneas. */
function newRunState(path: string): RunState {
  const filterEl = h('input', { type: 'search', id: 'run-filter', class: 'run-filter', placeholder: 'Filtrar log…', spellcheck: false, 'aria-label': 'Filtrar el log' });
  const run: RunState = { path, el: document.createElement('div'), since: 0, info: null, cmd: null, stick: true, scroll: 0, filter: '', filterEl };
  run.el.id = 'run-log'; run.el.className = 'runlog mono';
  filterEl.addEventListener('input', () => { run.filter = filterEl.value; applyRunFilter(run); });
  filterEl.addEventListener('keydown', (e) => { if (e.key === 'Escape' && filterEl.value) { e.stopPropagation(); filterEl.value = ''; run.filter = ''; applyRunFilter(run); } });
  run.el.addEventListener('scroll', () => {
    run.scroll = run.el.scrollTop;
    run.stick = run.el.scrollHeight - run.el.scrollTop - run.el.clientHeight < 40;
  });
  return run;
}

function ensureRun(): RunState {
  if (!state.run || state.run.path !== state.current) state.run = newRunState(cur());
  return state.run;
}

let runPolling = false;
async function pollRun(): Promise<void> {
  if (runPolling || !state.current || state.board || state.tab !== 'run') return;
  runPolling = true;
  const run = ensureRun();
  try {
    const r = await api<RunLog>('/api/run?' + qs({ path: run.path, since: run.since }));
    if (state.run !== run) return; // cambió de repo mientras tanto
    if (r.next < run.since) { run.el.replaceChildren(); run.since = 0; } // el servidor reinició: volver a leer todo
    const before = runKey(run.info);
    run.info = r;
    if (run.cmd === null) run.cmd = r.command;
    if (r.lines.length || r.skipped) {
      appendRunLines(run, r.lines, r.skipped);
      run.since = r.next;
    }
    if (runKey(r) !== before) renderMain();
  } catch { /* servidor ocupado o reiniciando: se reintenta */ }
  finally { runPolling = false; }
}

const ANSI = /\x1b\[([0-9;]*)m|\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b./g;
// URLs en el log: http(s)://… o direcciones locales sin esquema (localhost:3000, 127.0.0.1:8080/api…).
const URL_RE = /\bhttps?:\/\/[^\s"'<>`]+|\b(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]):\d{2,5}(?:\/[^\s"'<>`]*)?/g;
/** Normaliza una URL encontrada en el log: sin puntuación final, con esquema y 0.0.0.0 → localhost (no se puede abrir). */
function cleanUrl(raw: string): { text: string; href: string } {
  const text = raw.replace(/[.,;:!?)\]}'"]+$/, '');
  const href = (/^https?:\/\//.test(text) ? text : 'http://' + text).replace(/^(https?:\/\/)0\.0\.0\.0\b/, '$1localhost');
  return { text, href };
}

/** Convierte los colores ANSI básicos (SGR) en spans y las URLs en enlaces; el resto de secuencias de escape se descarta. */
function ansi(raw: string): Kid {
  const text = raw.includes('\r') ? raw.slice(raw.lastIndexOf('\r') + 1) || raw.replace(/\r/g, '') : raw; // barras de progreso: gana el último tramo
  // 1) Tramos de texto con su estilo. Una URL puede venir partida entre colores (Vite pone el puerto en negrita).
  const segs: { t: string; cls: string }[] = [];
  let fg = '', bold = false, last = 0;
  const push = (t: string): void => { if (t) segs.push({ t, cls: (fg ? 'c' + fg : '') + (bold ? ' cb' : '') }); };
  if (!text.includes('\x1b')) push(text);
  else {
    for (const m of text.matchAll(ANSI)) {
      push(text.slice(last, m.index));
      last = m.index + m[0].length;
      if (m[1] === undefined) continue;
      const codes = m[1] === '' ? [0] : m[1].split(';').map(Number);
      for (let i = 0; i < codes.length; i++) {
        const c = codes[i]!;
        if (c === 0) { fg = ''; bold = false; }
        else if (c === 1) bold = true;
        else if (c === 22) bold = false;
        else if ((c >= 30 && c <= 37) || (c >= 90 && c <= 97)) fg = String(c);
        else if (c === 39) fg = '';
        else if (c === 38 || c === 48) i += codes[i + 1] === 5 ? 2 : codes[i + 1] === 2 ? 4 : 0; // colores de 256/24 bits: se ignoran
      }
    }
    push(text.slice(last));
  }
  const plain = segs.map((x) => x.t).join('');
  // 2) Rangos de URLs sobre el texto plano.
  const links: { a: number; b: number; href: string }[] = [];
  for (const m of plain.matchAll(URL_RE)) {
    const { text: t, href } = cleanUrl(m[0]);
    links.push({ a: m.index, b: m.index + t.length, href });
  }
  if (!plain || (!links.length && segs.length === 1 && !segs[0]!.cls)) return plain;
  // 3) Recorre los tramos cortándolos en los bordes de cada enlace.
  const out: Node[] = [];
  let pos = 0, li = 0, anchor: HTMLAnchorElement | null = null;
  const node = (t: string, cls: string): Node => cls ? h('span', { class: cls }, t) : document.createTextNode(t);
  for (const seg of segs) {
    let i = 0;
    while (i < seg.t.length) {
      const abs = pos + i;
      const L = links[li];
      if (anchor && L && abs >= L.b) { anchor = null; li++; continue; }
      const cur = links[li];
      if (!anchor && cur && abs >= cur.a) {
        anchor = h('a', { class: 'rlink', href: cur.href, target: '_blank', rel: 'noopener noreferrer', title: 'Abrir ' + cur.href + ' en el navegador' });
        out.push(anchor);
      }
      const stop = anchor ? links[li]!.b : cur ? cur.a : Infinity;
      const end = Math.min(seg.t.length, stop - pos);
      const piece = seg.t.slice(i, end);
      if (anchor) anchor.append(node(piece, seg.cls)); else out.push(node(piece, seg.cls));
      i = end;
    }
    pos += seg.t.length;
  }
  return out;
}

const runLineEl = (l: RunLine): HTMLElement => h('div', { class: 'rl ' + l.s }, ansi(l.t) || ' ');

function appendRunLines(run: RunState, lines: RunLine[], skipped: number): void {
  const el = run.el;
  const frag = document.createDocumentFragment(); // un solo cambio en el DOM por ciclo
  if (skipped) frag.append(runLineEl({ id: 0, s: 'sys', t: `… ${skipped} líneas omitidas (salida demasiado rápida)` }));
  const q = run.filter.trim().toLowerCase();
  for (const l of lines) {
    const line = runLineEl(l);
    if (q && !(line.textContent ?? '').toLowerCase().includes(q)) line.hidden = true;
    frag.append(line);
  }
  el.append(frag);
  const extra = el.childElementCount - MAX_DOM_LINES;
  for (let k = 0; k < extra; k++) el.firstElementChild?.remove();
  if (q) applyRunFilter(run); // mantiene el conteo de coincidencias al llegar líneas nuevas
  else if (run.stick) el.scrollTop = el.scrollHeight;
}

/** Oculta las líneas del log que no contienen el texto del filtro. */
function applyRunFilter(run: RunState): void {
  const q = run.filter.trim().toLowerCase();
  let shown = 0;
  for (const line of Array.from(run.el.children) as HTMLElement[]) {
    const hide = !!q && !(line.textContent ?? '').toLowerCase().includes(q);
    line.hidden = hide;
    if (!hide) shown++;
  }
  const count = document.getElementById('run-count');
  if (count) count.textContent = q ? `${shown} ${shown === 1 ? 'línea' : 'líneas'}` : '';
  if (!q && run.stick) run.el.scrollTop = run.el.scrollHeight;
}

/** "3 min", "1 h 05 min"… para el tiempo en ejecución. */
function elapsed(since: number): string {
  const s = Math.max(0, Math.floor((Date.now() - since) / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`;
}
// El tiempo en ejecución se actualiza solo, sin repintar la vista.
setInterval(() => {
  for (const el of Array.from(document.querySelectorAll<HTMLElement>('[data-since]'))) el.textContent = elapsed(Number(el.dataset.since));
}, 1000);

function runStatus(i: RunInfo | null): HTMLElement {
  if (!i) return h('span', { class: 'rstat' }, 'Cargando…');
  if (i.running) return h('span', { class: 'rstat on', title: `PID ${i.pid}` }, h('span', { class: 'rdot' }),
    i.stopping ? 'Deteniendo…' : ['En ejecución · ', h('span', { 'data-since': i.startedAt ?? Date.now() }, elapsed(i.startedAt ?? Date.now()))]);
  if (!i.runCommand) return h('span', { class: 'rstat' }, h('span', { class: 'rdot' }), 'Detenido');
  if (i.signal) return h('span', { class: 'rstat' }, h('span', { class: 'rdot' }), `Detenido (${i.signal})`);
  return i.code === 0
    ? h('span', { class: 'rstat' }, h('span', { class: 'rdot' }), 'Terminó correctamente')
    : h('span', { class: 'rstat bad', title: 'Revisa el final del log para ver la causa' }, h('span', { class: 'rdot' }), `Falló (código ${i.code})`);
}

function copyRunLog(run: RunState, btn: HTMLButtonElement): void {
  const lines = (Array.from(run.el.children) as HTMLElement[]).filter((l) => !l.hidden).map((l) => l.textContent ?? '');
  const label = btn.querySelector('span');
  const done = (t: string): void => { if (label) { label.textContent = t; setTimeout(() => { label.textContent = 'Copiar'; }, 1500); } };
  navigator.clipboard.writeText(lines.join('\n')).then(() => done('Copiado'), () => done('No se pudo copiar'));
}

function renderRunLog(run: RunState): HTMLElement {
  const i = run.info;
  const log = run.el;
  const busy = runBusy.has(run.path);
  const name = state.repos.find((r) => r.path === run.path)?.name ?? '';
  log.dataset.empty = i?.command ? 'Pulsa Iniciar para ejecutar: ' + i.command : 'Configura cómo arrancar este proyecto en el panel de la derecha (pestaña Run).';
  const ctl = (ic: string, label: string, title: string, action: 'run-start' | 'run-stop' | 'run-restart', cls = ''): HTMLElement =>
    h('button', { class: cls, disabled: busy || !!(i?.running && i.stopping), title, onclick: () => void runProcess(run.path, name, action) }, withIcon(ic, label));
  const copyBtn = h('button', { title: 'Copia el log visible (con el filtro aplicado)' }, withIcon('copy', 'Copiar'));
  copyBtn.addEventListener('click', () => copyRunLog(run, copyBtn));
  const url = i?.running ? i.url : null;
  return h('div', { class: 'graph-wrap' },
    h('div', { class: 'runbar' },
      h('div', { class: 'runbar-l' },
        h('button', { onclick: backToGraph, title: 'Volver al historial (Esc)', 'aria-label': 'Volver al historial' }, icon('arrow-left')),
        runStatus(i),
        h('code', { class: 'rcmd', title: 'Comando' }, i?.runCommand ?? i?.command ?? '')),
      h('div', { class: 'runbar-r' },
        url ? h('a', { class: 'btnlink ropen', href: url, target: '_blank', rel: 'noopener noreferrer', title: 'Abrir ' + url + ' en tu navegador' },
          withIcon('external-link', 'Abrir ' + url.replace(/^https?:\/\//, ''))) : null,
        i?.running
          ? [ctl('rotate-cw', 'Reiniciar', 'Detiene y vuelve a lanzar el proceso', 'run-restart'), ctl('square', 'Detener', 'Cierra el proceso y todos sus hijos', 'run-stop', 'danger')]
          : i?.command ? ctl('play', 'Iniciar', 'Ejecuta: ' + i.command, 'run-start', 'primary') : null)),
    h('div', { class: 'runtools' },
      run.filterEl,
      h('span', { id: 'run-count', class: 'rcount' }),
      h('span', { class: 'spacer' }),
      copyBtn,
      h('button', { title: 'Borra el log', onclick: () => { run.el.replaceChildren(); void act('Limpiar', 'run-clear', null).then(() => pollRun()); } }, withIcon('trash', 'Limpiar')),
      h('button', { title: 'Cambiar el comando con el que arranca este proyecto', onclick: () => { const el = document.getElementById('run-cmd') as HTMLInputElement | null; el?.focus(); el?.select(); } }, withIcon('settings', 'Configurar'))),
    log);
}

async function runAction(label: string, action: string, busyText?: string): Promise<void> {
  await act(label, action, null, busyText);
  void pollRun();
}

function runTab(s: RepoStatus): HTMLElement {
  const run = ensureRun();
  const i = run.info;
  const saved = i?.command ?? '';
  const input = h('input', {
    type: 'text', id: 'run-cmd', spellcheck: false, placeholder: i?.suggested ?? 'Comando (p. ej. npm run dev)',
    onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') void saveRunCommand(run); else if (e.key === 'Escape' && (run.cmd ?? saved) !== saved) { e.stopPropagation(); resetRunCommand(run); } },
  });
  input.value = run.cmd ?? saved;
  const save = h('button', { class: 'primary', onclick: () => void saveRunCommand(run), title: 'Guardar el comando para este repo (Enter)' }, 'Guardar');
  const reset = h('button', {
    onclick: () => resetRunCommand(run), title: saved ? `Volver al comando guardado: ${saved}` : 'Vaciar el campo (no hay comando guardado)',
  }, withIcon('rotate-ccw', 'Restablecer'));
  // Los botones se habilitan según lo escrito, sin repintar el panel (así no se pierde el foco al teclear).
  const sync = (): void => { const dirty = input.value.trim() !== saved; save.disabled = !dirty; reset.disabled = !dirty; };
  input.addEventListener('input', () => { run.cmd = input.value; sync(); });
  sync();
  input.classList.add('mono');
  return h('div', { class: 'tabbody runcfg' },
    h('h4', { class: 'cfg-t' }, icon('settings', 14), 'Cómo arrancar este proyecto'),
    h('label', { class: 'cfg-l', for: 'run-cmd' }, 'Comando'),
    input,
    i?.suggested && i.suggested !== (run.cmd ?? saved).trim()
      ? h('button', { class: 'linkish cfg-sug', title: 'Detectado en package.json', onclick: () => { run.cmd = i.suggested; renderMain(); document.getElementById('run-cmd')?.focus(); } }, `Usar el sugerido: ${i.suggested}`) : null,
    h('div', { class: 'cbtns' }, save, reset),
    h('dl', { class: 'cfg-info' },
      h('dt', null, 'Carpeta'), h('dd', { class: 'mono', title: s.branch ? cur() : '' }, cur()),
      h('dt', null, 'Estado'), h('dd', null, i?.running ? `En ejecución desde ${ago(i.startedAt ?? Date.now())} (PID ${i.pid})` : 'Detenido'),
      i?.url ? [h('dt', null, 'Dirección'), h('dd', null, h('a', { class: 'rlink', href: i.url, target: '_blank', rel: 'noopener noreferrer' }, i.url))] : null),
    h('div', { class: 'chelp' },
      'Se ejecuta en la carpeta del repo con tu shell, como en una terminal. Las direcciones que imprima (p. ej. localhost:3000) se abren con un clic. ',
      'Los procesos se cierran al salir de la app; no reciben teclado.'));
}

function resetRunCommand(run: RunState): void {
  run.cmd = run.info?.command ?? '';
  renderMain();
  document.getElementById('run-cmd')?.focus();
}

async function saveRunCommand(run: RunState): Promise<void> {
  const command = (run.cmd ?? '').trim();
  if (command === (run.info?.command ?? '')) return;
  if (command && !confirm(`Se guardará este comando para este repo y se ejecutará en tu máquina al pulsar Iniciar:\n\n${command}\n\n¿Continuar?`)) return;
  if (!(await act('Guardar comando', 'run-config', { command }))) return;
  if (run.info) run.info.command = command;
  run.cmd = command;
  renderMain();
  void pollRun();
}

// ---------- Env ----------
const envDirty = (): boolean => !!state.env && !state.env.loading && !state.env.error && state.env.content !== state.env.original;
const confirmDiscardEnv = (): boolean => !envDirty() || confirm(`Hay cambios sin guardar en ${state.env!.file}.\n¿Descartarlos?`);

async function loadEnvFiles(): Promise<void> {
  const p = state.current;
  if (!p) return;
  try {
    const r = await api<{ files: EnvFile[] }>('/api/env-files?' + qs({ path: p }));
    if (state.current !== p) return;
    state.envFiles = r.files;
  } catch (e) { showMsg('No se pudieron listar los .env:\n' + errMsg(e), hintOf(e)); state.envFiles = []; }
  if (state.tab === 'env') renderMain();
}

async function openEnv(file: string): Promise<void> {
  if (!confirmDiscardEnv()) return;
  state.view = 'env'; state.env = { file, original: '', content: '', ignored: true, loading: true };
  renderMain();
  try {
    const r = await api<EnvContent>('/api/env?' + qs({ path: cur(), file }));
    state.env = { file: r.file, original: r.content, content: r.content, ignored: r.ignored };
  } catch (e) { state.env = { file, original: '', content: '', ignored: true, error: errMsg(e) }; }
  if (state.view === 'env') renderMain();
}

async function saveEnv(): Promise<void> {
  const e = state.env;
  if (!e || state.busy) return;
  state.busy = true;
  try {
    const r = await api<EnvContent>('/api/env-save', { method: 'POST', body: { path: cur(), file: e.file, content: e.content } });
    state.env = { file: r.file, original: r.content, content: r.content, ignored: r.ignored };
    void loadEnvFiles();
  } catch (err) { showMsg('Guardar falló:\n' + errMsg(err), hintOf(err)); }
  state.busy = false;
  renderMain();
}

async function createEnv(): Promise<void> {
  const name = state.newEnv.trim();
  if (!name) return;
  if (!confirmDiscardEnv()) return;
  if (state.envFiles?.some((f) => f.file === name)) { state.newEnv = ''; await openEnv(name); return; }
  state.newEnv = '';
  state.view = 'env'; state.env = { file: name, original: '', content: '', ignored: true };
  renderMain();
}

function envTab(): HTMLElement {
  const files = state.envFiles;
  const input = h('input', {
    type: 'text', id: 'new-env', placeholder: 'Nuevo archivo (.env.local)', spellcheck: false,
    oninput: (e: Event) => { state.newEnv = (e.target as HTMLInputElement).value; },
    onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') void createEnv(); },
  });
  input.value = state.newEnv;
  return h('div', { class: 'tabbody' },
    h('div', { class: 'inline' }, input, h('button', { class: 'primary', onclick: () => void createEnv() }, 'Crear')),
    files === null ? h('div', { class: 'clean' }, 'Cargando…')
      : files.length ? files.map((f) => h('div', { class: 'brow', title: f.ignored ? 'Ignorado por git' : '⚠ git NO lo ignora: podrías subirlo por accidente' },
          h('div', { class: 'bmain clickable', onclick: () => void openEnv(f.file) },
            h('span', { class: 'bname mono' }, f.file),
            f.ignored ? null : h('span', { class: 'ind err' }, 'no ignorado'))))
      : h('div', { class: 'clean' }, 'No hay archivos .env en este repo'));
}

function renderEnv(e: EnvEdit): HTMLElement {
  const dirty = envDirty();
  const ta = h('textarea', {
    id: 'env-text', class: 'mono env-text', spellcheck: false, wrap: 'off', disabled: !!e.loading || !!e.error,
    oninput: (ev: Event) => { e.content = (ev.target as HTMLTextAreaElement).value; },
    onkeydown: (ev: KeyboardEvent) => { if (ev.key === 's' && (ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); ev.stopPropagation(); void saveEnv(); } },
  });
  ta.value = e.content;
  return h('div', { class: 'graph-wrap' },
    h('div', { class: 'diff-head' },
      h('button', { onclick: backToGraph, title: 'Volver al grafo (Esc)' }, withIcon('arrow-left', 'Grafo')),
      h('strong', { class: 'mono' }, e.file),
      e.original === '' && !e.loading && !e.error && !dirty ? h('span', { class: 'pill' }, 'nuevo') : null,
      e.ignored ? h('span', { class: 'pill' }, 'ignorado por git') : h('span', { class: 'pill up', title: 'Añádelo a .gitignore para no subir secretos' }, '⚠ git no lo ignora'),
      h('span', { class: 'spacer' }),
      dirty ? h('button', { onclick: () => { e.content = e.original; renderMain(); } }, 'Descartar') : null,
      h('button', { class: 'primary', disabled: !dirty && e.original !== '' || !!e.loading || !!e.error, onclick: () => void saveEnv(), title: 'Guardar (Ctrl+S)' }, dirty ? 'Guardar' : 'Guardado')),
    e.error ? h('div', { class: 'clean' }, '⚠ ' + e.error) : e.loading ? h('div', { class: 'clean' }, 'Cargando…') : ta);
}

// ---------- Rebase ----------
function rebaseBanner(s: RepoStatus): HTMLElement | null {
  if (!s.rebasing) return null;
  const n = s.conflicts.length;
  return h('div', { class: 'banner' },
    h('span', null, n
      ? `⚠ Rebase en curso: ${n} archivo(s) con conflicto. Resuélvelos en tu editor, márcalos como resueltos (+) y pulsa Continuar.`
      : 'Rebase en curso sin conflictos pendientes: pulsa Continuar.'),
    h('button', { disabled: n > 0, onclick: () => void rebaseStep('Continuar rebase', 'rebase-continue') }, 'Continuar rebase'),
    h('button', { onclick: () => void rebaseStep('Omitir commit', 'rebase-skip'), title: 'Descarta el commit que está aplicando' }, 'Omitir commit'),
    h('button', {
      onclick: () => { if (confirm('¿Abortar el rebase? Vuelves al estado previo.')) void act('Abortar rebase', 'rebase-abort', null); },
    }, 'Abortar rebase'));
}

async function rebaseStep(label: string, action: string, body: object | null = null): Promise<void> {
  const r = await act<RebaseResult>(label, action, body);
  if (r?.conflicts) showMsg('El rebase se detuvo por conflictos.\nResuélvelos, márcalos como resueltos (+) y pulsa Continuar (o aborta el rebase).');
}

async function rebaseOnto(b: Branch, s: RepoStatus): Promise<void> {
  if (!confirm(`¿Rebasar "${s.branch}" sobre "${b.name}"?\nSe reescriben los commits de "${s.branch}"; si ya los subiste, el siguiente push requerirá force.`)) return;
  await rebaseStep('Rebase', 'rebase', { name: b.name });
}

async function pullRebase(s: RepoStatus): Promise<void> {
  if (!confirm(`¿Pull --rebase de "${s.upstream}"?${s.ahead ? `\nTus ${s.ahead} commit(s) sin subir se reaplican encima.` : ''}`)) return;
  await rebaseStep('Pull --rebase', 'pull-rebase');
}

// ---------- Ramas ----------
async function mergeInto(b: Branch, s: RepoStatus): Promise<void> {
  if (!confirm(`¿Fusionar "${b.name}" en "${s.branch}"?`)) return;
  const r = await act<MergeResult>('Merge', 'merge', { name: b.name });
  if (r?.conflicts) showMsg('El merge tiene conflictos.\nResuélvelos, márcalos como resueltos y haz commit (o aborta el merge).');
}

async function deleteBranch(b: Branch): Promise<void> {
  if (!confirm(`¿Eliminar la rama local "${b.name}"?`)) return;
  const call = (force: boolean): Promise<unknown> => api('/api/branch-delete', { method: 'POST', body: { path: cur(), name: b.name, force } });
  try { await call(false); }
  catch (e) {
    if (/not fully merged/.test(errMsg(e))) {
      if (confirm(`"${b.name}" tiene commits que no están en ninguna otra rama.\n¿Eliminarla de todos modos? Esos commits se perderán.`)) {
        try { await call(true); } catch (e2) { showMsg('Eliminar falló:\n' + errMsg(e2), hintOf(e2)); }
      }
    } else showMsg('Eliminar falló:\n' + errMsg(e), hintOf(e));
  }
  await refreshAll();
}

function branchRow(b: Branch, s: RepoStatus): HTMLElement {
  return h('div', { class: 'brow' + (b.current ? ' cur' : ''), title: `${b.name}\n${b.hash} ${b.subject}` },
    h('div', { class: 'bmain' },
      h('span', { class: 'bname mono' }, (b.current ? '● ' : '') + b.name),
      b.ahead ? h('span', { class: 'ind up', title: 'Commits sin subir' }, [icon('arrow-up', 12), String(b.ahead)]) : null,
      b.behind ? h('span', { class: 'ind down', title: 'Commits por bajar' }, [icon('arrow-down', 12), String(b.behind)]) : null,
      b.gone ? h('span', { class: 'ind err', title: 'Su rama remota ya no existe' }, 'sin remoto') : null),
    h('div', { class: 'bsub' }, b.subject),
    b.current ? null : h('div', { class: 'bact' },
      h('button', { class: 'mini', onclick: () => void act('Cambiar de rama', 'branch-switch', { name: b.name }), title: b.kind === 'remote' ? 'Crea una rama local que siga a esta' : 'git switch' }, 'Cambiar'),
      h('button', { class: 'mini', onclick: () => void mergeInto(b, s), disabled: s.merging || s.rebasing, title: `Fusionar ${b.name} en ${s.branch}` }, 'Fusionar'),
      h('button', { class: 'mini', onclick: () => void rebaseOnto(b, s), disabled: s.merging || s.rebasing, title: `Rebasar ${s.branch} sobre ${b.name}` }, 'Rebase'),
      b.kind === 'local' ? h('button', { class: 'mini', onclick: () => void deleteBranch(b), title: 'Eliminar rama local' }, icon('x', 12)) : null));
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
    id: 'new-branch', type: 'text', placeholder: 'Nueva rama desde ' + (s.branch ?? 'HEAD'), autocomplete: 'off',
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
    id: 'stash-msg', type: 'text', placeholder: 'Mensaje (opcional)', autocomplete: 'off',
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
        h('button', { class: 'mini', onclick: () => { if (confirm('¿Eliminar este stash? No se puede deshacer.')) void act('Eliminar stash', 'stash-drop', { hash: x.hash }); }, title: 'Eliminar' }, icon('x', 12)))))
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
      h('button', { onclick: backToGraph }, withIcon('arrow-left', 'Grafo')),
      h('strong', { class: 'mono' }, d.file),
      h('span', { class: 'pill' }, d.kind === 'staged' ? 'preparado' : d.kind === 'untracked' ? 'nuevo' : 'cambios'),
      d.truncated ? h('span', { class: 'pill up' }, 'recortado') : null),
    diffBody(d));
}

// ---------- Detalle de commit ----------
function backToGraph(): void {
  if (state.view === 'env') { if (!confirmDiscardEnv()) return; state.env = null; }
  if (state.view === 'run') { state.view = 'graph'; renderMain(); return; }
  if (state.view === 'commit' && state.commit?.from === 'search' && state.search) { state.view = 'search'; state.commit = null; renderMain(); return; }
  state.view = 'graph'; state.diff = null; state.commit = null; state.search = null; renderMain();
}

async function openCommit(hash: string): Promise<void> {
  const c: CommitView = { hash, patch: null, from: state.view === 'search' ? 'search' : 'graph' };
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
  const back = h('button', { onclick: backToGraph, title: 'Volver al grafo (Esc)' }, withIcon('arrow-left', 'Grafo'));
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

// Historial: «Mi rama» (rama actual y su rama del servidor) o «Todas». Se recuerda entre sesiones.
let graphScope: 'current' | 'all' = (() => { try { return localStorage.getItem('bv.scope') === 'current' ? 'current' : 'all'; } catch { return 'all'; } })();
function setGraphScope(v: 'current' | 'all'): void {
  if (graphScope === v) return;
  graphScope = v;
  try { localStorage.setItem('bv.scope', v); } catch { /* sin localStorage */ }
  void loadRepo();
}

/** «hace 5 min», «hace 3 h», «ayer 15:36», «lun 10:20» (esta semana) o «2 dic» / «2 dic 2025». */
function relTime(ms: number): string {
  const d = new Date(ms), now = new Date();
  const s = (now.getTime() - ms) / 1000;
  if (s < 60) return 'hace un momento';
  if (s < 3600) return `hace ${Math.floor(s / 60)} min`;
  const time = d.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
  const day = (x: Date): number => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day(now) - day(d)) / 86400000);
  if (days === 0) return `hace ${Math.floor(s / 3600)} h`;
  if (days === 1) return `ayer ${time}`;
  if (days < 7) return `${d.toLocaleDateString('es', { weekday: 'short' })} ${time}`;
  return d.toLocaleDateString('es', d.getFullYear() === now.getFullYear() ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' });
}

const dayKey = (ms: number): string => new Date(ms).toDateString();
function dayLabel(ms: number): string {
  const days = Math.round((new Date(new Date().toDateString()).getTime() - new Date(dayKey(ms)).getTime()) / 86400000);
  if (days === 0) return 'Hoy';
  if (days === 1) return 'Ayer';
  return new Date(ms).toLocaleDateString('es', { weekday: 'long', day: 'numeric', month: 'long' });
}

const TYPE_RE = /^([a-z]+)(?:\(([^)]*)\))?(!)?:\s+(.*)$/;
const KNOWN_TYPES = new Set(COMMIT_TYPES.map(([t]) => t));
/** El tipo de Conventional Commits como etiqueta de color y el resto del mensaje aparte. */
function subjectEl(subject: string): HTMLElement {
  const m = TYPE_RE.exec(subject);
  if (!m || !KNOWN_TYPES.has(m[1]!)) return h('span', { class: 'subj' }, subject);
  const [, type, scope, bang, rest] = m;
  const desc = COMMIT_TYPES.find(([t]) => t === type)?.[1] ?? '';
  return h('span', { class: 'subj' },
    h('span', { class: 'ctag t-' + type, title: desc + (bang ? ' · cambio incompatible' : '') }, type + (bang ? '!' : '')),
    scope ? h('span', { class: 'cscope' }, scope) : null,
    h('span', { class: 'srest' }, rest));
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

  // Cada fila mide lo mismo que su tramo del grafo (SVG): el cambio de día se marca con una línea y una etiqueta, sin filas extra.
  const rows = h('div', { class: 'rows' }, g.rows.map((r, n) => {
    const newDay = n === 0 || dayKey(g.rows[n - 1]!.time) !== dayKey(r.time);
    return h('div', { class: 'crow ' + r.state + (newDay && n > 0 ? ' newday' : ''), title: `${r.hash}\n${r.author} · ${ago(r.time)}`, onclick: () => void openCommit(r.hash) },
      newDay ? h('span', { class: 'daytag' }, dayLabel(r.time)) : null,
      r.refs.map((f) => h('span', { class: 'badge ' + (f.type === 'branch' ? (f.current ? 'cur' : 'branch') : f.type === 'head' ? 'cur' : f.type) }, f.type === 'tag' ? '🏷 ' + f.name : f.name)),
      subjectEl(r.subject),
      h('span', { class: 'meta' }, h('span', { class: 'author' }, r.author), h('span', { class: 'when' }, relTime(r.time)), h('span', { class: 'mono hash' }, r.hash.slice(0, 7))));  // el hash se oculta si no cabe (sigue en el tooltip)
  }));

  const hasRemote = g.remotes.length > 0;
  const legend = h('div', { class: 'legend' },
    h('span', { title: 'Commits que existen en esta computadora pero no en el servidor, contando todas las ramas' },
      h('span', { class: 'lg up' }, '◉'), ' Solo en tu computadora', hasRemote && g.counts.unpushed ? ` (${g.counts.unpushed})` : ''),
    hasRemote ? h('span', { title: 'Commits que ya están en el servidor pero aún no traes, contando todas las ramas' },
      h('span', { class: 'lg down' }, '◌'), ' Solo en el servidor', g.counts.unpulled ? ` (${g.counts.unpulled})` : '') : null,
    h('span', null, h('span', { class: 'lg' }, '●'), hasRemote ? ' En ambos' : ' Commit'),
    h('span', { class: 'spacer' }),
    h('span', { class: 'seg', role: 'group', 'aria-label': 'Qué ramas mostrar' },
      h('button', { class: graphScope === 'current' ? 'on' : '', 'aria-pressed': String(graphScope === 'current'), title: 'Solo tu rama actual y su rama del servidor', onclick: () => setGraphScope('current') }, 'Mi rama'),
      h('button', { class: graphScope === 'all' ? 'on' : '', 'aria-pressed': String(graphScope === 'all'), title: 'Todas las ramas, locales y del servidor', onclick: () => setGraphScope('all') }, 'Todas')));

  return h('div', { class: 'graph-wrap' }, legend,
    h('div', { class: 'graph-scroll' }, root, rows),
    g.hasMore ? h('button', { class: 'more', onclick: () => { state.limit += 500; void loadRepo(); } }, 'Cargar más commits') : null);
}

// ---------- Búsqueda de commits ----------
function searchBox(): HTMLElement {
  const input = h('input', {
    id: 'commit-search', type: 'search', placeholder: 'Buscar commits…  ( / )', autocomplete: 'off',
    title: 'Busca por mensaje, autor o hash en todas las ramas. Enter para buscar',
    oninput: (e: Event) => { state.searchText = (e.target as HTMLInputElement).value; },
    onkeydown: (e: KeyboardEvent) => {
      if (e.key === 'Enter') void runSearch(state.searchText);
      else if (e.key === 'Escape') { e.stopPropagation(); state.searchText = ''; if (state.view === 'search') backToGraph(); else (e.target as HTMLElement).blur(); renderMain(); }
    },
  });
  input.value = state.searchText;
  return input;
}

async function runSearch(raw: string): Promise<void> {
  const q = raw.trim();
  if (!q) { if (state.view === 'search') backToGraph(); return; }
  const sv: SearchView = { q, loading: true };
  state.search = sv; state.view = 'search'; state.commit = null;
  renderMain();
  try { sv.hits = (await api<{ hits: SearchHit[] }>('/api/search?' + qs({ path: cur(), q }))).hits; }
  catch (e) { sv.error = errMsg(e); }
  sv.loading = false;
  if (state.search === sv) renderMain();
}

function renderSearch(sv: SearchView): HTMLElement {
  const rows = sv.loading ? h('div', { class: 'clean' }, 'Buscando…')
    : sv.error ? h('div', { class: 'clean' }, '⚠ ' + sv.error)
    : !sv.hits?.length ? h('div', { class: 'clean' }, 'Sin resultados')
    : sv.hits.map((r) => h('div', { class: 'crow hit', title: r.hash, onclick: () => void openCommit(r.hash) },
        h('span', { class: 'mono hash' }, r.hash.slice(0, 7)),
        r.refs.map((f) => h('span', { class: 'badge ' + (f.type === 'branch' ? (f.current ? 'cur' : 'branch') : f.type === 'head' ? 'cur' : f.type) }, f.type === 'tag' ? '🏷 ' + f.name : f.name)),
        h('span', { class: 'subj' }, r.subject),
        h('span', { class: 'meta' }, h('span', null, r.author), h('span', null, ago(r.time)))));
  return h('div', { class: 'graph-wrap' },
    h('div', { class: 'diff-head' }, h('button', { onclick: backToGraph, title: 'Volver al grafo (Esc)' }, withIcon('arrow-left', 'Grafo')),
      h('strong', null, `Resultados para "${sv.q}"`), sv.hits ? h('span', { class: 'pill' }, sv.hits.length >= 200 ? '200+' : sv.hits.length) : null),
    h('div', { class: 'graph-scroll hits' }, h('div', { class: 'rows' }, rows)));
}

// ---------- Tablero multi-repo ----------
function toggleBoard(): void {
  state.board = !state.board;
  if (state.board) renderMain();
  else if (state.current) { if (state.status) renderMain(); void loadRepo(); }
  else $('#main').replaceChildren(h('div', { class: 'empty' }, 'Agrega un repo con el botón + para empezar.'));
}

async function boardAction(r: RepoEntry, action: 'fetch' | 'pull' | 'push'): Promise<void> {
  if (state.boardBusy.includes(r.path)) return;
  state.boardBusy.push(r.path); renderMain();
  try { await api('/api/' + action, { method: 'POST', body: { path: r.path } }); }
  catch (e) { showMsg(`${r.name}: ${action} falló:\n${errMsg(e)}`, hintOf(e)); }
  state.boardBusy = state.boardBusy.filter((x) => x !== r.path);
  await loadRepos().catch(() => {});
  renderMain();
}

async function fetchEveryRepo(): Promise<void> {
  const queue = state.repos.filter((r) => !('error' in r));
  const worker = async (): Promise<void> => { for (let r = queue.shift(); r; r = queue.shift()) await boardAction(r, 'fetch'); };
  await Promise.all([worker(), worker(), worker()]); // de 3 en 3, para no saturar la red
}

function renderBoard(): void {
  const pending = (r: RepoEntry): boolean => 'error' in r || r.changes > 0 || r.ahead > 0 || r.behind > 0;
  const all = state.repos;
  const rows = state.boardOnlyPending ? all.filter(pending) : all;
  const nDirty = all.filter((r) => !('error' in r) && r.changes > 0).length;
  const nUp = all.filter((r) => !('error' in r) && r.ahead > 0).length;
  const nDown = all.filter((r) => !('error' in r) && r.behind > 0).length;
  const check = h('input', { type: 'checkbox', checked: state.boardOnlyPending, onchange: (e: Event) => { state.boardOnlyPending = (e.target as HTMLInputElement).checked; renderMain(); } });
  const head = h('div', { class: 'head' },
    h('h2', null, 'Tablero'),
    h('span', { class: 'path' }, `${all.length} repos · ${nDirty} con cambios sin commit · ${nUp} con commits por subir · ${nDown} con commits por traer`),
    h('span', { class: 'spacer' }),
    h('label', { class: 'chk inl' }, check, ' Solo con pendientes'),
    h('button', { onclick: () => void fetchEveryRepo(), disabled: state.boardBusy.length > 0, title: 'git fetch en todos los repos' }, withIcon('refresh-cw', 'Buscar cambios en todos')),
    h('button', { onclick: () => toggleBoard(), title: 'Cerrar el tablero (Esc)' }, 'Cerrar'));
  const cell = (cls: string, ...k: Kid[]): HTMLElement => h('td', { class: cls }, ...k);
  const body = rows.map((r) => {
    const busy = state.boardBusy.includes(r.path);
    if ('error' in r) return h('tr', { class: 'err' }, cell('', h('b', null, r.name)), h('td', { colspan: 6, class: 'ind err' }, '⚠ ', r.error.split('\n')[0]));
    const clean = !pending(r);
    // Estado en palabras: qué tiene pendiente este repo frente al servidor.
    const state_ = r.conflicts ? h('span', { class: 'ind err' }, `⚠ ${r.conflicts} en conflicto`)
      : clean ? h('span', { class: 'ok' }, '✓ Al día')
      : !r.hasUpstream ? h('span', { class: 'ind up', title: 'La rama no está conectada con una rama del servidor (sin publicar o sin remoto)' }, 'Sin rama en el servidor')
      : r.ahead && r.behind ? h('span', { class: 'ind up' }, 'Cambios en los dos lados')
      : r.behind ? h('span', { class: 'ind down' }, 'Hay cambios por traer')
      : r.ahead ? h('span', { class: 'ind up' }, 'Hay commits por subir')
      : h('span', { class: 'ind dirty' }, 'Cambios sin commit');
    return h('tr', { class: 'brd' + (clean ? '' : ' pend'), onclick: () => { state.board = false; void selectRepo(r.path); } },
      cell('', h('b', null, r.name), h('div', { class: 'path mono' }, r.path)),
      cell('mono', r.branch ?? '—', r.running ? [' ', runChip(r)] : null),
      cell('', state_),
      cell('n', r.changes ? h('span', { class: 'ind dirty' }, String(r.changes)) : h('span', { class: 'zero' }, '—')),
      cell('n', r.ahead ? h('span', { class: 'ind up' }, [icon('arrow-up', 12), String(r.ahead)]) : h('span', { class: 'zero' }, '—')),
      cell('n', r.behind ? h('span', { class: 'ind down' }, [icon('arrow-down', 12), String(r.behind)]) : h('span', { class: 'zero' }, '—')),
      h('td', { class: 'acts', onclick: (e: Event) => e.stopPropagation() },
        h('button', { class: 'mini', disabled: busy, onclick: () => void boardAction(r, 'fetch'), title: 'git fetch: revisa si hay cambios nuevos en el servidor' }, busy ? '…' : 'Revisar'),
        h('button', { class: 'mini', disabled: busy || !r.behind || !r.hasUpstream, onclick: () => void boardAction(r, 'pull'), title: 'git pull --ff-only' }, 'Traer'),
        h('button', { class: 'mini', disabled: busy || !r.ahead, onclick: () => void boardAction(r, 'push'), title: 'git push' }, 'Subir')));
  });
  const table = h('table', { class: 'board' },
    h('thead', null, h('tr', null, h('th', null, 'Repo'), h('th', null, 'Rama'), h('th', null, 'Estado'),
      h('th', { class: 'n', title: 'Archivos modificados sin commit' }, 'Sin commit'), h('th', { class: 'n', title: 'Commits que aún no subes' }, 'Por subir'),
      h('th', { class: 'n', title: 'Commits nuevos en el servidor' }, 'Por traer'), h('th', null, ''))),
    h('tbody', null, body));
  paint(head, h('div', { class: 'boardwrap' }, rows.length ? table : h('div', { class: 'clean' }, state.repos.length ? '✓ Todo al día' : 'Agrega un repo con el botón + para empezar.')));
}

// ---------- Refresco automático ----------
const helpDlg = $<HTMLDialogElement>('#dlg-help');
const curVersion = (): string | undefined => {
  const r = state.repos.find((x) => x.path === state.current);
  return r && 'version' in r ? r.version : undefined;
};
let polling = false;
/** Cada pocos segundos relee los resúmenes (barato) y recarga el repo abierto solo si algo cambió. */
async function poll(): Promise<void> {
  if (polling || !state.auto || document.hidden || state.busy || state.boardBusy.length || dlg.open || helpDlg.open || msgDlg.open) return;
  polling = true;
  try {
    const before = curVersion();
    await loadRepos();
    if (state.board) renderMain();
    else if (state.current && curVersion() !== before) await loadRepo();
  } catch { /* se reintenta en el siguiente ciclo */ } finally { polling = false; }
}
setInterval(() => void poll(), 5000);
setInterval(() => { if (!document.hidden) void pollRun(); }, 1000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) void poll(); });

try { state.auto = localStorage.getItem('bv.auto') !== '0'; } catch { /* sin localStorage */ }
const autoBox = $<HTMLInputElement>('#auto-refresh');
autoBox.checked = state.auto;
autoBox.onchange = () => { state.auto = autoBox.checked; try { localStorage.setItem('bv.auto', state.auto ? '1' : '0'); } catch { /* sin localStorage */ } };

$('#repo-filter').addEventListener('input', (e) => { state.repoFilter = (e.target as HTMLInputElement).value; renderSidebar(); });
for (const [id, ic] of [['btn-help', 'circle-help'], ['btn-board', 'layout-grid'], ['btn-refresh-all', 'refresh-cw'], ['btn-add', 'plus']] as const) $('#' + id).replaceChildren(icon(ic, 15));
$('#btn-board').onclick = () => toggleBoard();
$('#btn-help').onclick = () => helpDlg.showModal();

// ---------- Aviso de versión nueva ----------
async function checkUpdate(): Promise<void> {
  const box = $('#update-note');
  try {
    const u = await api<UpdateInfo>('/api/update');
    const latest = u.latest;
    let dismissed = '';
    try { dismissed = localStorage.getItem('bv.dismissed') ?? ''; } catch { /* sin localStorage */ }
    if (!u.available || !latest || !u.url || latest === dismissed) { box.hidden = true; return; }
    box.replaceChildren(
      h('div', { class: 'un-t' }, `Versión nueva: ${latest}`),
      h('div', { class: 'un-s' }, `Tienes la ${u.current}`),
      h('div', { class: 'un-a' },
        h('a', { class: 'btnlink', href: u.url, target: '_blank', rel: 'noopener noreferrer' }, 'Descargar'),
        h('button', { class: 'mini', onclick: () => { try { localStorage.setItem('bv.dismissed', latest); } catch { /* sin localStorage */ } box.hidden = true; } }, 'Ahora no')));
    box.hidden = false;
  } catch { box.hidden = true; /* sin conexión: sin aviso */ }
}

const updatesBox = $<HTMLInputElement>('#set-updates');
api<Settings>('/api/settings').then((s) => { updatesBox.checked = s.checkUpdates; }, () => { /* se queda como está */ });
updatesBox.onchange = async () => {
  try { await api<Settings>('/api/settings', { method: 'POST', body: { checkUpdates: updatesBox.checked } }); } catch (e) { showMsg(errMsg(e), hintOf(e)); }
  await checkUpdate();
};
void checkUpdate();
setInterval(() => void checkUpdate(), 6 * 60 * 60 * 1000);

// ---------- Atajos de teclado ----------
function moveRepo(delta: number): void {
  const i = state.repos.findIndex((r) => r.path === state.current);
  const next = state.repos[(i + delta + state.repos.length) % state.repos.length];
  if (next && state.repos.length) void selectRepo(next.path);
}

document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || dlg.open || helpDlg.open || msgDlg.open) return;
  if (e.key === 'Escape') {
    if (state.board) toggleBoard();
    else if (state.view !== 'graph') backToGraph();
    return;
  }
  const t = e.target;
  if ((t instanceof HTMLInputElement && !['checkbox', 'button'].includes(t.type)) || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) return;
  const tabs = ['changes', 'branches', 'stash', 'env', 'run'] as const;
  switch (e.key) {
    case '/': e.preventDefault(); if (!state.board) document.getElementById('commit-search')?.focus(); break;
    case 'r': void refreshAll(); break;
    case 'f': if (state.current && !state.board) void doFetch(); break;
    case 'b': toggleBoard(); break;
    case 'g': if (!state.board && state.view !== 'graph') backToGraph(); break;
    case '1': case '2': case '3': case '4': case '5': if (!state.board) setTab(tabs[Number(e.key) - 1]!); break;
    case '[': moveRepo(-1); break;
    case ']': moveRepo(1); break;
    case '?': helpDlg.showModal(); break;
  }
});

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
window.addEventListener('focus', () => { if (state.repos.length) refreshAll().catch(() => {}); });

loadRepos().catch((e: unknown) => $('#main').replaceChildren(h('div', { class: 'empty' }, '⚠ ' + errMsg(e))));
