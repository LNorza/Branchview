import { Minus, Plus, Trash2, Undo2 } from 'lucide-react';
import type { ChangeKind, DiffSide, FileChange } from '../../api/types';
import { cn } from '../../lib/cn';
import { useRepos } from '../../stores/repos';
import { Button, IconButton, SectionTitle } from '../../ui';
import { CommitBox } from './CommitBox';

const LETTER: Record<ChangeKind, [string, string]> = {
  added: ['A', 'text-success'],
  modified: ['M', 'text-warning'],
  deleted: ['D', 'text-danger'],
  renamed: ['R', 'text-accent'],
  typechange: ['T', 'text-warning'],
  conflicted: ['!', 'text-danger'],
  untracked: ['U', 'text-success'],
};

interface GroupProps {
  title: string;
  files: FileChange[];
  side: DiffSide;
  /** «staged» se quita con −; el resto se prepara con +. */
  staged?: boolean;
  /** Mensaje del botón de grupo y de cada archivo. */
  bulk: string;
}

function Group({ title, files, side, staged, bulk }: GroupProps) {
  const { selection, selectFile, stage, unstage, discard, busy } = useRepos();
  if (files.length === 0) return null;
  const all = files.map((f) => f.path);
  return (
    <div className="mb-3">
      <div className="mb-1 flex items-center justify-between px-3">
        <SectionTitle count={files.length}>{title}</SectionTitle>
        {bulk && <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => void (staged ? unstage(all) : stage(all))}>{bulk}</Button>}
      </div>
      {files.map((f) => {
        const [letter, tone] = LETTER[f.kind];
        const on = selection?.kind === 'file' && selection.path === f.path && selection.side === side;
        const slash = f.path.lastIndexOf('/');
        return (
          <div key={side + f.path} className={cn('group flex items-center', on ? 'bg-accent-soft' : 'hover:bg-accent-faint')}>
            <button onClick={() => void selectFile(f.path, side)} className={cn('flex min-w-0 flex-1 items-center gap-2 px-3 py-1 text-left text-base', on && 'text-fg')} title={f.path}>
              <span className={cn('w-3 shrink-0 text-center font-mono text-xs font-semibold', tone)}>{letter}</span>
              <span className="truncate">{f.path.slice(slash + 1)}</span>
              {slash > 0 && <span className="truncate text-sm text-fg-subtle">{f.path.slice(0, slash)}</span>}
            </button>
            <span className="mr-1 hidden shrink-0 group-focus-within:flex group-hover:flex">
              {!staged && side !== 'staged' && f.kind !== 'conflicted' && (
                <IconButton size="sm" variant="danger-ghost" icon={side === 'untracked' ? Trash2 : Undo2} label={side === 'untracked' ? 'Borrar archivo' : 'Descartar cambios'} disabled={!!busy} onClick={() => void discard(f.path, side)} />
              )}
              <IconButton size="sm" icon={staged ? Minus : Plus} label={staged ? 'Quitar de lo preparado' : f.kind === 'conflicted' ? 'Marcar como resuelto' : 'Preparar'} disabled={!!busy} onClick={() => void (staged ? unstage([f.path]) : stage([f.path]))} />
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function ChangesPanel() {
  const { current, statuses, mergeAbort, busy } = useRepos();
  const st = current ? statuses[current] : undefined;
  if (!st) return null;
  const total = st.staged.length + st.unstaged.length + st.untracked.length + st.conflicts.length;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-auto py-2">
        {st.state === 'merge' && (
          <div className="mx-3 mb-3 flex items-center gap-2 rounded-control border border-warning/40 bg-warning-soft p-2.5 text-base text-fg-secondary">
            <span className="flex-1">{st.conflicts.length ? 'Merge en curso: resuelve los conflictos, márcalos con + y haz commit.' : 'Merge en curso sin conflictos pendientes: haz commit para terminarlo.'}</span>
            <Button size="sm" variant="danger-ghost" disabled={!!busy} onClick={() => void mergeAbort()}>Cancelar merge</Button>
          </div>
        )}
        {total === 0 && st.state === null && <p className="p-4 text-base text-fg-muted">✓ No hay cambios: todo está guardado en commits.</p>}
        <Group title="conflictos" files={st.conflicts} side="unstaged" bulk="" />
        <Group title="preparados" files={st.staged} side="staged" staged bulk="Quitar todo" />
        <Group title="modificados" files={st.unstaged} side="unstaged" bulk="Preparar todo" />
        <Group title="nuevos" files={st.untracked} side="untracked" bulk="Preparar todo" />
      </div>
      <CommitBox />
    </div>
  );
}
