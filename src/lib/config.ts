import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface Config { port: number | undefined; repos: string[]; checkUpdates: boolean; /** Comando de ejecución por repo (pestaña Run). */ commands: Record<string, string> }

/** Carpeta de configuración del usuario según el sistema operativo. */
function userConfigDir(): string {
  const home = os.homedir();
  if (process.platform === 'win32') return path.join(process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'branchview');
  if (process.platform === 'darwin') return path.join(home, 'Library', 'Application Support', 'branchview');
  return path.join(process.env.XDG_CONFIG_HOME || path.join(home, '.config'), 'branchview');
}

/**
 * Dónde se guarda la lista de repos:
 *  1. BRANCHVIEW_CONFIG, si está definida.
 *  2. config.json en la raíz del proyecto, si existe (uso desde un clon).
 *  3. La carpeta de configuración del usuario (la comparten el comando y la app de escritorio).
 */
function resolveFile(): string {
  if (process.env.BRANCHVIEW_CONFIG) return process.env.BRANCHVIEW_CONFIG;
  const local = path.join(__dirname, '..', '..', 'config.json'); // dist/lib -> raíz
  if (fs.existsSync(local)) return local;
  return path.join(userConfigDir(), 'config.json');
}
export const FILE = resolveFile();

export function load(): Config {
  try {
    const raw: unknown = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    const r = (raw && typeof raw === 'object' ? raw : {}) as { port?: unknown; repos?: unknown; checkUpdates?: unknown; commands?: unknown };
    return {
      port: typeof r.port === 'number' ? r.port : undefined,
      repos: Array.isArray(r.repos) ? r.repos.filter((x): x is string => typeof x === 'string') : [],
      checkUpdates: r.checkUpdates !== false, // activado salvo que se desactive
      commands: r.commands && typeof r.commands === 'object' && !Array.isArray(r.commands)
        ? Object.fromEntries(Object.entries(r.commands).filter((e): e is [string, string] => typeof e[1] === 'string')) : {},
    };
  } catch {
    return { port: undefined, repos: [], checkUpdates: true, commands: {} };
  }
}

export function save(cfg: Config): void {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2) + '\n');
  fs.renameSync(tmp, FILE);
}
