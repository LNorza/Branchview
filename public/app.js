'use strict';
const state = { repos: [], current: null, status: null, graph: null, limit: 300, view: 'graph', diff: null, drafts: {} };
const $ = (s) => document.querySelector(s);

// Crea elementos sin innerHTML: nombres de archivos y mensajes de commit nunca se interpretan como HTML.
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) el.append(k.nodeType ? k : document.createTextNode(String(k)));
  return el;
}

async function api(url, opts = {}) {
  const init = { method: opts.method || 'GET', headers: {} };
  if (init.method !== 'GET') {
    init.headers['X-Requested-With'] = 'gitpanel';
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(opts.body || {});
  }
  const r = await fetch(url, init);
  const data = await r.json().catch(() => ({}));
  if (r.status === 404 && data.error === 'No encontrado') throw new Error('El servidor no reconoce esta acción: probablemente corre una versión anterior. Reinícialo (Ctrl+C y npm start).');
  if (!r.ok) throw new Error(data.error || `Error ${r.status}`);
  return data;
}
const qs = (o) => new URLSearchParams(o).toString();

// ---------- Sidebar ----------
async function loadRepos() {
  const { repos } = await api('/api/repos');
  state.repos = repos;
  renderSidebar();
  if (!state.current && repos.length) {
    let last = null;
    try { last = localStorage.getItem('gp.last'); } catch {}
    selectRepo((repos.find((r) => r.path === last) || repos[0]).path);
  } else if (state.current && !repos.some((r) => r.path === state.current)) {
    state.current = null;
    $('#main').replaceChildren(h('div', { class: 'empty' }, 'Agrega un repo con ＋ para empezar.'));
  }
}

function renderSidebar() {
  const ul = $('#repo-list');
  ul.replaceChildren(...state.repos.map((r) => {
    const sub = r.error
      ? h('span', { class: 'ind err' }, '⚠ ', r.error.split('\n')[0])
      : [
          h('span', { class: 'branch mono', title: r.branch }, r.branch || '—'),
          r.changes ? h('span', { class: 'ind dirty', title: 'Cambios sin commit' }, `● ${r.changes}`) : null,
          r.ahead ? h('span', { class: 'ind up', title: 'Commits sin subir' }, `↑${r.ahead}`) : null,
          r.behind ? h('span', { class: 'ind down', title: 'Commits por bajar' }, `↓${r.behind}`) : null,
        ];
    return h('li', { class: r.path === state.current ? 'active' : '', title: r.path, onclick: () => selectRepo(r.path) },
      h('div', { class: 'r-name' }, r.name),
      h('div', { class: 'r-sub' }, sub),
      h('button', { class: 'r-x', title: 'Quitar de la lista (no borra nada)', onclick: (e) => { e.stopPropagation(); removeRepo(r); } }, '×'));
  }));
}

async function removeRepo(r) {
  if (!confirm(`¿Quitar "${r.name}" de la lista?\nNo se borra nada en disco.`)) return;
  await api('/api/repos', { method: 'DELETE', body: { path: r.path } });
  if (state.current === r.path) state.current = null;
  await loadRepos();
}

// ---------- Repo ----------
async function selectRepo(p) {
  state.current = p; state.limit = 300; state.view = 'graph'; state.diff = null;
  try { localStorage.setItem('gp.last', p); } catch {}
  renderSidebar();
  await loadRepo();
}

async function loadRepo() {
  const p = state.current;
  if (!p) return;
  try {
    const [status, graph] = await Promise.all([
      api('/api/status?' + qs({ path: p })),
      api('/api/graph?' + qs({ path: p, limit: state.limit })),
    ]);
    if (state.current !== p) return;
    state.status = status; state.graph = graph;
    renderMain();
  } catch (e) {
    $('#main').replaceChildren(h('div', { class: 'empty' }, '⚠ ' + e.message));
  }
}

async function refreshAll() {
  await loadRepos();
  await loadRepo();
}

function renderMain() {
  const repo = state.repos.find((r) => r.path === state.current);
  const s = state.status;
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
    h('button', { id: 'btn-fetch', onclick: doFetch, title: 'git fetch --all --prune: actualiza lo que sabemos del remoto' }, 'Fetch'),
    h('button', { onclick: () => act('Pull', 'pull', null, 'Pull…'), disabled: !s.hasUpstream, title: s.hasUpstream ? 'git pull --ff-only: solo avanza si no hay divergencia' : 'La rama no tiene upstream' }, s.behind ? `Pull ↓${s.behind}` : 'Pull'),
    h('button', { onclick: () => act('Push', 'push', null, 'Push…'), disabled: s.hasUpstream && !s.ahead, title: s.hasUpstream ? 'git push' : 'Publica la rama y configura su upstream' }, s.ahead ? `Push ↑${s.ahead}` : 'Push'),
    h('button', { onclick: refreshAll, title: 'Releer estado local' }, '⟳'));

  const center = state.view === 'diff' ? renderDiff() : renderGraph();
  const body = h('div', { class: 'body' }, center, renderChanges());
  $('#main').replaceChildren(head, body);
}

async function doFetch() {
  const b = $('#btn-fetch');
  b.disabled = true; b.textContent = 'Fetch…';
  try { await api('/api/fetch', { method: 'POST', body: { path: state.current } }); }
  catch (e) { alert('Fetch falló:\n' + e.message); }
  await refreshAll();
}

// Ejecuta una acción de escritura sobre el repo actual, muestra el error si falla y refresca.
async function act(label, action, body, busyText) {
  if (state.busy) return;
  state.busy = true;
  const b = document.activeElement;
  if (busyText && b && b.tagName === 'BUTTON') { b.disabled = true; b.textContent = busyText; }
  try { await api('/api/' + action, { method: 'POST', body: { path: state.current, ...body } }); }
  catch (e) { alert(`${label} falló:\n${e.message}`); }
  state.busy = false;
  await refreshAll();
}

// ---------- Cambios ----------
const STATUS_LABEL = { M: 'modificado', A: 'agregado', D: 'eliminado', R: 'renombrado', C: 'copiado', T: 'tipo cambiado', U: 'conflicto', '?': 'sin seguimiento' };

function section(title, files, kind, headBtn) {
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
      return h('div', { class: 'file', title: `${f.file} — ${STATUS_LABEL[f.status] || f.status}`, onclick: () => openDiff(f.file, kind) },
        h('span', { class: 'st ' + st }, f.status),
        h('span', { class: 'fn' }, h('span', { class: 'dir' }, dir), name),
        h('button', {
          class: 'mini fbtn', title: staged ? 'Quitar de preparados' : 'Preparar (stage)',
          onclick: (e) => { e.stopPropagation(); act(staged ? 'Unstage' : 'Stage', staged ? 'unstage' : 'stage', { files: paths }); },
        }, staged ? '−' : '+'));
    }));
}

function commitBox() {
  const n = state.status.staged.length;
  const key = state.current;
  const ta = h('textarea', {
    id: 'commit-msg', rows: 3, placeholder: 'Mensaje del commit (Ctrl+Enter para confirmar)',
    oninput: (e) => { state.drafts[key] = e.target.value; },
    onkeydown: (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); doCommit(); } },
  });
  ta.value = state.drafts[key] || '';
  return h('div', { class: 'commit' }, ta,
    h('button', { class: 'primary', disabled: n === 0, onclick: doCommit, title: n ? 'Commit de los archivos preparados' : 'Prepara archivos con +' },
      n ? `Commit (${n})` : 'Commit'));
}

async function doCommit() {
  const msg = (state.drafts[state.current] || '').trim();
  if (!msg) return alert('Escribe un mensaje para el commit.');
  if (state.busy) return;
  state.busy = true;
  try {
    await api('/api/commit', { method: 'POST', body: { path: state.current, message: msg } });
    delete state.drafts[state.current];
  } catch (e) { alert('Commit falló:\n' + e.message); }
  state.busy = false;
  await refreshAll();
}

function renderChanges() {
  const s = state.status;
  const total = s.staged.length + s.unstaged.length + s.untracked.length + s.conflicts.length;
  const files = (list) => list.flatMap((f) => (f.orig ? [f.file, f.orig] : [f.file]));
  const stageBtn = (list) => ({ label: 'Preparar todo', title: 'Stage de todos los de esta sección', fn: () => act('Stage', 'stage', { files: files(list) }) });
  return h('div', { class: 'changes' },
    commitBox(),
    total === 0 ? h('div', { class: 'clean' }, '✓ Sin cambios pendientes') : null,
    section('Conflictos', s.conflicts, 'unstaged', { label: 'Marcar resueltos', title: 'git add de los archivos en conflicto', fn: () => act('Stage', 'stage', { files: files(s.conflicts) }) }),
    section('Preparados (staged)', s.staged, 'staged', { label: 'Quitar todo', title: 'Sacar todo de preparados', fn: () => act('Unstage', 'unstage', { all: true }) }),
    section('Cambios', s.unstaged, 'unstaged', stageBtn(s.unstaged)),
    section('Sin seguimiento', s.untracked, 'untracked', stageBtn(s.untracked)));
}

async function openDiff(file, kind) {
  state.view = 'diff'; state.diff = { file, kind, loading: true };
  renderMain();
  try {
    const d = await api('/api/diff?' + qs({ path: state.current, file, kind }));
    state.diff = { file, kind, ...d };
  } catch (e) { state.diff = { file, kind, error: e.message }; }
  if (state.view === 'diff') renderMain();
}

function renderDiff() {
  const d = state.diff;
  const lines = d.loading ? ['Cargando…'] : d.error ? ['⚠ ' + d.error] : (d.diff || '(sin diferencias que mostrar)').split('\n');
  const cls = (l) => l.startsWith('+++') || l.startsWith('---') || l.startsWith('diff ') || l.startsWith('index ') ? 'meta'
    : l.startsWith('@@') ? 'hunk' : l.startsWith('+') ? 'add' : l.startsWith('-') ? 'del' : '';
  return h('div', { class: 'graph-wrap' },
    h('div', { class: 'diff-head' },
      h('button', { onclick: () => { state.view = 'graph'; state.diff = null; renderMain(); } }, '← Grafo'),
      h('strong', { class: 'mono' }, d.file),
      h('span', { class: 'pill' }, d.kind === 'staged' ? 'preparado' : d.kind === 'untracked' ? 'nuevo' : 'cambios'),
      d.truncated ? h('span', { class: 'pill up' }, 'recortado') : null),
    h('div', { class: 'diff mono' }, lines.map((l) => h('div', { class: cls(l) }, l || ' '))));
}

// ---------- Grafo ----------
const LANE = 16, ROW = 28, PAD = 14;
const COLORS = ['#3b82f6', '#ef4444', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#14b8a6', '#f97316'];
const SVG = 'http://www.w3.org/2000/svg';
function svg(tag, attrs) {
  const el = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

function ago(ms) {
  const d = new Date(ms);
  return d.toLocaleDateString('es', { day: '2-digit', month: 'short', year: 'numeric' }) + ' ' +
    d.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
}

function renderGraph() {
  const g = state.graph;
  const width = PAD * 2 + Math.max(g.maxCols, 2) * LANE;
  const x = (i) => PAD + i * LANE;
  const root = svg('svg', { width, height: Math.max(g.rows.length, 1) * ROW });
  const edgeLayer = svg('g', { fill: 'none', 'stroke-width': 2, 'stroke-linecap': 'round' });
  const nodeLayer = svg('g', {});
  root.append(edgeLayer, nodeLayer);

  g.rows.forEach((r, n) => {
    const y0 = n * ROW, ym = y0 + ROW / 2, yb = y0 + ROW;
    for (const e of r.edges) {
      let d;
      if (e.t === 'pass') d = `M${x(e.from)} ${y0}V${yb}`;
      else if (e.t === 'in') d = e.from === e.to ? `M${x(e.from)} ${y0}V${ym}` : `M${x(e.from)} ${y0}C${x(e.from)} ${ym} ${x(e.to)} ${y0} ${x(e.to)} ${ym}`;
      else d = e.from === e.to ? `M${x(e.from)} ${ym}V${yb}` : `M${x(e.from)} ${ym}C${x(e.from)} ${yb} ${x(e.to)} ${ym} ${x(e.to)} ${yb}`;
      edgeLayer.append(svg('path', { d, stroke: COLORS[e.color % COLORS.length] }));
    }
    const c = COLORS[r.color % COLORS.length], cx = x(r.col);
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

  const rows = h('div', { class: 'rows' }, g.rows.map((r) => h('div', { class: 'crow ' + r.state, title: r.hash },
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
    h('div', { class: 'graph-scroll' }, root, rows,
    ),
    g.hasMore ? h('button', { class: 'more', onclick: () => { state.limit += 500; loadRepo(); } }, 'Cargar más commits') : null);
}

// ---------- Agregar repos ----------
const dlg = $('#dlg-add');
function msg(t, err) { const m = $('#add-msg'); m.textContent = t || ''; m.className = 'msg' + (err ? ' err' : ''); }

$('#btn-add').onclick = () => { $('#scan-list').replaceChildren(); $('#add-selected').hidden = true; msg(''); dlg.showModal(); $('#add-path').focus(); };
$('#btn-refresh-all').onclick = refreshAll;

$('#add-direct').onclick = async () => {
  try {
    const { added } = await api('/api/repos', { method: 'POST', body: { path: $('#add-path').value } });
    dlg.close(); state.current = added[0] || state.current;
    await refreshAll();
  } catch (e) { msg(e.message, true); }
};

$('#add-scan').onclick = async () => {
  msg('Buscando…');
  try {
    const { found } = await api('/api/scan', { method: 'POST', body: { path: $('#add-path').value } });
    msg(found.length ? `${found.length} repo(s) encontrados` : 'No se encontraron repos');
    $('#scan-list').replaceChildren(...found.map((f) => h('li', null,
      h('label', null, h('input', { type: 'checkbox', value: f.path, checked: !f.added, disabled: f.added }),
        h('b', null, f.name), h('span', { class: 'path mono' }, f.path, f.added ? ' (ya agregado)' : '')))));
    $('#add-selected').hidden = !found.some((f) => !f.added);
  } catch (e) { msg(e.message, true); }
};

$('#add-selected').onclick = async () => {
  const paths = [...document.querySelectorAll('#scan-list input:checked')].map((i) => i.value);
  if (!paths.length) return msg('Selecciona al menos uno', true);
  try {
    const { added } = await api('/api/repos', { method: 'POST', body: { paths } });
    dlg.close(); if (!state.current) state.current = added[0] || null;
    await refreshAll();
  } catch (e) { msg(e.message, true); }
};

$('#add-path').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('#add-scan').click(); } });
window.addEventListener('focus', () => { if (state.repos.length) refreshAll().catch(() => {}); });

loadRepos().catch((e) => $('#main').replaceChildren(h('div', { class: 'empty' }, '⚠ ' + e.message)));
