// Lectura: status, graph, diff, ramas, stash. Escritura (solo acciones explícitas del usuario): fetch, stage/unstage, commit, push, pull (fast-forward o --rebase),
// ramas (crear/cambiar/borrar), merge, rebase y stash.
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { layout } from './graph';
import type { Branch, Commit, CommitDetail, CommitFile, DiffKind, DiffResult, GraphData, MergeResult, RebaseResult, Ref, RepoStatus, RepoSummary, SearchHit, Stash } from '../types';

const ENV = { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C' };

export interface GitOptions { timeout?: number; okCodes?: number[] }
export interface GitError extends Error { code?: number | string; timedOut?: boolean }

/** Límite para comandos que pueden disparar hooks (pre-commit, pre-push…): esos hooks a veces corren pruebas y builds. */
export const HOOK_TIMEOUT = 15 * 60 * 1000;

// Secuencias de escape ANSI (colores, cursor): los hooks con pruebas o linters las emiten aunque no haya terminal.
// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;?]*[ -\/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g;
export const stripAnsi = (t: string): string => t.replace(ANSI, '');

/** Mensaje de error legible a partir de lo que dejó un git que falló. */
export function gitErrorText(args: string[], out: { stdout?: string; stderr?: string; message?: string }, timedOutAfter?: number): string {
  const raw = stripAnsi(out.stderr || out.stdout || out.message || '');
  const text = raw.split('\n').filter((l) => !l.startsWith('hint:')).join('\n').trim();
  if (timedOutAfter == null) return text;
  const cmd = args.find((a) => !a.startsWith('-') && !a.includes('=')) ?? 'git';
  const head = `git ${cmd} se canceló: superó el límite de ${Math.round(timedOutAfter / 1000)} s.`
    + '\nSi el repo tiene hooks (pre-commit, pre-push…) que corren pruebas o builds, puede que no les haya dado tiempo de terminar.'
    + '\nRevisa el estado del repo antes de reintentar.';
  return text ? `${head}\n\nÚltima salida:\n${text}` : head;
}

export function git(cwd: string, args: string[], { timeout = 30000, okCodes = [0] }: GitOptions = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      'git',
      ['-c', 'core.quotepath=off', ...args],
      { cwd, env: ENV, timeout, maxBuffer: 128 * 1024 * 1024, encoding: 'utf8' },
      (err, stdout, stderr) => {
        if (err && !(typeof err.code === 'number' && okCodes.includes(err.code))) {
          const timedOut = !!err.killed && err.code == null; // execFile mata el proceso al vencer `timeout`
          const e: GitError = new Error(gitErrorText(args, { stdout, stderr, message: err.message }, timedOut ? timeout : undefined));
          e.code = err.code ?? undefined;
          e.timedOut = timedOut;
          return reject(e);
        }
        resolve(stdout);
      }
    );
  });
}

function expand(p: string): string {
  if (p === '~') return os.homedir();
  if (p.startsWith('~/')) return path.join(os.homedir(), p.slice(2));
  return p;
}

/** Devuelve la raíz del repo que contiene `p`, o lanza error. */
export async function resolveRepo(p: unknown): Promise<string> {
  const abs = path.resolve(expand(String(p ?? '').trim()));
  if (!fs.existsSync(abs) || !fs.statSync(abs).isDirectory()) throw new Error('La carpeta no existe');
  try {
    return path.resolve((await git(abs, ['rev-parse', '--show-toplevel'])).trim()); // normaliza separadores (Windows)
  } catch {
    throw new Error('La carpeta no es un repositorio git');
  }
}

/** Busca repos dentro de `root` (hasta `depth` niveles). */
export function scan(root: string, depth = 3, max = 200): string[] {
  const found: string[] = [];
  const skip = new Set(['node_modules', '.cache', '.npm', '.local', 'snap', '.git']);
  (function walk(dir: string, d: number): void {
    if (found.length >= max) return;
    let entries: fs.Dirent[];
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

export async function status(repo: string): Promise<RepoStatus> {
  const out = await git(repo, ['status', '--porcelain=v2', '--branch', '-z']);
  const s: RepoStatus = {
    branch: null, oid: null, upstream: null, hasUpstream: false, ahead: 0, behind: 0,
    staged: [], unstaged: [], untracked: [], conflicts: [], merging: false, mergeMessage: null, rebasing: false,
    fetchedAt: null, fingerprint: '',
  };
  const add = (xy: string, file: string, orig?: string): void => {
    if (xy[0] !== '.') s.staged.push({ file, status: xy[0]!, orig });
    if (xy[1] !== '.') s.unstaged.push({ file, status: xy[1]! });
  };
  const parts = out.split('\0');
  for (let i = 0; i < parts.length; i++) {
    const l = parts[i];
    if (!l) continue;
    if (l.startsWith('# ')) {
      const [k, ...v] = l.slice(2).split(' ');
      if (k === 'branch.head') s.branch = v.join(' ');
      else if (k === 'branch.oid') s.oid = v[0] ?? null;
      else if (k === 'branch.upstream') { s.upstream = v[0] ?? null; s.hasUpstream = true; }
      else if (k === 'branch.ab') { s.ahead = Math.abs(parseInt(v[0]!, 10)); s.behind = Math.abs(parseInt(v[1]!, 10)); }
    } else if (l[0] === '1') {
      const f = l.split(' ');
      add(f[1]!, f.slice(8).join(' '));
    } else if (l[0] === '2') {
      const f = l.split(' ');
      add(f[1]!, f.slice(9).join(' '), parts[++i]);
    } else if (l[0] === 'u') {
      const f = l.split(' ');
      s.conflicts.push({ file: f.slice(10).join(' '), status: 'U' });
    } else if (l[0] === '?') {
      s.untracked.push({ file: l.slice(2), status: '?' });
    }
  }
  // Huella: salida de status + tamaño/fecha de los archivos tocados (detecta ediciones que no cambian el conteo).
  const h = crypto.createHash('sha1').update(out);
  for (const f of [...s.unstaged, ...s.untracked, ...s.staged, ...s.conflicts].slice(0, 500)) {
    try { const st = fs.statSync(path.join(repo, f.file)); h.update(`${f.file}:${st.size}:${st.mtimeMs}`); } catch { /* borrado */ }
  }
  s.fingerprint = h.digest('hex').slice(0, 12);
  const mergeHead = await gitPath(repo, 'MERGE_HEAD');
  if (fs.existsSync(mergeHead)) {
    s.merging = true;
    try {
      s.mergeMessage = fs.readFileSync(await gitPath(repo, 'MERGE_MSG'), 'utf8').split('\n').filter((l) => !l.startsWith('#')).join('\n').trim() || null;
    } catch { /* sin mensaje */ }
  }
  s.rebasing = fs.existsSync(await gitPath(repo, 'rebase-merge')) || fs.existsSync(await gitPath(repo, 'rebase-apply'));
  try { s.fetchedAt = fs.statSync(await gitPath(repo, 'FETCH_HEAD')).mtimeMs; } catch { /* nunca se ha hecho fetch */ }
  return s;
}

const gitDirs = new Map<string, string>();
/** Ruta absoluta de un archivo interno de .git (funciona también con worktrees). */
async function gitPath(repo: string, name: string): Promise<string> {
  let dir = gitDirs.get(repo);
  if (!dir) {
    dir = path.resolve(repo, (await git(repo, ['rev-parse', '--git-dir'])).trim());
    gitDirs.set(repo, dir);
  }
  return path.join(dir, name);
}

export async function summary(repo: string): Promise<RepoSummary> {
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
    version: s.fingerprint + (s.merging ? 'm' : ''),
  };
}

const FMT = '%H%x1f%P%x1f%an%x1f%at%x1f%D%x1f%s';

function parseRefs(decor: string | undefined, remotes: string[]): Ref[] {
  if (!decor) return [];
  const refs: Ref[] = [];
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

/** `scope` «current»: solo la rama actual y su rama del servidor (oculta las demás ramas del historial). */
export async function graph(repo: string, rawLimit: unknown = 300, scope: unknown = 'all'): Promise<GraphData> {
  const limit = Math.min(Math.max(parseInt(String(rawLimit), 10) || 300, 10), 5000);
  const remotes = (await git(repo, ['remote'])).split('\n').filter(Boolean);
  let logOut: string;
  let revs = ['--branches', '--remotes', '--tags', 'HEAD'];
  if (scope === 'current') {
    const up = await git(repo, ['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}']).then((o) => o.trim(), () => '');
    revs = up ? ['HEAD', up] : ['HEAD'];
  }
  try {
    logOut = await git(repo, ['log', ...revs, '--topo-order', `--max-count=${limit + 1}`, `--format=${FMT}`]);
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

  let commits: Commit[] = logOut.split('\n').filter(Boolean).map((line) => {
    const [hash = '', parents, author = '', at, decor, subject = ''] = line.split('\x1f');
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

export async function diff(repo: string, file: string, kind: DiffKind): Promise<DiffResult> {
  const abs = path.resolve(repo, file);
  if (abs !== repo && !abs.startsWith(repo + path.sep)) throw new Error('Ruta fuera del repo');
  let args: string[];
  let okCodes = [0];
  if (kind === 'staged') args = ['diff', '--cached', '--no-color', '--', file];
  else if (kind === 'untracked') { args = ['diff', '--no-index', '--no-color', '--', '/dev/null', file]; okCodes = [0, 1]; }
  else args = ['diff', '--no-color', '--', file];
  let out = await git(repo, args, { okCodes });
  let truncated = false;
  if (out.length > MAX_DIFF) { out = out.slice(0, MAX_DIFF); truncated = true; }
  return { diff: out, truncated };
}

export async function fetchAll(repo: string): Promise<void> {
  await git(repo, ['fetch', '--all', '--prune'], { timeout: 90000 });
}

// ---------- Detalle de commit (solo lectura) ----------
const HASH_RE = /^[0-9a-f]{4,64}$/i;
const MAX_COMMIT_FILES = 2000;

/** Resuelve un hash (posiblemente abreviado) a commit completo y sus padres. */
async function resolveCommit(repo: string, hash: unknown): Promise<{ hash: string; parents: string[] }> {
  if (typeof hash !== 'string' || !HASH_RE.test(hash)) throw new Error('Hash inválido');
  let out: string;
  try {
    out = (await git(repo, ['rev-list', '--parents', '-n', '1', hash + '^{commit}', '--'])).trim();
  } catch { throw new Error('Commit no encontrado'); }
  const [full, ...parents] = out.split(' ');
  if (!full) throw new Error('Commit no encontrado');
  return { hash: full, parents };
}

/** Compara contra el primer padre (también en merges); un commit raíz, contra el árbol vacío. */
const against = (c: { hash: string; parents: string[] }): string[] => (c.parents[0] ? [c.parents[0], c.hash] : ['--root', c.hash]);

function parseNameStatus(out: string): CommitFile[] {
  const t = out.split('\0');
  const files: CommitFile[] = [];
  for (let i = 0; i < t.length;) {
    const st = t[i++];
    if (!st) continue;
    if (st[0] === 'R' || st[0] === 'C') {
      const orig = t[i++];
      files.push({ file: t[i++] ?? '', status: st[0], orig });
    } else files.push({ file: t[i++] ?? '', status: st[0]! });
  }
  return files;
}

export async function commitDetail(repo: string, rawHash: unknown): Promise<CommitDetail> {
  const c = await resolveCommit(repo, rawHash);
  const meta = await git(repo, ['show', '-s', '--format=%an%x1f%ae%x1f%at%x1f%B', c.hash]);
  const [author = '', email = '', at = '0', ...rest] = meta.split('\x1f');
  const out = await git(repo, ['diff-tree', '-r', '-M', '--name-status', '-z', '--no-commit-id', ...against(c)]);
  const all = parseNameStatus(out);
  return {
    hash: c.hash,
    parents: c.parents,
    author,
    email,
    time: Number(at) * 1000,
    message: rest.join('\x1f').trim(),
    files: all.slice(0, MAX_COMMIT_FILES),
    filesTruncated: all.length > MAX_COMMIT_FILES,
  };
}

/** Diff de un archivo dentro de un commit (`orig` = nombre anterior si fue renombrado). */
export async function commitFileDiff(repo: string, rawHash: unknown, file: string, orig?: string): Promise<DiffResult> {
  const c = await resolveCommit(repo, rawHash);
  const paths = [file, ...(orig ? [orig] : [])];
  for (const f of paths) {
    if (!f || f.includes('\0') || !path.resolve(repo, f).startsWith(repo + path.sep)) throw new Error('Ruta fuera del repo');
  }
  let out = await git(repo, ['--literal-pathspecs', 'diff-tree', '-p', '-M', '--no-color', '--no-commit-id', '-r', ...against(c), '--', ...paths]);
  let truncated = false;
  if (out.length > MAX_DIFF) { out = out.slice(0, MAX_DIFF); truncated = true; }
  return { diff: out, truncated };
}

/** Valida que cada ruta sea un string no vacío dentro del repo. */
function safeFiles(repo: string, files: unknown): string[] {
  if (!Array.isArray(files) || !files.length) throw new Error('No se indicaron archivos');
  if (files.length > 5000) throw new Error('Demasiados archivos');
  return files.map((f: unknown) => {
    if (typeof f !== 'string' || !f || f.includes('\0')) throw new Error('Ruta inválida');
    if (!path.resolve(repo, f).startsWith(repo + path.sep)) throw new Error('Ruta fuera del repo');
    return f;
  });
}

// --literal-pathspecs: los nombres se toman tal cual (sin globs ni magia de pathspec).
export async function stage(repo: string, files: unknown): Promise<void> {
  await git(repo, ['--literal-pathspecs', 'add', '--', ...safeFiles(repo, files)]);
}
export async function unstage(repo: string, files: unknown): Promise<void> {
  await git(repo, ['--literal-pathspecs', 'reset', '-q', '--', ...safeFiles(repo, files)]);
}
export async function stageAll(repo: string): Promise<void> { await git(repo, ['add', '-A']); }
export async function unstageAll(repo: string): Promise<void> { await git(repo, ['reset', '-q']); }

/** Hace commit de lo que está preparado (staged). Devuelve el hash corto. */
export async function commit(repo: string, rawMessage: unknown): Promise<string> {
  const message = String(rawMessage ?? '').trim();
  if (!message) throw new Error('El mensaje del commit no puede estar vacío');
  const merging = fs.existsSync(await gitPath(repo, 'MERGE_HEAD')); // un merge se puede cerrar aunque no haya diferencias
  if ((await status(repo)).rebasing) throw new Error('Hay un rebase en curso: resuelve los conflictos, márcalos (+) y pulsa Continuar rebase');
  if (!merging && !(await git(repo, ['diff', '--cached', '--name-only'])).trim()) throw new Error('No hay cambios preparados (staged)');
  if (merging && (await status(repo)).conflicts.length) throw new Error('Aún hay conflictos sin resolver');
  await git(repo, ['commit', '-m', message], { timeout: HOOK_TIMEOUT });
  return (await git(repo, ['rev-parse', '--short', 'HEAD'])).trim();
}

export async function push(repo: string): Promise<void> {
  const s = await status(repo);
  if (!s.branch || s.branch === '(detached)') throw new Error('HEAD desprendido: cambia a una rama para hacer push');
  if (s.hasUpstream) { await git(repo, ['push'], { timeout: HOOK_TIMEOUT }); return; }
  const remotes = (await git(repo, ['remote'])).split('\n').filter(Boolean);
  if (!remotes.length) throw new Error('Este repo no tiene remoto configurado');
  const remote = remotes.includes('origin') ? 'origin' : remotes.length === 1 ? remotes[0] : null;
  if (!remote) throw new Error('Hay varios remotos y ninguno es "origin": configura el upstream desde la terminal');
  await git(repo, ['push', '-u', remote, 'HEAD'], { timeout: HOOK_TIMEOUT });
}

/** Solo fast-forward: nunca crea merges ni reescribe historia. */
export async function pull(repo: string): Promise<void> {
  const s = await status(repo);
  if (!s.hasUpstream) throw new Error('La rama no tiene upstream: nada que bajar');
  try {
    await git(repo, ['pull', '--ff-only'], { timeout: HOOK_TIMEOUT });
  } catch (e) {
    if (e instanceof Error && /fast-forward/i.test(e.message)) e.message += '\n\nLas ramas divergieron: resuélvelo con Pull --rebase o con merge.';
    throw e;
  }
}

// ---------- Rebase ----------
// Reescribe los commits locales: solo con árbol limpio y tras confirmación en la UI. Nunca interactivo (sin editor).
const NO_EDITOR = ['-c', 'core.editor=true', '-c', 'sequence.editor=true'];

async function requireCleanForRebase(repo: string): Promise<RepoStatus> {
  const s = await status(repo);
  if (s.rebasing) throw new Error('Ya hay un rebase en curso: termínalo o abórtalo primero');
  if (s.merging) throw new Error('Hay un merge en curso: termínalo o abórtalo primero');
  if (!s.branch || s.branch === '(detached)') throw new Error('No estás en una rama (HEAD suelto)');
  if (s.staged.length || s.unstaged.length || s.conflicts.length) throw new Error('Hay cambios sin commitear: haz commit o stash antes del rebase');
  return s;
}

/** Ejecuta un comando de rebase; si queda a medias por conflictos no es un error. */
async function runRebase(repo: string, args: string[]): Promise<RebaseResult> {
  try {
    const message = (await git(repo, [...NO_EDITOR, ...args], { timeout: HOOK_TIMEOUT })).trim();
    return { ok: true, conflicts: false, message };
  } catch (e) {
    if ((await status(repo)).rebasing) return { ok: true, conflicts: true, message: e instanceof Error ? e.message : '' };
    throw e;
  }
}

/** Rebasa la rama actual sobre `name` (local o remota). */
export async function rebaseBranch(repo: string, rawName: unknown): Promise<RebaseResult> {
  const ref = await existingRef(repo, rawName, 'any');
  const s = await requireCleanForRebase(repo);
  if (s.branch === ref.name) throw new Error('No puedes rebasar una rama sobre sí misma');
  return runRebase(repo, ['rebase', ref.name]);
}

/** `git pull --rebase`: reaplica tus commits locales encima de lo que hay en el upstream. */
export async function pullRebase(repo: string): Promise<RebaseResult> {
  const s = await requireCleanForRebase(repo);
  if (!s.hasUpstream) throw new Error('La rama no tiene upstream: nada que bajar');
  return runRebase(repo, ['pull', '--rebase']);
}

async function requireRebasing(repo: string): Promise<void> {
  if (!(await status(repo)).rebasing) throw new Error('No hay ningún rebase en curso');
}

export async function rebaseContinue(repo: string): Promise<RebaseResult> {
  await requireRebasing(repo);
  if ((await status(repo)).conflicts.length) throw new Error('Aún hay conflictos sin resolver');
  return runRebase(repo, ['rebase', '--continue']);
}

export async function rebaseSkip(repo: string): Promise<RebaseResult> {
  await requireRebasing(repo);
  return runRebase(repo, ['rebase', '--skip']);
}

export async function rebaseAbort(repo: string): Promise<void> {
  await requireRebasing(repo);
  await git(repo, ['rebase', '--abort']);
}

// ---------- Ramas ----------
const BRANCH_FMT = ['%(refname)', '%(refname:short)', '%(HEAD)', '%(upstream:short)', '%(upstream:track,nobracket)', '%(objectname:short)', '%(contents:subject)', '%(committerdate:unix)'].join('%1f');

export async function branches(repo: string): Promise<Branch[]> {
  const out = await git(repo, ['for-each-ref', `--format=${BRANCH_FMT}`, '--sort=-committerdate', 'refs/heads', 'refs/remotes']);
  const list: Branch[] = [];
  for (const line of out.split('\n')) {
    if (!line) continue;
    const [full = '', name = '', head = '', upstream = '', track = '', hash = '', subject = '', at = '0'] = line.split('\x1f');
    if (full.endsWith('/HEAD')) continue;
    const kind = full.startsWith('refs/heads/') ? 'local' : 'remote';
    list.push({
      name, kind, current: head === '*', upstream: upstream || null,
      ahead: Number(/ahead (\d+)/.exec(track)?.[1] ?? 0), behind: Number(/behind (\d+)/.exec(track)?.[1] ?? 0),
      gone: track.includes('gone'), hash, subject, time: Number(at) * 1000,
    });
  }
  return list;
}

/** Nombre de rama válido para crear (rechaza espacios, '..', '-x', etc.). */
async function validName(repo: string, raw: unknown): Promise<string> {
  const name = String(raw ?? '').trim();
  if (!name) throw new Error('Escribe un nombre de rama');
  try { return (await git(repo, ['check-ref-format', '--branch', name])).trim(); }
  catch { throw new Error(`"${name}" no es un nombre de rama válido`); }
}

/** Comprueba que la rama exista (local o remota) y devuelve su ref completa. */
async function existingRef(repo: string, raw: unknown, kind: 'local' | 'remote' | 'any'): Promise<{ name: string; kind: 'local' | 'remote' }> {
  const name = String(raw ?? '');
  if (!name || name.startsWith('-') || name.includes('\0')) throw new Error('Nombre de rama inválido');
  const tryRef = async (prefix: string): Promise<boolean> => {
    try { await git(repo, ['rev-parse', '--verify', '--quiet', prefix + name]); return true; } catch { return false; }
  };
  if (kind !== 'remote' && (await tryRef('refs/heads/'))) return { name, kind: 'local' };
  if (kind !== 'local' && (await tryRef('refs/remotes/'))) return { name, kind: 'remote' };
  throw new Error(`La rama "${name}" no existe`);
}

export async function createBranch(repo: string, rawName: unknown): Promise<void> {
  const name = await validName(repo, rawName);
  if ((await existingRef(repo, name, 'local').catch(() => null))) throw new Error(`La rama "${name}" ya existe`);
  await git(repo, ['switch', '-c', name]);
}

/** Cambia de rama. Una remota crea su rama local de seguimiento. */
export async function switchBranch(repo: string, rawName: unknown): Promise<void> {
  const ref = await existingRef(repo, rawName, 'any');
  if (ref.kind === 'local') await git(repo, ['switch', ref.name]);
  else {
    const local = ref.name.slice(ref.name.indexOf('/') + 1);
    if ((await existingRef(repo, local, 'local').catch(() => null))) await git(repo, ['switch', local]);
    else await git(repo, ['switch', '--track', ref.name]);
  }
}

export async function deleteBranch(repo: string, rawName: unknown, force = false): Promise<void> {
  const ref = await existingRef(repo, rawName, 'local');
  if ((await status(repo)).branch === ref.name) throw new Error('No puedes eliminar la rama actual');
  await git(repo, ['branch', force ? '-D' : '-d', '--', ref.name]);
}

/** Fusiona `name` en la rama actual. Si hay conflictos deja el merge en curso (no es un error). */
export async function mergeBranch(repo: string, rawName: unknown): Promise<MergeResult> {
  const ref = await existingRef(repo, rawName, 'any');
  if ((await status(repo)).merging) throw new Error('Ya hay un merge en curso: termínalo o abórtalo primero');
  try {
    const message = (await git(repo, ['merge', '--no-edit', ref.name], { timeout: HOOK_TIMEOUT })).trim();
    return { ok: true, conflicts: false, message };
  } catch (e) {
    if ((await status(repo)).merging) return { ok: true, conflicts: true, message: e instanceof Error ? e.message : '' };
    throw e;
  }
}

export async function mergeAbort(repo: string): Promise<void> {
  if (!(await status(repo)).merging) throw new Error('No hay ningún merge en curso');
  await git(repo, ['merge', '--abort']);
}

// ---------- Stash ----------
export async function stashes(repo: string): Promise<Stash[]> {
  const out = await git(repo, ['stash', 'list', '--format=%H%x1f%at%x1f%gs']);
  return out.split('\n').filter(Boolean).map((l) => {
    const [hash = '', at = '0', ...msg] = l.split('\x1f');
    return { hash, time: Number(at) * 1000, message: msg.join('\x1f') };
  });
}

export async function stashPush(repo: string, rawMessage: unknown, includeUntracked: boolean): Promise<void> {
  const s = await status(repo);
  const tracked = s.staged.length + s.unstaged.length;
  if (s.conflicts.length) throw new Error('Resuelve los conflictos antes de guardar en el stash');
  if (!tracked && !(includeUntracked && s.untracked.length)) {
    throw new Error(s.untracked.length ? 'Solo hay archivos sin seguimiento: marca "incluir sin seguimiento"' : 'No hay cambios para guardar');
  }
  const message = String(rawMessage ?? '').trim();
  await git(repo, ['stash', 'push', ...(includeUntracked ? ['-u'] : []), ...(message ? ['-m', message] : [])]);
}

/** Los stash se identifican por hash (el índice cambia al guardar/borrar). */
async function stashRef(repo: string, hash: unknown): Promise<string> {
  const i = (await stashes(repo)).findIndex((x) => x.hash === hash);
  if (i < 0) throw new Error('Ese stash ya no existe');
  return `stash@{${i}}`;
}

export async function stashApply(repo: string, hash: unknown, drop: boolean): Promise<void> {
  await git(repo, ['stash', drop ? 'pop' : 'apply', await stashRef(repo, hash)]);
}

/** Elimina todos los stash. No se puede deshacer. */
export async function stashClear(repo: string): Promise<void> {
  if (!(await stashes(repo)).length) throw new Error('No hay nada guardado en el stash');
  await git(repo, ['stash', 'clear']);
}

export async function stashDrop(repo: string, hash: unknown): Promise<void> {
  await git(repo, ['stash', 'drop', await stashRef(repo, hash)]);
}

// ---------- Búsqueda de commits (solo lectura) ----------
/** Busca por mensaje, autor o hash (abreviado) en todas las ramas, remotas y tags. */
export async function searchCommits(repo: string, rawQuery: unknown, limit = 200): Promise<SearchHit[]> {
  const q = String(rawQuery ?? '').trim();
  if (q.length < 2) throw new Error('Escribe al menos 2 caracteres');
  if (q.length > 200 || q.includes('\0')) throw new Error('Búsqueda demasiado larga');
  const remotes = (await git(repo, ['remote'])).split('\n').filter(Boolean);
  const base = ['log', '--branches', '--remotes', '--tags', '--regexp-ignore-case', '--fixed-strings', `--max-count=${limit}`, `--format=${FMT}`];
  const runs = [
    git(repo, [...base, `--grep=${q}`]).catch(() => ''),
    git(repo, [...base, `--author=${q}`]).catch(() => ''),
  ];
  if (HASH_RE.test(q)) {
    runs.push(git(repo, ['log', '-n', '1', `--format=${FMT}`, q + '^{commit}', '--']).catch(() => ''));
  }
  const seen = new Map<string, SearchHit>();
  for (const out of await Promise.all(runs)) {
    for (const line of out.split('\n')) {
      if (!line) continue;
      const [hash = '', , author = '', at = '0', decor, subject = ''] = line.split('\x1f');
      if (!seen.has(hash)) seen.set(hash, { hash, author, time: Number(at) * 1000, subject, refs: parseRefs(decor, remotes) });
    }
  }
  return [...seen.values()].sort((a, b) => b.time - a.time).slice(0, limit);
}
