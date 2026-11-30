import fs from 'node:fs';
import path from 'node:path';

export interface Config { port: number | undefined; repos: string[] }

// dist/lib/config.js -> raíz del proyecto
export const FILE = process.env.BRANCHVIEW_CONFIG || path.join(__dirname, '..', '..', 'config.json');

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
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(cfg, null, 2) + '\n');
  fs.renameSync(tmp, FILE);
}
