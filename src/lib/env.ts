// Archivos .env de un repo: listar, leer y guardar. Solo toca archivos llamados `.env` / `.env.*` dentro del repo.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { git } from './git';
import type { EnvFile, EnvContent } from '../types';

const NAME = /^\.env(\.[A-Za-z0-9_-]+)*$/;
const SKIP = new Set(['node_modules', '.git', 'dist', 'build', 'vendor', '.next', '.venv', 'venv', 'target', '__pycache__']);
export const ENV_MAX_BYTES = 30 * 1024; // el JSON escapa saltos de línea y comillas: queda holgado bajo el límite del cuerpo (64 KB)

async function isIgnored(repo: string, rel: string): Promise<boolean> {
  try { return (await git(repo, ['check-ignore', '--', rel], { okCodes: [0, 1] })).trim() !== ''; } catch { return false; }
}

/** Valida y resuelve una ruta relativa de .env dentro del repo. Rechaza rutas fuera del repo, nombres que no sean .env y enlaces simbólicos. */
function resolveEnv(repo: string, raw: unknown): { rel: string; abs: string } {
  const input = String(raw ?? '').trim().replace(/\\/g, '/');
  if (!input || input.includes('\0') || path.isAbsolute(input) || /^[A-Za-z]:/.test(input)) throw new Error('Ruta de archivo inválida');
  const rel = path.posix.normalize(input);
  if (rel === '..' || rel.startsWith('../') || rel.startsWith('/')) throw new Error('El archivo está fuera del repo');
  if (!NAME.test(path.posix.basename(rel))) throw new Error('Solo se pueden editar archivos .env (.env, .env.local, .env.production…)');
  if (rel.split('/').some((seg) => seg === '.git' || seg === 'node_modules')) throw new Error('Ruta no permitida');
  const abs = path.join(repo, ...rel.split('/'));
  const realRepo = fs.realpathSync(repo);
  let realDir: string;
  try { realDir = fs.realpathSync(path.dirname(abs)); } catch { throw new Error('La carpeta no existe'); }
  if (realDir !== realRepo && !realDir.startsWith(realRepo + path.sep)) throw new Error('El archivo está fuera del repo');
  const st = fs.lstatSync(abs, { throwIfNoEntry: false });
  if (st && (st.isSymbolicLink() || !st.isFile())) throw new Error('No es un archivo normal (enlaces simbólicos no permitidos)');
  return { rel, abs };
}

/** Busca archivos .env en el repo (raíz y hasta 3 niveles de subcarpetas). */
export async function listEnv(repo: string): Promise<EnvFile[]> {
  const found: string[] = [];
  (function walk(dir: string, rel: string, depth: number): void {
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.isFile() && NAME.test(e.name)) found.push(rel ? `${rel}/${e.name}` : e.name);
      else if (e.isDirectory() && depth < 3 && !SKIP.has(e.name)) walk(path.join(dir, e.name), rel ? `${rel}/${e.name}` : e.name, depth + 1);
    }
  })(repo, '', 0);
  found.sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));
  return Promise.all(found.slice(0, 100).map(async (file) => ({ file, ignored: await isIgnored(repo, file) })));
}

export async function readEnv(repo: string, raw: unknown): Promise<EnvContent> {
  const { rel, abs } = resolveEnv(repo, raw);
  if (!fs.existsSync(abs)) throw new Error('El archivo no existe');
  const size = fs.statSync(abs).size;
  if (size > ENV_MAX_BYTES) throw new Error(`El archivo es demasiado grande para editarlo aquí (${Math.round(size / 1024)} KB)`);
  return { file: rel, content: fs.readFileSync(abs, 'utf8'), ignored: await isIgnored(repo, rel) };
}

/** Guarda (o crea) un .env de forma atómica, conservando los permisos del archivo existente (0600 si es nuevo). */
export async function writeEnv(repo: string, raw: unknown, content: unknown): Promise<EnvContent> {
  if (typeof content !== 'string') throw new Error('Contenido inválido');
  if (content.includes('\0')) throw new Error('El contenido tiene caracteres no válidos');
  if (Buffer.byteLength(content, 'utf8') > ENV_MAX_BYTES) throw new Error('El contenido es demasiado grande');
  const { rel, abs } = resolveEnv(repo, raw);
  const mode = fs.statSync(abs, { throwIfNoEntry: false })?.mode;
  const tmp = path.join(path.dirname(abs), `.env-tmp-${crypto.randomBytes(6).toString('hex')}`);
  try {
    fs.writeFileSync(tmp, content, { mode: mode !== undefined ? mode & 0o777 : 0o600 });
    fs.renameSync(tmp, abs);
  } catch (e) {
    try { fs.unlinkSync(tmp); } catch { /* no llegó a crearse */ }
    throw e;
  }
  return { file: rel, content, ignored: await isIgnored(repo, rel) };
}
