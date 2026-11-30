#!/usr/bin/env node
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import * as config from './lib/config';
import * as G from './lib/git';
import type { DiffKind, RepoEntry, ScanResult } from './types';

const USAGE = `branchview — panel local para tus repos git

Uso: branchview [opciones]

  -p, --port <n>   Puerto (por defecto 4577; también PORT o "port" en la config)
  -o, --open       Abre el navegador al arrancar
  -v, --version    Muestra la versión
  -h, --help       Muestra esta ayuda
`;

function parseArgs(argv: string[]): { port?: number; open: boolean } {
  const out: { port?: number; open: boolean } = { open: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '-h' || a === '--help') { console.log(USAGE); process.exit(0); }
    else if (a === '-v' || a === '--version') {
      console.log((JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')) as { version: string }).version);
      process.exit(0);
    } else if (a === '-o' || a === '--open') out.open = true;
    else if (a === '-p' || a === '--port') {
      const n = Number(argv[++i]);
      if (!Number.isInteger(n) || n < 1 || n > 65535) { console.error('Puerto inválido'); process.exit(2); }
      out.port = n;
    } else { console.error(`Opción desconocida: ${a}\n\n${USAGE}`); process.exit(2); }
  }
  return out;
}

function openBrowser(url: string): void {
  const [cmd, args]: [string, string[]] = process.platform === 'darwin' ? ['open', [url]]
    : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : ['xdg-open', [url]];
  spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => { /* sin navegador disponible */ }).unref();
}

const cli = parseArgs(process.argv.slice(2));
const cfg = config.load();
const PORT = Number(process.env.PORT) || cli.port || cfg.port || 4577;
const HOST = '127.0.0.1'; // solo local: nadie más en tu red puede entrar
const PUBLIC = path.join(__dirname, '..', 'public'); // dist/server.js -> public/
const allowedHosts = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);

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

const persist = (): void => config.save({ port: cfg.port, repos: cfg.repos });

type Action = (repo: string, body: Body) => Promise<object | void>;
/** Acciones de ramas, merge y stash: POST con { path, ... }. */
const WRITE_ACTIONS = new Map<string, Action>([
  ['/api/branch-create', (r, b) => G.createBranch(r, b.name)],
  ['/api/branch-switch', (r, b) => G.switchBranch(r, b.name)],
  ['/api/branch-delete', (r, b) => G.deleteBranch(r, b.name, b.force === true)],
  ['/api/merge', (r, b) => G.mergeBranch(r, b.name)],
  ['/api/merge-abort', (r) => G.mergeAbort(r)],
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
        G.summary(r).catch((e: unknown) => ({ path: r, name: path.basename(r), error: e instanceof Error ? e.message : String(e) }))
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
    persist();
    return send(res, 200, { ok: true });
  }
  if (m === 'POST' && p === '/api/scan') {
    const body = await readBody(req);
    const found: ScanResult[] = G.scan(String(body.path ?? '')).map((r) => ({ path: r, name: path.basename(r), added: cfg.repos.includes(r) }));
    return send(res, 200, { found });
  }
  if (m === 'GET' && p === '/api/status') return send(res, 200, await G.status(requireRepo(q('path'))));
  if (m === 'GET' && p === '/api/graph') return send(res, 200, await G.graph(requireRepo(q('path')), q('limit')));
  if (m === 'GET' && p === '/api/diff') {
    const k = q('kind');
    const kind: DiffKind = k === 'staged' || k === 'untracked' ? k : 'unstaged';
    return send(res, 200, await G.diff(requireRepo(q('path')), String(q('file') ?? ''), kind));
  }
  if (m === 'GET' && p === '/api/commit-detail') return send(res, 200, await G.commitDetail(requireRepo(q('path')), q('hash')));
  if (m === 'GET' && p === '/api/commit-diff') {
    return send(res, 200, await G.commitFileDiff(requireRepo(q('path')), q('hash'), String(q('file') ?? ''), q('orig') ?? undefined));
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
    if (!res.headersSent) send(res, e instanceof HttpError ? e.status : 500, { error: e instanceof Error ? e.message : String(e) });
    else res.end();
  }
});

server.on('error', (e: NodeJS.ErrnoException) => {
  console.error(e.code === 'EADDRINUSE' ? `El puerto ${PORT} ya está en uso. Prueba otro con --port.` : e.message);
  process.exit(1);
});
server.listen(PORT, HOST, () => {
  const url = `http://localhost:${PORT}`;
  console.log(`branchview listo: ${url}  (config: ${config.FILE})`);
  if (cli.open) openBrowser(url);
});
