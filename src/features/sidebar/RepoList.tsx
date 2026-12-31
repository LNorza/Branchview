import { FolderPlus, GitBranch, Play, Plus, RotateCw, Square, X } from 'lucide-react';
import type { RepoStatus } from '../../api/types';
import { cn } from '../../lib/cn';
import { useRepos } from '../../stores/repos';
import { portOf, useRun } from '../../stores/run';
import { IconButton, SectionTitle } from '../../ui';

/** Estado en palabras: «2 cambios · 1 por subir · 3 por traer». */
export function statusText(s?: RepoStatus): string {
  if (!s) return '';
  const n = s.staged.length + s.unstaged.length + s.untracked.length + s.conflicts.length;
  const parts = [n && `${n} ${n === 1 ? 'cambio' : 'cambios'}`, s.ahead && `${s.ahead} por subir`, s.behind && `${s.behind} por traer`].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'al día';
}

export function RepoList() {
  const { repos, statuses, current, select, addRepo, addFolder, removeRepo } = useRepos();
  const { infos, start, stop, restart } = useRun();
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between px-3 py-2">
        <SectionTitle count={repos.length}>repositorios</SectionTitle>
        <span className="flex">
          <IconButton icon={Plus} label="Añadir repositorio" size="sm" onClick={() => void addRepo()} />
          <IconButton icon={FolderPlus} label="Añadir todos los repos de una carpeta" size="sm" onClick={() => void addFolder()} />
        </span>
      </div>
      <ul className="flex-1 overflow-auto px-1.5">
        {repos.map((r) => {
          const st = statuses[r.path];
          const run = infos[r.path];
          const dirty = st && st.staged.length + st.unstaged.length + st.untracked.length + st.conflicts.length > 0;
          return (
            <li key={r.path} className="group relative">
              <button
                onClick={() => void select(r.path)}
                className={cn('flex w-full flex-col gap-0.5 rounded-control px-2 py-1.5 text-left', current === r.path ? 'bg-accent-soft' : 'hover:bg-accent-faint')}
              >
                <span className="flex items-center gap-1.5">
                  {dirty && <span className="size-1.5 shrink-0 rounded-full bg-warning" aria-label="Con cambios" />}
                  <span className={cn('truncate font-medium', current === r.path ? 'text-fg' : 'text-fg-secondary')}>{r.name}</span>
                  {run?.running && <span className="flex shrink-0 items-center gap-1 font-mono text-xs text-success" title="En ejecución"><Play className="size-2.5 fill-current" aria-hidden />{portOf(run.url)}</span>}
                </span>
                <span className="flex items-center gap-1 text-sm text-fg-muted">
                  <GitBranch className="size-3 shrink-0" aria-hidden />
                  <span className="truncate font-mono text-xs">{st?.branch ?? '—'}</span>
                  <span className="truncate">{statusText(st)}</span>
                </span>
              </button>
              <span className="absolute top-1 right-1 hidden items-center group-focus-within:flex group-hover:flex">
                {run?.running ? (
                  <>
                    <IconButton icon={RotateCw} size="sm" label="Reiniciar" onClick={() => void restart(r.path)} />
                    <IconButton icon={Square} size="sm" variant="danger-ghost" label="Detener" onClick={() => void stop(r.path)} />
                  </>
                ) : (
                  <IconButton icon={Play} size="sm" label="Iniciar el proyecto" onClick={() => void start(r.path)} />
                )}
              </span>
              <button
                aria-label={`Quitar ${r.name} de la lista`}
                title="Quitar de la lista (no borra nada)"
                onClick={() => void removeRepo(r.path)}
                className="absolute right-1.5 bottom-1.5 hidden rounded-chip p-0.5 text-fg-subtle group-hover:block hover:text-fg"
              ><X className="size-3.5" aria-hidden /></button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
