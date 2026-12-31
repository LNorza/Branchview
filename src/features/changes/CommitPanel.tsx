import { useRepos } from '../../stores/repos';
import { authorColor, initials, LANE_VAR, relativeTime } from '../../lib/format';
import { DiffView } from '../diff/DiffView';

/** Detalle de un commit: quién, cuándo, mensaje y archivos con su diff. */
export function CommitPanel() {
  const { commit } = useRepos();
  if (!commit) return null;
  return (
    <div className="flex flex-col">
      <header className="flex flex-col gap-2 border-b border-line p-4">
        <h2 className="text-md font-semibold text-fg">{commit.summary}</h2>
        {commit.body && <p className="text-base whitespace-pre-wrap text-fg-muted">{commit.body}</p>}
        <div className="flex items-center gap-2 text-sm text-fg-muted">
          <span className="grid size-5 place-items-center rounded-full text-2xs font-semibold text-canvas" style={{ background: LANE_VAR(authorColor(commit.email)) }}>{initials(commit.author)}</span>
          <span className="text-fg-secondary">{commit.author}</span>
          <span>· {relativeTime(commit.time)}</span>
          <span className="font-mono text-xs">{commit.id.slice(0, 7)}</span>
        </div>
      </header>
      {commit.files.map((f) => (
        <details key={f.path} open={commit.files.length <= 5} className="border-b border-line">
          <summary className="flex cursor-pointer items-center gap-2 bg-surface px-4 py-1.5 text-base">
            <span className="truncate">{f.path}</span>
            <span className="ml-auto font-mono text-xs"><span className="text-diff-add">+{f.additions}</span> <span className="text-diff-del">−{f.deletions}</span></span>
          </summary>
          <DiffView diff={f} />
        </details>
      ))}
    </div>
  );
}
