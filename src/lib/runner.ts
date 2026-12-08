// Ejecuta el comando guardado de un repo (p. ej. `npm run dev`) y guarda su salida para mostrarla en la app.
// Un proceso por repo. Al detener se mata el árbol completo (si no, `npm run dev` deja hijos ocupando el puerto).
import { execFile, spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { RunInfo, RunLine, RunLog } from '../types';

const MAX_LINES = 5000;
const TRIM_SLACK = 500; // se recorta por lotes: un splice por línea sería O(n) con salida muy rápida
const POLL_LIMIT = 500; // máximo de líneas por respuesta (las más recientes)
const FIRST_LIMIT = 2000; // al abrir el log por primera vez
const MAX_LINE = 20000;
const KILL_GRACE_MS = 5000;
const win32 = process.platform === 'win32';

interface Proc {
  child: ChildProcess;
  command: string;
  startedAt: number;
  running: boolean;
  stopping: boolean;
  code: number | null;
  signal: string | null;
  lines: RunLine[];
  nextId: number;
  /** Primera dirección local que imprimió el proceso (p. ej. http://localhost:3000), para abrirla con un clic. */
  url: string | null;
  pending: { out: string; err: string };
  done: Promise<void>;
}
const procs = new Map<string, Proc>();

// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b./g;
const LOCAL_URL = /\b(?:https?:\/\/)?(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]):\d{2,5}(?:\/[^\s"'<>`]*)?/;

/** Primera dirección local de una línea de log, lista para abrir (con esquema, sin «/» final, 0.0.0.0 → localhost). */
export function localUrlIn(line: string): string | null {
  const m = LOCAL_URL.exec(line.replace(ANSI, ''));
  if (!m) return null;
  const text = m[0].replace(/[.,;:!?)\]}'"]+$/, '');
  return (/^https?:\/\//.test(text) ? text : 'http://' + text).replace(/^(https?:\/\/)0\.0\.0\.0\b/, '$1localhost').replace(/\/$/, '');
}

function push(p: Proc, s: RunLine['s'], text: string): void {
  if (!p.url && s !== 'sys') p.url = localUrlIn(text);
  p.lines.push({ id: p.nextId++, s, t: text.length > MAX_LINE ? text.slice(0, MAX_LINE) + '…' : text });
  if (p.lines.length > MAX_LINES + TRIM_SLACK) p.lines.splice(0, p.lines.length - MAX_LINES);
}

function feed(p: Proc, s: 'out' | 'err', chunk: string): void {
  const parts = (p.pending[s] + chunk).split('\n');
  p.pending[s] = parts.pop() ?? '';
  for (const l of parts) push(p, s, l.replace(/\r$/, ''));
}

/** Comando sugerido a partir de package.json (dev, si no start). */
export function suggest(repo: string): string | null {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(repo, 'package.json'), 'utf8')) as { scripts?: Record<string, unknown> };
    const pm = fs.existsSync(path.join(repo, 'pnpm-lock.yaml')) ? 'pnpm' : fs.existsSync(path.join(repo, 'yarn.lock')) ? 'yarn' : 'npm';
    if (typeof pkg.scripts?.dev === 'string') return `${pm} run dev`;
    if (typeof pkg.scripts?.start === 'string') return pm === 'npm' ? 'npm start' : `${pm} start`;
  } catch { /* sin package.json */ }
  return null;
}

export const isRunning = (repo: string): boolean => procs.get(repo)?.running === true;
/** Dirección local del proceso en ejecución, si ya la imprimió. */
export const runningUrl = (repo: string): string | null => { const p = procs.get(repo); return p?.running ? p.url : null; };

export function info(repo: string, saved: string): RunInfo {
  const p = procs.get(repo);
  return {
    running: p?.running === true,
    stopping: p?.stopping === true,
    pid: p?.running ? p.child.pid ?? null : null,
    startedAt: p?.startedAt ?? null,
    code: p && !p.running ? p.code : null,
    signal: p && !p.running ? p.signal : null,
    runCommand: p?.command ?? null,
    url: p?.running ? p.url : null,
    command: saved,
    suggested: suggest(repo),
  };
}

/** Líneas con id mayor que `since` (las más recientes si son demasiadas; `skipped` cuenta las que se omiten). */
export function logs(repo: string, saved: string, since: number): RunLog {
  const p = procs.get(repo);
  if (!p) return { ...info(repo, saved), lines: [], skipped: 0, next: 0 };
  const first = p.lines[0]?.id ?? p.nextId; // los ids son consecutivos: se localiza por posición, sin recorrer todo
  const from = Math.min(Math.max(since + 1 - first, 0), p.lines.length);
  let lines = p.lines.slice(from);
  const limit = since === 0 ? FIRST_LIMIT : POLL_LIMIT;
  let skipped = 0;
  if (lines.length > limit) { skipped = lines.length - limit; lines = lines.slice(-limit); }
  return { ...info(repo, saved), lines, skipped, next: p.nextId - 1 };
}

export function clear(repo: string): void {
  const p = procs.get(repo);
  if (p) p.lines.length = 0;
}

export function start(repo: string, command: string): void {
  if (!command.trim()) throw new Error('Configura primero el comando a ejecutar');
  if (isRunning(repo)) throw new Error('Ya hay un proceso en ejecución en este repo');
  const child = spawn(command, {
    cwd: repo, shell: true, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
    detached: !win32, // grupo propio: permite matar a los hijos con process.kill(-pid)
    env: { ...process.env, FORCE_COLOR: '1' },
  });
  let resolveDone!: () => void;
  const p: Proc = {
    child, command, startedAt: Date.now(), running: true, stopping: false, code: null, signal: null,
    lines: [], nextId: 1, url: null, pending: { out: '', err: '' }, done: new Promise((r) => { resolveDone = r; }),
  };
  procs.set(repo, p);
  push(p, 'sys', `$ ${command}`);
  child.stdout!.setEncoding('utf8').on('data', (c: string) => feed(p, 'out', c));
  child.stderr!.setEncoding('utf8').on('data', (c: string) => feed(p, 'err', c));
  child.on('error', (e) => push(p, 'sys', `No se pudo ejecutar: ${e.message}`));
  child.on('close', (code, signal) => {
    for (const s of ['out', 'err'] as const) if (p.pending[s]) { push(p, s, p.pending[s]); p.pending[s] = ''; }
    p.running = false; p.code = code; p.signal = signal;
    push(p, 'sys', signal ? `[proceso terminado por ${signal}]` : `[proceso terminado con código ${code}]`);
    resolveDone();
  });
}

function signalTree(p: Proc, force: boolean): void {
  const pid = p.child.pid;
  if (!pid) return;
  if (win32) { execFile('taskkill', ['/pid', String(pid), '/T', '/F'], () => { /* ya terminó */ }); return; }
  try { process.kill(-pid, force ? 'SIGKILL' : 'SIGTERM'); } catch { /* grupo ya terminado */ }
}

/** Detiene el proceso (y sus hijos): SIGTERM y, si no cede en unos segundos, SIGKILL. */
export async function stop(repo: string): Promise<void> {
  const p = procs.get(repo);
  if (!p || !p.running) return;
  if (!p.stopping) {
    p.stopping = true;
    push(p, 'sys', '[deteniendo…]');
    signalTree(p, false);
    setTimeout(() => { if (p.running) signalTree(p, true); }, KILL_GRACE_MS).unref();
  }
  await Promise.race([p.done, new Promise<void>((r) => setTimeout(r, KILL_GRACE_MS + 3000).unref())]);
  if (p.running) throw new Error('El proceso no se pudo detener');
}

export async function restart(repo: string, command: string): Promise<void> {
  await stop(repo);
  start(repo, command);
}

/** Cierra todos los procesos al salir de la app. */
export function stopAll(): void {
  for (const p of procs.values()) if (p.running) signalTree(p, false);
}
process.on('exit', stopAll);
