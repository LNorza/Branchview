import type { ChangeKind, DiffSide, FileChange } from '../../api/types';
import { cn } from '../../lib/cn';
import { useRepos } from '../../stores/repos';
import { SectionTitle } from '../../ui';

const LETTER: Record<ChangeKind, [string, string]> = {
  added: ['A', 'text-success'],
  modified: ['M', 'text-warning'],
  deleted: ['D', 'text-danger'],
  renamed: ['R', 'text-accent'],
  typechange: ['T', 'text-warning'],
  conflicted: ['!', 'text-danger'],
  untracked: ['U', 'text-success'],
};

function Group({ title, files, side }: { title: string; files: FileChange[]; side: DiffSide }) {
  const { selection, selectFile } = useRepos();
  if (files.length === 0) return null;
  return (
    <div className="mb-3">
      <SectionTitle count={files.length} className="mb-1 px-3">{title}</SectionTitle>
      {files.map((f) => {
        const [letter, tone] = LETTER[f.kind];
        const on = selection?.kind === 'file' && selection.path === f.path && selection.side === side;
        const slash = f.path.lastIndexOf('/');
        return (
          <button
            key={side + f.path}
            onClick={() => void selectFile(f.path, side)}
            className={cn('flex w-full items-center gap-2 px-3 py-1 text-left text-base', on ? 'bg-accent-soft text-fg' : 'hover:bg-accent-faint')}
            title={f.path}
          >
            <span className={cn('w-3 shrink-0 text-center font-mono text-xs font-semibold', tone)}>{letter}</span>
            <span className="truncate">{f.path.slice(slash + 1)}</span>
            {slash > 0 && <span className="truncate text-sm text-fg-subtle">{f.path.slice(0, slash)}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function ChangesPanel() {
  const { current, statuses } = useRepos();
  const st = current ? statuses[current] : undefined;
  if (!st) return null;
  const total = st.staged.length + st.unstaged.length + st.untracked.length + st.conflicts.length;
  if (total === 0) return <p className="p-4 text-base text-fg-muted">✓ No hay cambios: todo está guardado en commits.</p>;
  return (
    <div className="py-2">
      <Group title="conflictos" files={st.conflicts} side="unstaged" />
      <Group title="preparados" files={st.staged} side="staged" />
      <Group title="modificados" files={st.unstaged} side="unstaged" />
      <Group title="nuevos" files={st.untracked} side="untracked" />
    </div>
  );
}
