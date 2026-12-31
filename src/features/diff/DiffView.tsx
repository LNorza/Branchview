import type { FileDiff } from '../../api/types';
import { cn } from '../../lib/cn';

const SIGN = { add: '+', del: '−', context: ' ' } as const;

export function DiffView({ diff }: { diff: FileDiff }) {
  if (diff.binary) return <p className="p-4 text-base text-fg-muted">Archivo binario: no hay vista previa.</p>;
  if (diff.hunks.length === 0) return <p className="p-4 text-base text-fg-muted">Sin diferencias de contenido.</p>;
  return (
    <div className="font-mono text-sm leading-[18px]">
      {diff.hunks.map((h, i) => (
        <section key={i}>
          <div className="sticky top-0 bg-mid px-3 py-1 text-xs text-fg-subtle">{h.header}</div>
          {h.lines.map((l, j) => (
            <div
              key={j}
              className={cn('flex whitespace-pre', l.kind === 'add' && 'bg-diff-add-bg', l.kind === 'del' && 'bg-diff-del-bg')}
            >
              <span className="w-10 shrink-0 pr-2 text-right text-fg-subtle select-none">{l.oldNo ?? ''}</span>
              <span className="w-10 shrink-0 pr-2 text-right text-fg-subtle select-none">{l.newNo ?? ''}</span>
              <span className={cn('w-4 shrink-0 select-none', l.kind === 'add' && 'text-diff-add', l.kind === 'del' && 'text-diff-del')}>{SIGN[l.kind]}</span>
              <span className={cn('pr-4', l.kind === 'add' && 'text-diff-add', l.kind === 'del' && 'text-diff-del')}>{l.text}</span>
            </div>
          ))}
        </section>
      ))}
      {diff.truncated && <p className="p-3 text-xs text-warning">Diff recortado por tamaño.</p>}
    </div>
  );
}
