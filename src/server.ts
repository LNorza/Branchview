import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import * as config from './lib/config';
import * as G from './lib/git';
import * as E from './lib/env';
import * as R from './lib/runner';
import { explainGitError } from './lib/explain';
import { checkForUpdate, repoFromUrl } from './lib/update';
import type { UpdateResult } from './lib/update';
import type { AddressInfo } from 'node:net';
import type { DiffKind, Settings, UpdateInfo, RepoEntry, ScanResult } from './types';

const cfg = config.load();
const HOST = '127.0.0.1'; // solo local: nadie más en tu red puede entrar
const PUBLIC = path.join(__dirname, '..', 'public'); // dist/server.js -> public/
const allowedHosts = new Set<string>(); // se completa con el puerto real al arrancar (protege contra DNS rebinding)

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
};

type Body = Record<string, unknown>;

class HttpError extends Error {
  constructor(public status: number, msg: string) { super(msg); }
}

function send(res: http.ServerResponse, status: number, body: unknown): void {
  const data = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(data);
}

function readBody(req: http.IncomingMessage): Promise<Body> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > 64 * 1024) { reject(new HttpError(413, 'Cuerpo demasiado grande')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        const parsed: unknown = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {};
        resolve(parsed && typeof parsed === 'object' ? (parsed as Body) : {});
      } catch { reject(new HttpError(400, 'JSON inválido')); }
    });
    req.on('error', reject);
  });
}

/** Solo se opera sobre repos que el usuario agregó a su lista. */
function requireRepo(p: unknown): string {
  const abs = path.resolve(String(p ?? ''));
  if (!cfg.repos.includes(abs)) throw new HttpError(404, 'Repo no está en tu lista');
  return abs;
}

const persist = (): void => config.save({ port: cfg.port, repos: cfg.repos, checkUpdates: cfg.checkUpdates, commands: cfg.commands });

// Versión y repositorio salen de package.json (dist/server.js -> raíz del proyecto, también dentro del asar de Electron).
const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')) as { version: string; repository?: { url?: string } };
const updateRepo = repoFromUrl(pkg.repository?.url ?? '');
const UPDATE_TTL = 6 * 60 * 60 * 1000; // a GitHub se le pregunta como mucho cada 6 h (límite de 60 consultas/h sin token)
let updateCache: { at: number; result: UpdateResult } | null = null;
const updatesEnabled = (): boolean => cfg.checkUpdates && !process.env.BRANCHVIEW_NO_UPDATE_CHECK && !!updateRepo;

async function updateInfo(): Promise<UpdateInfo> {
  if (!updatesEnabled()) return { enabled: false, available: false, current: pkg.version };
  if (!updateCache || Date.now() - updateCache.at > UPDATE_TTL) updateCache = { at: Date.now(), result: await checkForUpdate(pkg.version, updateRepo!) };
  return { enabled: true, ...updateCache.result };
}

type Action = (repo: string, body: Body) => Promise<object | void>;
/** Acciones de ramas, merge, rebase y stash: POST con { path, ... }. */
const WRITE_ACTIONS = new Map<string, Action>([
  ['/api/branch-create', (r, b) => G.createBranch(r, b.name)],
  ['/api/branch-switch', (r, b) => G.switchBranch(r, b.name)],
  ['/api/branch-delete', (r, b) => G.deleteBranch(r, b.name, b.force === true)],
  ['/api/merge', (r, b) => G.mergeBranch(r, b.name)],
  ['/api/merge-abort', (r) => G.mergeAbort(r)],
  ['/api/rebase', (r, b) => G.rebaseBranch(r, b.name)],
  ['/api/pull-rebase', (r) => G.pullRebase(r)],
  ['/api/rebase-continue', (r) => G.rebaseContinue(r)],
  ['/api/rebase-skip', (r) => G.rebaseSkip(r)],
  ['/api/rebase-abort', (r) => G.rebaseAbort(r)],
  ['/api/run-config', async (r, b) => {
    const command = String(b.command ?? '').trim();
    if (command.length > 500 || /[\0\r\n]/.test(command)) throw new HttpError(400, 'Comando inválido (una sola línea, máximo 500 caracteres)');
    if (command) cfg.commands[r] = command; else delete cfg.commands[r];
    persist();
  }],
  ['/api/run-start', async (r) => R.start(r, cfg.commands[r] ?? '')],
  ['/api/run-stop', (r) => R.stop(r)],
  ['/api/run-restart', (r) => R.restart(r, cfg.commands[r] ?? '')],
  ['/api/run-clear', async (r) => R.clear(r)],
  ['/api/stash-push', (r, b) => G.stashPush(r, b.message, b.untracked === true)],
  ['/api/stash-apply', (r, b) => G.stashApply(r, b.hash, false)],
  ['/api/stash-pop', (r, b) => G.stashApply(r, b.hash, true)],
  ['/api/stash-clear', (r) => G.stashClear(r)],
  ['/api/stash-drop', (r, b) => G.stashDrop(r, b.hash)],
]);

async function api(req: http.IncomingMessage, res: http.ServerResponse, url: URL): Promise<void> {
  const p = url.pathname;
  const m = req.method;
  if (m !== 'GET' && req.headers['x-requested-with'] !== 'branchview') throw new HttpError(403, 'Petición no permitida');
  const q = (k: string): string | null => url.searchParams.get(k);

  if (m === 'GET' && p === '/api/repos') {
    const list: RepoEntry[] = await Promise.all(
      cfg.repos.map((r): Promise<RepoEntry> =>
        G.summary(r).then((s) => ({ ...s, running: R.isRunning(r), url: R.runningUrl(r), command: cfg.commands[r] ?? '' })).catch((e: unknown) => ({ path: r, name: path.basename(r), error: e instanceof Error ? e.message : String(e) }))
      )
    );
    return send(res, 200, { repos: list });
  }
  if (m === 'POST' && p === '/api/repos') {
    const body = await readBody(req);
    const paths: unknown[] = Array.isArray(body.paths) ? body.paths : [body.path];
    const added: string[] = [];
    for (const raw of paths) {
      const root = await G.resolveRepo(raw);
      if (!cfg.repos.includes(root)) { cfg.repos.push(root); added.push(root); }
    }
    persist();
    return send(res, 200, { added });
  }
  if (m === 'DELETE' && p === '/api/repos') {
    const body = await readBody(req);
    const abs = path.resolve(String(body.path ?? ''));
    cfg.repos = cfg.repos.filter((r) => r !== abs);
    await R.stop(abs).catch(() => {});
    delete cfg.commands[abs];
    persist();
    return send(res, 200, { ok: true });
  }
  if (m === 'POST' && p === '/api/scan') {
    const body = await readBody(req);
    const found: ScanResult[] = G.scan(String(body.path ?? '')).map((r) => ({ path: r, name: path.basename(r), added: cfg.repos.includes(r) }));
    return send(res, 200, { found });
  }
  if (m === 'GET' && p === '/api/status') return send(res, 200, await G.status(requireRepo(q('path'))));
  if (m === 'GET' && p === '/api/graph') return send(res, 200, await G.graph(requireRepo(q('path')), q('limit'), q('scope')));
  if (m === 'GET' && p === '/api/diff') {
    const k = q('kind');
    const kind: DiffKind = k === 'staged' || k === 'untracked' ? k : 'unstaged';
    return send(res, 200, await G.diff(requireRepo(q('path')), String(q('file') ?? ''), kind));
  }
  if (m === 'GET' && p === '/api/commit-detail') return send(res, 200, await G.commitDetail(requireRepo(q('path')), q('hash')));
  if (m === 'GET' && p === '/api/commit-diff') {
    return send(res, 200, await G.commitFileDiff(requireRepo(q('path')), q('hash'), String(q('file') ?? ''), q('orig') ?? undefined));
  }
  if (m === 'GET' && p === '/api/env-files') return send(res, 200, { files: await E.listEnv(requireRepo(q('path'))) });
  if (m === 'GET' && p === '/api/env') return send(res, 200, await E.readEnv(requireRepo(q('path')), q('file')));
  if (m === 'POST' && p === '/api/env-save') {
    const body = await readBody(req);
    return send(res, 200, await E.writeEnv(requireRepo(body.path), body.file, body.content));
  }
  if (m === 'GET' && p === '/api/run') {
    const repo = requireRepo(q('path'));
    return send(res, 200, R.logs(repo, cfg.commands[repo] ?? '', Math.max(0, Number(q('since')) || 0)));
  }
  if (m === 'GET' && p === '/api/update') return send(res, 200, await updateInfo());
  if (m === 'GET' && p === '/api/settings') return send(res, 200, { checkUpdates: cfg.checkUpdates } satisfies Settings);
  if (m === 'POST' && p === '/api/settings') {
    const body = await readBody(req);
    if (typeof body.checkUpdates !== 'boolean') throw new HttpError(400, 'Ajuste inválido');
    cfg.checkUpdates = body.checkUpdates;
    persist();
    return send(res, 200, { checkUpdates: cfg.checkUpdates } satisfies Settings);
  }
  if (m === 'GET' && p === '/api/branches') return send(res, 200, { branches: await G.branches(requireRepo(q('path'))) });
  if (m === 'GET' && p === '/api/search') return send(res, 200, { hits: await G.searchCommits(requireRepo(q('path')), q('q')) });
  if (m === 'GET' && p === '/api/stashes') return send(res, 200, { stashes: await G.stashes(requireRepo(q('path'))) });
  if (m === 'POST' && p === '/api/fetch') {
    const body = await readBody(req);
    await G.fetchAll(requireRepo(body.path));
    return send(res, 200, { ok: true });
  }
  if (m === 'POST' && (p === '/api/stage' || p === '/api/unstage')) {
    const body = await readBody(req);
    const repo = requireRepo(body.path);
    const on = p === '/api/stage';
    if (body.all === true) await (on ? G.stageAll(repo) : G.unstageAll(repo));
    else await (on ? G.stage(repo, body.files) : G.unstage(repo, body.files));
    return send(res, 200, { ok: true });
  }
  if (m === 'POST' && p === '/api/commit') {
    const body = await readBody(req);
    return send(res, 200, { ok: true, hash: await G.commit(requireRepo(body.path), body.message) });
  }
  if (m === 'POST' && p === '/api/push') {
    const body = await readBody(req);
    await G.push(requireRepo(body.path));
    return send(res, 200, { ok: true });
  }
  if (m === 'POST' && p === '/api/pull') {
    const body = await readBody(req);
    await G.pull(requireRepo(body.path));
    return send(res, 200, { ok: true });
  }
  if (m === 'POST' && p.startsWith('/api/') && WRITE_ACTIONS.has(p)) {
    const body = await readBody(req);
    const repo = requireRepo(body.path);
    const result = await WRITE_ACTIONS.get(p)!(repo, body);
    return send(res, 200, result ?? { ok: true });
  }
  throw new HttpError(404, 'No encontrado');
}

function serveStatic(req: http.IncomingMessage, res: http.ServerResponse, url: URL): void {
  if (req.method !== 'GET') throw new HttpError(405, 'Método no permitido');
  const rel = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC + path.sep)) throw new HttpError(403, 'Prohibido');
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) throw new HttpError(404, 'No encontrado');
  res.writeHead(200, {
    'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:",
    'Cache-Control': 'no-store',
  });
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer(async (req, res) => {
  try {
    if (!req.headers.host || !allowedHosts.has(req.headers.host)) throw new HttpError(403, 'Host no permitido');
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname.startsWith('/api/')) await api(req, res, url);
    else serveStatic(req, res, url);
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    if (!res.headersSent) send(res, e instanceof HttpError ? e.status : 500, { error, hint: explainGitError(error) });
    else res.end();
  }
});

export interface RunningServer { port: number; url: string; close: () => Promise<void> }

/** Arranca el servidor en `port` (0 = uno libre). Solo escucha en 127.0.0.1. */
export function startServer(port: number): Promise<RunningServer> {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, HOST, () => {
      server.off('error', reject);
      const actual = (server.address() as AddressInfo).port;
      allowedHosts.add(`127.0.0.1:${actual}`).add(`localhost:${actual}`);
      resolve({
        port: actual,
        url: `http://localhost:${actual}`,
        close: () => new Promise((done) => { R.stopAll(); server.close(() => done()); server.closeAllConnections(); }),
      });
    });
  });
}

/** Puerto configurado en el archivo de configuración, si lo hay. */
export const configuredPort = (): number | undefined => cfg.port;
export const configFile = config.FILE;
