'use strict';
// Lectura: status, graph, diff. Escritura (solo acciones explícitas del usuario): fetch, stage/unstage, commit, push, pull (solo fast-forward).
const { execFile } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { layout } = require('./graph');

const ENV = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C' };

function git(cwd, args, { timeout = 30000, okCodes = [0] } = {}) {
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      ['-c', 'core.quotepath=off', ...args],
      { cwd, env: ENV, timeout, maxBuffer: 128 * 1024 * 1024, encoding: 'utf8' },
      (err, stdout, stderr) => {
        if (err && !(typeof err.code === 'number' && okCodes.includes(err.code))) {
          const text = (stderr || stdout || err.message).split('\n').filter((l) => !l.startsWith('hint:')).join('\n').trim();
          const e = new Error(text);
          e.code = err.code;
          return reject(e);
        }
        resolve(stdout);
      }
    );
  });
}

function expand(p) {
  if (p === '~') return os.homedir();
  if (p.startsWith('~/')) return path.join(os.homedir(), p.slice(2));
  return p;
}

/** Devuelve la raíz del repo que contiene `p`, o lanza error. */
async function resolveRepo(p) {
  const abs = path.resolve(expand(String(p || '').trim()));
  if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) throw new Error('La carpeta no existe');
  try {
    return (await git(abs, ['rev-parse', '--show-toplevel'])).trim();
  } catch {
    throw new Error('La carpeta no es un repositorio git');
  }
}

/** Busca repos dentro de `root` (hasta `depth` niveles). */
function scan(root, depth = 3, max = 200) {
  const found = [];
  const skip = new Set(['node_modules', '.cache', '.npm', '.local', 'snap', '.git']);
  (function walk(dir, d) {
    if (found.length >= max) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    if (entries.some((e) => e.name === '.git')) {
      found.push(dir);
      return;
    }
    if (d >= depth) return;
    for (const e of entries) {
      if (e.isDirectory() && !skip.has(e.name) && !e.name.startsWith('.')) walk(path.join(dir, e.name), d + 1);
    }
  })(path.resolve(expand(root)), 0);
  return found;
}

async function status(repo) {
  const out = await git(repo, ['status', '--porcelain=v2', '--branch', '-z']);
  const s = {
    branch: null, oid: null, upstream: null, hasUpstream: false, ahead: 0, behind: 0,
    staged: [], unstaged: [], untracked: [], conflicts: [],
  };
  const add = (xy, file, orig) => {
    if (xy[0] !== '.') s.staged.push({ file, status: xy[0], orig });
    if (xy[1] !== '.') s.unstaged.push({ file, status: xy[1] });
  };
  const parts = out.split('\0');
  for (let i = 0; i < parts.length; i++) {
    const l = parts[i];
    if (!l) continue;
    if (l.startsWith('# ')) {
      const [k, ...v] = l.slice(2).split(' ');
      if (k === 'branch.head') s.branch = v.join(' ');
      else if (k === 'branch.oid') s.oid = v[0];
      else if (k === 'branch.upstream') { s.upstream = v[0]; s.hasUpstream = true; }
      else if (k === 'branch.ab') { s.ahead = Math.abs(parseInt(v[0], 10)); s.behind = Math.abs(parseInt(v[1], 10)); }
    } else if (l[0] === '1') {
      const f = l.split(' ');
      add(f[1], f.slice(8).join(' '));
    } else if (l[0] === '2') {
      const f = l.split(' ');
      add(f[1], f.slice(9).join(' '), parts[++i]);
    } else if (l[0] === 'u') {
      const f = l.split(' ');
      s.conflicts.push({ file: f.slice(10).join(' '), status: 'U' });
    } else if (l[0] === '?') {
      s.untracked.push({ file: l.slice(2), status: '?' });
    }
  }
  return s;
}

async function summary(repo) {
  const s = await status(repo);
  let unpushed = s.ahead;
  if (!s.hasUpstream) {
    // sin upstream: commits de HEAD que no existen en ningún remoto
    try {
      unpushed = parseInt((await git(repo, ['rev-list', '--count', 'HEAD', '--not', '--remotes'])).trim(), 10) || 0;
    } catch { unpushed = 0; }
  }
  return {
    path: repo,
    name: path.basename(repo),
    branch: s.branch,
    upstream: s.upstream,
    hasUpstream: s.hasUpstream,
    ahead: unpushed,
    behind: s.behind,
    changes: s.staged.length + s.unstaged.length + s.untracked.length + s.conflicts.length,
    conflicts: s.conflicts.length,
  };
}

const FMT = '%H%x1f%P%x1f%an%x1f%at%x1f%D%x1f%s';

function parseRefs(decor, remotes) {
  if (!decor) return [];
  const refs = [];
  for (const raw of decor.split(', ')) {
    const r = raw.trim();
    if (!r) continue;
    if (r.startsWith('HEAD -> ')) refs.push({ type: 'branch', name: r.slice(8), current: true });
    else if (r === 'HEAD') refs.push({ type: 'head', name: 'HEAD', current: true });
    else if (r.startsWith('tag: ')) refs.push({ type: 'tag', name: r.slice(5) });
    else if (remotes.some((x) => r.startsWith(x + '/'))) {
      if (!r.endsWith('/HEAD')) refs.push({ type: 'remote', name: r });
    } else refs.push({ type: 'branch', name: r });
  }
  return refs;
}

async function graph(repo, limit = 300) {
  limit = Math.min(Math.max(parseInt(limit, 10) || 300, 10), 5000);
  const remotes = (await git(repo, ['remote'])).split('\n').filter(Boolean);
  let logOut;
  try {
    logOut = await git(repo, ['log', '--branches', '--remotes', '--tags', 'HEAD', '--topo-order', `--max-count=${limit + 1}`, `--format=${FMT}`]);
  } catch {
    try {
      logOut = await git(repo, ['log', '--branches', '--remotes', '--tags', '--topo-order', `--max-count=${limit + 1}`, `--format=${FMT}`]);
    } catch { logOut = ''; }
  }
  const [unpushedOut, unpulledOut] = remotes.length
    ? await Promise.all([
        git(repo, ['rev-list', '--branches', '--not', '--remotes']).catch(() => ''),
        git(repo, ['rev-list', '--remotes', '--not', '--branches']).catch(() => ''),
      ])
    : ['', ''];
  const unpushed = new Set(unpushedOut.split('\n').filter(Boolean));
  const unpulled = new Set(unpulledOut.split('\n').filter(Boolean));

  let commits = logOut.split('\n').filter(Boolean).map((line) => {
    const [hash, parents, author, at, decor, subject] = line.split('\x1f');
    return {
      hash,
      parents: parents ? parents.split(' ') : [],
      author,
      time: Number(at) * 1000,
      refs: parseRefs(decor, remotes),
      subject,
      state: unpushed.has(hash) ? 'unpushed' : unpulled.has(hash) ? 'unpulled' : 'synced',
    };
  });
  const hasMore = commits.length > limit;
  commits = commits.slice(0, limit);
  const { rows, maxCols } = layout(commits);
  return { rows, maxCols, hasMore, remotes, counts: { unpushed: unpushed.size, unpulled: unpulled.size } };
}

const MAX_DIFF = 500 * 1024;

async function diff(repo, file, kind) {
  const abs = path.resolve(repo, file);
  if (abs !== repo && !abs.startsWith(repo + path.sep)) throw new Error('Ruta fuera del repo');
  let args, okCodes = [0];
  if (kind === 'staged') args = ['diff', '--cached', '--no-color', '--', file];
  else if (kind === 'untracked') { args = ['diff', '--no-index', '--no-color', '--', '/dev/null', file]; okCodes = [0, 1]; }
  else args = ['diff', '--no-color', '--', file];
  let out = await git(repo, args, { okCodes });
  let truncated = false;
  if (out.length > MAX_DIFF) { out = out.slice(0, MAX_DIFF); truncated = true; }
  return { diff: out, truncated };
}

async function fetchAll(repo) {
  await git(repo, ['fetch', '--all', '--prune'], { timeout: 90000 });
}

/** Valida que cada ruta sea un string no vacío dentro del repo. */
function safeFiles(repo, files) {
  if (!Array.isArray(files) || !files.length) throw new Error('No se indicaron archivos');
  if (files.length > 5000) throw new Error('Demasiados archivos');
  return files.map((f) => {
    if (typeof f !== 'string' || !f || f.includes('\0')) throw new Error('Ruta inválida');
    if (!path.resolve(repo, f).startsWith(repo + path.sep)) throw new Error('Ruta fuera del repo');
    return f;
  });
}

// --literal-pathspecs: los nombres se toman tal cual (sin globs ni magia de pathspec).
async function stage(repo, files) {
  await git(repo, ['--literal-pathspecs', 'add', '--', ...safeFiles(repo, files)]);
}
async function unstage(repo, files) {
  await git(repo, ['--literal-pathspecs', 'reset', '-q', '--', ...safeFiles(repo, files)]);
}
async function stageAll(repo) { await git(repo, ['add', '-A']); }
async function unstageAll(repo) { await git(repo, ['reset', '-q']); }

/** Hace commit de lo que está preparado (staged). Devuelve el hash corto. */
async function commit(repo, message) {
  message = String(message || '').trim();
  if (!message) throw new Error('El mensaje del commit no puede estar vacío');
  if (!(await git(repo, ['diff', '--cached', '--name-only'])).trim()) throw new Error('No hay cambios preparados (staged)');
  await git(repo, ['commit', '-m', message], { timeout: 120000 });
  return (await git(repo, ['rev-parse', '--short', 'HEAD'])).trim();
}

async function push(repo) {
  const s = await status(repo);
  if (!s.branch || s.branch === '(detached)') throw new Error('HEAD desprendido: cambia a una rama para hacer push');
  if (s.hasUpstream) { await git(repo, ['push'], { timeout: 120000 }); return; }
  const remotes = (await git(repo, ['remote'])).split('\n').filter(Boolean);
  if (!remotes.length) throw new Error('Este repo no tiene remoto configurado');
  const remote = remotes.includes('origin') ? 'origin' : remotes.length === 1 ? remotes[0] : null;
  if (!remote) throw new Error('Hay varios remotos y ninguno es "origin": configura el upstream desde la terminal');
  await git(repo, ['push', '-u', remote, 'HEAD'], { timeout: 120000 });
}

/** Solo fast-forward: nunca crea merges ni reescribe historia. */
async function pull(repo) {
  const s = await status(repo);
  if (!s.hasUpstream) throw new Error('La rama no tiene upstream: nada que bajar');
  try {
    await git(repo, ['pull', '--ff-only'], { timeout: 120000 });
  } catch (e) {
    if (/fast-forward/i.test(e.message)) e.message += '\n\nLas ramas divergieron: resuélvelo con merge/rebase desde la terminal.';
    throw e;
  }
}

module.exports = { git, resolveRepo, scan, status, summary, graph, diff, fetchAll, stage, unstage, stageAll, unstageAll, commit, push, pull };
