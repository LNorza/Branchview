import { useEffect } from 'react';
import { GitBranch, LayoutGrid } from 'lucide-react';
import { api } from './api';
import { useRepos } from './stores/repos';
import { ChangesPanel } from './features/changes/ChangesPanel';
import { CommitPanel } from './features/changes/CommitPanel';
import { DiffView } from './features/diff/DiffView';
import { CommandPalette } from './features/palette/CommandPalette';
import { usePalette } from './features/palette/store';
import { GraphView } from './features/graph/GraphView';
import { StashPanel } from './features/changes/StashPanel';
import { SyncButton } from './features/repo/SyncButton';
import { BoardView } from './features/board/BoardView';
import { EnvView } from './features/env/EnvView';
import { RunView } from './features/run/RunView';
import { RepoList } from './features/sidebar/RepoList';
import { useRun } from './stores/run';
import { useUi } from './stores/ui';
import { cn } from './lib/cn';
import { checkUpdates, updatesEnabled } from './lib/updates';
import { Button, EmptyState, FeedbackHost, IconButton, Toaster, TooltipProvider } from './ui';

export function App() {
  const { current, statuses, repos, diff, selection, commit, tab, stashes, init, refresh, addRepo, clearSelection, setTab } = useRepos();

  useEffect(() => {
    void init();
    void useRun.getState().init();
    // Un aviso discreto de versión nueva unos segundos después de abrir (se puede desactivar desde la paleta).
    const upd = setTimeout(() => { if (updatesEnabled()) void checkUpdates(); }, 4000);
    const unRun = api.onRunEvent((e) => useRun.getState().apply(e));
    // El vigilante avisa de cambios en disco; al volver a la ventana también se relee.
    const un = api.onRepoChanged((p) => { if (p === useRepos.getState().current) void refresh(); });
    const onFocus = () => { void refresh(); if (useUi.getState().board) void useRepos.getState().refreshStatuses(); };
    const onEsc = (e: KeyboardEvent) => { if (e.key === 'Escape' && useUi.getState().board && !document.querySelector('[role=dialog]')) useUi.getState().setBoard(false); };
    window.addEventListener('keydown', onEsc);
    window.addEventListener('focus', onFocus);
    return () => { clearTimeout(upd); void un.then((f) => f()); void unRun.then((f) => f()); window.removeEventListener('focus', onFocus); window.removeEventListener('keydown', onEsc); };
  }, [init, refresh]);

  const st = current ? statuses[current] : undefined;
  const name = repos.find((r) => r.path === current)?.name;
  const detail = selection?.kind === 'file' ? diff : commit;
  const view = useUi((u) => u.view);
  const setView = useUi((u) => u.setView);
  const board = useUi((u) => u.board);
  const setBoard = useUi((u) => u.setBoard);
  const running = useRun((r) => (current ? r.infos[current]?.running : false));
  const total = st ? st.staged.length + st.unstaged.length + st.untracked.length + st.conflicts.length : 0;

  return (
    <TooltipProvider>
      <div className="flex h-full flex-col">
        <header className="flex h-10 shrink-0 items-center gap-3 border-b border-line bg-mid px-3">
          <GitBranch className="size-4 text-accent" aria-hidden />
          <span className="font-semibold text-fg">{name ?? 'Branchview'}</span>
          {st && (
            <button
              onClick={() => usePalette.getState().open('branches')}
              title="Cambiar de rama (Ctrl+B)"
              className="flex items-center gap-1.5 rounded-control border border-accent/40 bg-accent-soft px-2 py-0.5 font-mono text-xs text-accent hover:bg-accent/20"
            >
              <GitBranch className="size-3" aria-hidden />{st.branch ?? 'sin rama'}
              <span className="text-accent/60" aria-hidden>▾</span>
            </button>
          )}
          <span className="flex-1" />
          <IconButton icon={LayoutGrid} label={board ? 'Cerrar el tablero' : 'Tablero de todos los repositorios'} shortcut="mod+shift+b" onClick={() => setBoard(!board)} />
          <SyncButton />
        </header>
        {board ? (
          <main className="min-h-0 flex-1"><BoardView /></main>
        ) : repos.length === 0 ? (
          <EmptyState title="añade tu primer repositorio" hint="Elige una carpeta con un repositorio git." action={<Button variant="primary" onClick={() => void addRepo()}>Añadir repositorio</Button>} />
        ) : (
          <main className="grid min-h-0 flex-1 grid-cols-[220px_minmax(300px,1fr)_minmax(300px,420px)]">
            <aside className="border-r border-line bg-surface"><RepoList /></aside>
            <section className="flex min-h-0 min-w-0 flex-col border-r border-line">
              <nav className="flex shrink-0 gap-1 border-b border-line px-2 pt-1.5" aria-label="Vista central">
                {([['history', 'Historial'], ['run', 'Run'], ['env', 'Env']] as const).map(([id, label]) => (
                  <button key={id} aria-pressed={view === id} onClick={() => setView(id)}
                    className={cn('-mb-px flex items-center gap-1.5 border-b-2 px-2.5 py-1.5 text-base', view === id ? 'border-accent text-fg' : 'border-transparent text-fg-muted hover:text-fg')}>
                    {label}{id === 'run' && running && <span className="size-1.5 rounded-full bg-success" aria-label="En ejecución" />}
                  </button>
                ))}
              </nav>
              <div className="min-h-0 flex-1">{view === 'history' ? <GraphView /> : view === 'run' ? <RunView /> : <EnvView />}</div>
            </section>
            <section className="flex min-h-0 min-w-0 flex-col bg-surface">
              {selection && detail ? (
                <div className="min-h-0 flex-1 overflow-auto">
                  <button className="px-4 pt-3 text-sm text-fg-muted hover:text-fg" onClick={clearSelection}>← volver</button>
                  {selection.kind === 'file' && diff ? <DiffView diff={diff} /> : <CommitPanel />}
                </div>
              ) : (
                <>
                  <nav className="flex shrink-0 gap-1 border-b border-line px-2 pt-1.5" aria-label="Panel derecho">
                    {([['changes', 'Cambios', total], ['stash', 'Stash', stashes.length]] as const).map(([id, label, n]) => (
                      <button key={id} aria-pressed={tab === id} onClick={() => setTab(id)}
                        className={cn('-mb-px border-b-2 px-2.5 py-1.5 text-base', tab === id ? 'border-accent text-fg' : 'border-transparent text-fg-muted hover:text-fg')}>
                        {label}{n > 0 && <span className="ml-1.5 rounded-chip bg-raised px-1 text-2xs text-fg-muted">{n}</span>}
                      </button>
                    ))}
                  </nav>
                  {tab === 'changes' ? <ChangesPanel /> : <StashPanel />}
                </>
              )}
            </section>
          </main>
        )}
      </div>
      <CommandPalette />
      <FeedbackHost />
      <Toaster />
    </TooltipProvider>
  );
}
