#!/usr/bin/env node
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const config = require('./lib/config');
const G = require('./lib/git');

const cfg = config.load();
const PORT = Number(process.env.PORT) || cfg.port || 4577;
const HOST = '127.0.0.1'; // solo local: nadie más en tu red puede entrar
const PUBLIC = path.join(__dirname, 'public');
const allowedHosts = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
};

class HttpError extends Error {
  constructor(status, msg) { super(msg); this.status = status; }
}

function send(res, status, body) {
  const data = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(data);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 64 * 1024) { reject(new HttpError(413, 'Cuerpo demasiado grande')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch { reject(new HttpError(400, 'JSON inválido')); }
    });
    req.on('error', reject);
  });
}

/** Solo se opera sobre repos que el usuario agregó a su lista. */
function requireRepo(p) {
  const abs = path.resolve(String(p || ''));
  if (!cfg.repos.includes(abs)) throw new HttpError(404, 'Repo no está en tu lista');
  return abs;
}

const persist = () => config.save({ port: cfg.port, repos: cfg.repos });

async function api(req, res, url) {
  const p = url.pathname;
  const m = req.method;
  if (m !== 'GET' && req.headers['x-requested-with'] !== 'gitpanel') throw new HttpError(403, 'Petición no permitida');
  const q = (k) => url.searchParams.get(k);

  if (m === 'GET' && p === '/api/repos') {
    const list = await Promise.all(
      cfg.repos.map((r) =>
        G.summary(r).catch((e) => ({ path: r, name: path.basename(r), error: e.message }))
      )
    );
    return send(res, 200, { repos: list });
  }
  if (m === 'POST' && p === '/api/repos') {
    const body = await readBody(req);
    const paths = Array.isArray(body.paths) ? body.paths : [body.path];
    const added = [];
    for (const raw of paths) {
      const root = await G.resolveRepo(raw);
      if (!cfg.repos.includes(root)) { cfg.repos.push(root); added.push(root); }
    }
    persist();
    return send(res, 200, { added });
  }
  if (m === 'DELETE' && p === '/api/repos') {
    const body = await readBody(req);
    const abs = path.resolve(String(body.path || ''));
    cfg.repos = cfg.repos.filter((r) => r !== abs);
    persist();
    return send(res, 200, { ok: true });
  }
  if (m === 'POST' && p === '/api/scan') {
    const body = await readBody(req);
    const found = G.scan(String(body.path || '')).map((r) => ({ path: r, name: path.basename(r), added: cfg.repos.includes(r) }));
    return send(res, 200, { found });
  }
  if (m === 'GET' && p === '/api/status') return send(res, 200, await G.status(requireRepo(q('path'))));
  if (m === 'GET' && p === '/api/graph') return send(res, 200, await G.graph(requireRepo(q('path')), q('limit')));
  if (m === 'GET' && p === '/api/diff') {
    const kind = ['staged', 'unstaged', 'untracked'].includes(q('kind')) ? q('kind') : 'unstaged';
    return send(res, 200, await G.diff(requireRepo(q('path')), String(q('file') || ''), kind));
  }
  if (m === 'POST' && p === '/api/fetch') {
    const body = await readBody(req);
    await G.fetchAll(requireRepo(body.path));
    return send(res, 200, { ok: true });
  }
  if (m === 'POST' && ['/api/stage', '/api/unstage'].includes(p)) {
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
  throw new HttpError(404, 'No encontrado');
}

function serveStatic(req, res, url) {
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
    if (!allowedHosts.has(req.headers.host)) throw new HttpError(403, 'Host no permitido');
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname.startsWith('/api/')) await api(req, res, url);
    else serveStatic(req, res, url);
  } catch (e) {
    if (!res.headersSent) send(res, e.status || 500, { error: e.message });
    else res.end();
  }
});

server.listen(PORT, HOST, () => console.log(`git-panel listo: http://localhost:${PORT}`));
