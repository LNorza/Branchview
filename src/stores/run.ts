import { create } from 'zustand';
import { api } from '../api';
import type { RunEvent, RunInfo, RunLine } from '../api/types';
import { confirm, toast } from '../ui';
import { report, useRepos } from './repos';
import { useUi } from './ui';

const MAX_LINES = 5000;

interface RunState {
  infos: Record<string, RunInfo>;
  logs: Record<string, RunLine[]>;
  /** Comando guardado por repo. */
  commands: Record<string, string>;
  suggestions: Record<string, string | null>;
  /** Carga lo que ya existe (procesos en marcha, comandos guardados). */
  init: () => Promise<void>;
  apply: (e: RunEvent) => void;
  /** Trae el log del repo (útil al abrir la vista o tras recargar la ventana). */
  loadLogs: (path: string) => Promise<void>;
  loadSuggestion: (path: string) => Promise<void>;
  saveCommand: (path: string, command: string) => Promise<boolean>;
  /** Inicia con el comando dado (o el guardado). Si es nuevo, pide confirmación y lo guarda. */
  start: (path: string, command?: string) => Promise<void>;
  stop: (path: string) => Promise<void>;
  restart: (path: string, command?: string) => Promise<void>;
  clear: (path: string) => Promise<void>;
}

/** Añade líneas nuevas sin repetir (por id) y recorta el exceso. */
export function mergeLines(cur: RunLine[], incoming: RunLine[]): RunLine[] {
  const last = cur.length ? cur[cur.length - 1]!.id : 0;
  const fresh = incoming.filter((l) => l.id > last);
  if (fresh.length === 0) return cur;
  const all = cur.concat(fresh);
  return all.length > MAX_LINES ? all.slice(all.length - MAX_LINES) : all;
}

export const useRun = create<RunState>((set, get) => ({
  infos: {},
  logs: {},
  commands: {},
  suggestions: {},

  init: async () => {
    const [infos, commands] = await Promise.all([api.runAllInfo().catch(() => []), api.runCommands().catch(() => ({}))]);
    set({ infos: Object.fromEntries(infos), commands });
  },

  apply: (e) => {
    if (e.kind === 'state') set((s) => ({ infos: { ...s.infos, [e.path]: e.info } }));
    else set((s) => ({ logs: { ...s.logs, [e.path]: mergeLines(s.logs[e.path] ?? [], e.lines) } }));
  },

  loadLogs: async (path) => {
    try {
      const log = await api.runLogs(path, 0);
      set((s) => ({ infos: { ...s.infos, [path]: log.info }, logs: { ...s.logs, [path]: mergeLines(s.logs[path] ?? [], log.lines) } }));
    } catch (e) { report(e); }
  },

  loadSuggestion: async (path) => {
    if (path in get().suggestions) return;
    const sug = await api.runSuggest(path).catch(() => null);
    set((s) => ({ suggestions: { ...s.suggestions, [path]: sug } }));
  },

  saveCommand: async (path, command) => {
    const prev = get().commands[path] ?? '';
    const next = command.trim();
    if (next === prev) return true;
    if (next) {
      const ok = await confirm({
        title: 'Guardar el comando de ejecución',
        description: `Este comando se ejecutará en tu equipo, dentro de la carpeta del repositorio:\n\n${next}\n\n¿Confías en él?`,
        confirmLabel: 'Guardar',
      });
      if (!ok) return false;
    }
    try {
      set({ commands: await api.runSaveCommand(path, next) });
      return true;
    } catch (e) { report(e); return false; }
  },

  start: async (path, command) => {
    const cmd = (command ?? get().commands[path] ?? '').trim();
    if (!cmd) {
      useUi.getState().setView('run');
      toast.info('Configura primero el comando a ejecutar en este repositorio.');
      return;
    }
    if (cmd !== (get().commands[path] ?? '') && !(await get().saveCommand(path, cmd))) return;
    try { await api.runStart(path, cmd); } catch (e) { report(e, 'No se pudo iniciar'); }
  },

  stop: async (path) => { try { await api.runStop(path); } catch (e) { report(e, 'No se pudo detener'); } },

  restart: async (path, command) => {
    const cmd = (command ?? get().commands[path] ?? '').trim();
    if (!cmd) return get().start(path);
    if (cmd !== (get().commands[path] ?? '') && !(await get().saveCommand(path, cmd))) return;
    try { await api.runRestart(path, cmd); } catch (e) { report(e, 'No se pudo reiniciar'); }
  },

  clear: async (path) => {
    await api.runClear(path).catch(() => undefined);
    set((s) => ({ logs: { ...s.logs, [path]: [] } }));
  },
}));

/** Nombres de los repos con un proceso en marcha. */
export const runningRepos = (): string[] => {
  const { infos } = useRun.getState();
  return useRepos.getState().repos.filter((r) => infos[r.path]?.running).map((r) => r.name);
};

/** «:5173» a partir de la URL local del proceso. */
export const portOf = (url: string | null): string | null => {
  if (!url) return null;
  try { const p = new URL(url).port; return p ? `:${p}` : null; } catch { return null; }
};
