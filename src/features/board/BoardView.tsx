import { ArrowDown, ArrowUp, Download, RefreshCw } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { cn } from '../../lib/cn';
import { useRepos } from '../../stores/repos';
import { portOf, useRun } from '../../stores/run';
import { useUi } from '../../stores/ui';
import { Button, Checkbox, EmptyState, IconButton } from '../../ui';
import { statusText } from '../sidebar/RepoList';

/** Todos los repos en una tabla: rama, estado y acciones de red por fila. */
export function BoardView() {
  const { repos, statuses, boardBusy, boardOp, fetchAll, refreshStatuses, select } = useRepos();
  const infos = useRun((s) => s.infos);
  const setBoard = useUi((u) => u.setBoard);
  const [onlyPending, setOnlyPending] = useState(false);

  useEffect(() => { void refreshStatuses(); }, [refreshStatuses]);

  const rows = useMemo(() => repos.filter((r) => {
    if (!onlyPending) return true;
    const s = statuses[r.path];
    return !!s && (s.staged.length + s.unstaged.length + s.untracked.length + s.conflicts.length + s.ahead + s.behind > 0 || !s.upstream);
  }), [repos, statuses, onlyPending]);

  const busyAll = boardBusy.includes('*');
  const open = (path: string) => { setBoard(false); void select(path); };

  if (repos.length === 0) return <EmptyState title="no hay repositorios" hint="Añade alguno desde la lista lateral." />;
  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-3 border-b border-line bg-mid px-4 py-2">
        <h2 className="font-mono text-sm font-medium text-fg-muted"><span className="text-accent">&gt;</span> tablero <span className="rounded-chip bg-raised px-1 text-2xs">{rows.length}</span></h2>
        <span className="flex-1" />
        <Checkbox checked={onlyPending} onChange={setOnlyPending} label="Solo con pendientes" />
        <Button disabled={busyAll} loading={busyAll} onClick={() => void fetchAll()}><RefreshCw className="size-3.5" aria-hidden />Buscar cambios en todos</Button>
        <Button variant="ghost" onClick={() => setBoard(false)}>Cerrar <kbd className="ml-1 rounded-chip border border-line-strong px-1 font-mono text-2xs text-fg-muted">Esc</kbd></Button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <table className="w-full border-separate border-spacing-0 text-left text-base">
          <caption className="sr-only">Estado de todos los repositorios</caption>
          <thead className="sticky top-0 z-10 bg-surface text-sm text-fg-muted">
            <tr>
              {['Repositorio', 'Rama', 'Estado', 'Acciones'].map((h) => <th key={h} scope="col" className="border-b border-line px-4 py-2 font-medium">{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const s = statuses[r.path];
              const busy = boardBusy.includes(r.path) || busyAll;
              const run = infos[r.path];
              const dirty = !!s && s.staged.length + s.unstaged.length + s.untracked.length + s.conflicts.length > 0;
              return (
                <tr key={r.path} className="group hover:bg-accent-faint">
                  <td className="border-b border-line px-4 py-2">
                    <button className="flex flex-col text-left" onClick={() => open(r.path)} title="Abrir este repositorio">
                      <span className="flex items-center gap-1.5 font-medium text-fg">
                        {dirty && <span className="size-1.5 rounded-full bg-warning" aria-label="Con cambios" />}{r.name}
                        {run?.running && <span className="font-mono text-xs text-success">▶ {portOf(run.url)}</span>}
                      </span>
                      <span className="max-w-72 truncate text-sm text-fg-subtle">{r.path}</span>
                    </button>
                  </td>
                  <td className="border-b border-line px-4 py-2 font-mono text-sm">{s ? (s.branch ?? <span className="text-fg-subtle">sin rama</span>) : '…'}</td>
                  <td className={cn('border-b border-line px-4 py-2', s?.conflicts.length ? 'text-danger' : 'text-fg-secondary')}>
                    {!s ? '…' : s.branch && !s.upstream ? `${statusText(s) === 'al día' ? '' : `${statusText(s)} · `}sin publicar` : statusText(s)}
                  </td>
                  <td className="border-b border-line px-4 py-1">
                    <span className="flex gap-0.5">
                      <IconButton icon={RefreshCw} size="sm" label="Buscar cambios (fetch)" disabled={busy || !s} onClick={() => void boardOp(r.path, 'fetch')} />
                      <IconButton icon={ArrowDown} size="sm" label={s && s.behind > 0 ? `Traer ${s.behind} (pull)` : 'Traer (pull)'} disabled={busy || !s || s.behind === 0} onClick={() => void boardOp(r.path, 'pull')} />
                      <IconButton icon={s && s.upstream ? ArrowUp : Download} size="sm" label={s && !s.upstream ? 'Publicar rama' : s && s.ahead > 0 ? `Subir ${s.ahead} (push)` : 'Subir (push)'}
                        disabled={busy || !s || !s.branch || (!!s.upstream && s.ahead === 0)} onClick={() => void boardOp(r.path, 'push')} />
                    </span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 && <p className="p-6 text-center text-base text-fg-muted">Ningún repositorio tiene pendientes. 🎉</p>}
      </div>
    </div>
  );
}
