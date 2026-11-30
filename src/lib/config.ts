import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface Config { port: number | undefined; repos: string[] }

/**
 * Dónde se guarda la lista de repos:
 *  1. BRANCHVIEW_CONFIG, si está definida.
 *  2. config.json en la raíz del proyecto, si existe (uso desde un clon).
 *  3. ~/.config/branchview/config.json (instalación global).
 */
function resolveFile(): string {
  if (process.env.BRANCHVIEW_CONFIG) return process.env.BRANCHVIEW_CONFIG;
  const local = path.join(__dirname, '..', '..', 'config.json'); // dist/lib -> raíz
  if (fs.existsSync(local)) return local;
  return path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'branchview', 'config.json');
}
export const FILE = resolveFile();

export function load(): Config {
  try {
    const raw: unknown = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    const r = (raw && typeof raw === 'object' ? raw : {}) as { port?: unknown; repos?: unknown };
    return {
      port: typeof r.port === 'number' ? r.port : undefined,
      repos: Array.isArray(r.repos) ? r.repos.filter((x): x is string => typeof x === 'string') : [],
    };
  } catch {
    return { port: undefined, repos: [] };
  }
}

export function save(cfg: Config): void {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2) + '\n');
  fs.renameSync(tmp, FILE);
}
