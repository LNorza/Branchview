import { api } from '../../api';
import { useRepos } from '../../stores/repos';
import { ask, toast } from '../../ui';
import { useRun } from '../../stores/run';
import { useUi } from '../../stores/ui';
import { checkUpdates, setUpdatesEnabled, updatesEnabled } from '../../lib/updates';
import { usePalette } from './store';

/** Un comando se declara una vez: la paleta, los atajos y los menús lo usan. */
export interface Command {
  id: string;
  title: string;
  group: string;
  /** Formato «mod+shift+p». */
  shortcut?: string;
  /** Si devuelve false el comando no aparece ni se puede lanzar con atajo. */
  when?: () => boolean;
  run: () => void | Promise<void>;
}

const s = () => useRepos.getState();
const status = () => (s().current ? s().statuses[s().current!] : undefined);
const hasRepo = () => !!s().current;
const running = () => !!(s().current && useRun.getState().infos[s().current!]?.running);
const hasUpstream = () => !!status()?.upstream;

export const commands: Command[] = [
  { id: 'palette', title: 'Mostrar todos los comandos', group: 'General', shortcut: 'mod+shift+p', run: () => usePalette.getState().open('commands') },

  { id: 'branch.switch', title: 'Cambiar de rama…', group: 'Ramas', shortcut: 'mod+b', when: hasRepo, run: () => usePalette.getState().open('branches') },
  { id: 'branch.create', title: 'Crear rama nueva…', group: 'Ramas', when: hasRepo, run: () => s().createBranch() },
  { id: 'branch.rename', title: 'Renombrar la rama actual…', group: 'Ramas', when: () => !!status()?.branch, run: () => s().renameBranch() },
  { id: 'branch.merge', title: 'Fusionar una rama en la actual…', group: 'Ramas', when: () => !!status()?.branch, run: () => usePalette.getState().open('merge') },
  { id: 'branch.delete', title: 'Eliminar una rama…', group: 'Ramas', when: hasRepo, run: () => usePalette.getState().open('delete') },
  { id: 'merge.abort', title: 'Cancelar el merge en curso', group: 'Ramas', when: () => status()?.state === 'merge', run: () => s().mergeAbort() },

  { id: 'git.fetch', title: 'Buscar cambios en el servidor (fetch)', group: 'Sincronizar', when: hasRepo, run: () => s().fetch() },
  { id: 'git.pull', title: 'Traer cambios (pull)', group: 'Sincronizar', when: hasUpstream, run: () => s().pull(false) },
  { id: 'git.pull-rebase', title: 'Traer cambios y reaplicar los míos (pull --rebase)', group: 'Sincronizar', when: hasUpstream, run: () => s().pull(true) },
  { id: 'git.push', title: 'Subir cambios (push)', group: 'Sincronizar', shortcut: 'mod+shift+u', when: () => !!status()?.branch, run: () => s().push() },
  { id: 'git.sync', title: 'Sincronizar (traer, reaplicar y subir)', group: 'Sincronizar', when: hasUpstream, run: () => s().sync() },

  { id: 'commit.focus', title: 'Escribir el mensaje del commit', group: 'Cambios', shortcut: 'mod+shift+c', when: hasRepo, run: () => {
    s().clearSelection();
    s().setTab('changes');
    setTimeout(() => document.getElementById('commit-message')?.focus(), 0);
  } },
  { id: 'commit.stage-all', title: 'Preparar todos los cambios', group: 'Cambios', when: hasRepo, run: () => s().stage([]) },
  { id: 'commit.unstage-all', title: 'Quitar todo de lo preparado', group: 'Cambios', when: hasRepo, run: () => s().unstage([]) },

  { id: 'stash.save', title: 'Guardar los cambios en un stash…', group: 'Stash', when: hasRepo, run: async () => {
    const m = await ask({ title: 'Guardar en stash', label: 'Mensaje (opcional)', confirmLabel: 'Guardar' });
    if (m !== null) await s().stashSave(m, true);
  } },
  { id: 'stash.pop', title: 'Aplicar y quitar el último stash', group: 'Stash', when: hasRepo, run: async () => {
    const list = await api.stashList(s().current!).catch(() => []);
    if (list.length === 0) toast.info('No hay nada guardado en stash');
    else await s().stashApply(0, true);
  } },
  { id: 'stash.view', title: 'Ver los stash', group: 'Stash', when: hasRepo, run: () => { s().clearSelection(); s().setTab('stash'); } },

  { id: 'run.start', title: 'Iniciar el proyecto (Run)', group: 'Run', when: () => hasRepo() && !running(), run: () => useRun.getState().start(s().current!) },
  { id: 'run.stop', title: 'Detener el proyecto', group: 'Run', when: running, run: () => useRun.getState().stop(s().current!) },
  { id: 'run.restart', title: 'Reiniciar el proyecto', group: 'Run', when: running, run: () => useRun.getState().restart(s().current!) },
  { id: 'view.board', title: 'Abrir el tablero de repositorios', group: 'Vistas', shortcut: 'mod+shift+b', run: () => useUi.getState().setBoard(!useUi.getState().board) },
  { id: 'view.run', title: 'Ver el log de Run', group: 'Vistas', shortcut: 'mod+shift+r', when: hasRepo, run: () => useUi.getState().setView('run') },
  { id: 'view.env', title: 'Editar archivos .env', group: 'Vistas', when: hasRepo, run: () => useUi.getState().setView('env') },
  { id: 'view.history', title: 'Ver el historial', group: 'Vistas', when: hasRepo, run: () => useUi.getState().setView('history') },

  { id: 'app.check-updates', title: 'Buscar actualizaciones ahora', group: 'General', run: () => checkUpdates(true) },
  { id: 'app.toggle-updates', title: 'Buscar actualizaciones al iniciar: activar o desactivar', group: 'General', run: () => {
    setUpdatesEnabled(!updatesEnabled());
    toast.info(updatesEnabled() ? 'Se buscarán actualizaciones al abrir la app' : 'No se buscarán actualizaciones al abrir la app');
  } },

  { id: 'repo.switch', title: 'Cambiar de repositorio…', group: 'Repositorios', shortcut: 'mod+shift+o', run: () => usePalette.getState().open('repos') },
  { id: 'repo.add', title: 'Añadir un repositorio…', group: 'Repositorios', run: () => s().addRepo() },
  { id: 'repo.add-folder', title: 'Añadir todos los repositorios de una carpeta…', group: 'Repositorios', run: () => s().addFolder() },
  { id: 'repo.refresh', title: 'Actualizar', group: 'Repositorios', shortcut: 'mod+r', when: hasRepo, run: () => s().refresh() },
];

/** ¿Coincide el evento con «mod+shift+p»? `mod` es Ctrl en Windows/Linux y ⌘ en macOS. */
export function matches(e: KeyboardEvent, shortcut: string): boolean {
  const parts = shortcut.toLowerCase().split('+');
  const key = parts[parts.length - 1]!;
  const mods = new Set(parts.slice(0, -1));
  return (
    (e.ctrlKey || e.metaKey) === mods.has('mod') &&
    e.shiftKey === mods.has('shift') &&
    e.altKey === mods.has('alt') &&
    e.key.toLowerCase() === key
  );
}

/** Devuelve el comando que corresponde a un atajo, si está disponible ahora. */
export function commandFor(e: KeyboardEvent): Command | undefined {
  return commands.find((c) => c.shortcut && matches(e, c.shortcut) && (c.when?.() ?? true));
}
