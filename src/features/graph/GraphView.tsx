import { useEffect, useMemo, useRef, useState } from 'react';
import { Copy, GitBranch, GitMerge, Plus, Tag, Trash2 } from 'lucide-react';
import type { GraphRow, RefLabel } from '../../api/types';
import { EmptyState, Spinner, toast, type MenuEntry } from '../../ui';
import { useRepos } from '../../stores/repos';
import { GraphRowView, ROW_H, graphWidth, type RowActions } from './GraphRowView';

const OVERSCAN = 8;

export function GraphView() {
  const { graph, selection, loadMore, loading, current, statuses } = useRepos();
  const head = current ? statuses[current]?.branch ?? null : null;
  const actions = useMemo<RowActions>(() => {
    const s = () => useRepos.getState();
    const switchRef = (l: RefLabel) => s().switchTo({ name: l.name, remote: l.kind === 'remote' && !s().branches.some((b) => !b.remote && b.name === l.name.slice(l.name.indexOf('/') + 1)) });
    return {
      select: (id) => void s().selectCommit(id),
      open: (row: GraphRow, ref?: RefLabel) => {
        const target = ref ?? row.refs.find((l) => l.kind === 'local') ?? row.refs.find((l) => l.kind === 'remote');
        if (target && target.kind !== 'tag' && !target.isHead) void switchRef(target);
      },
      menu: (row: GraphRow): MenuEntry[] => {
        const entries: MenuEntry[] = [];
        for (const l of row.refs) {
          if (l.kind === 'tag') {
            entries.push({ label: `Eliminar la etiqueta «${l.name}»`, icon: Trash2, danger: true, onSelect: () => void s().deleteTag(l.name) });
            continue;
          }
          if (!l.isHead) entries.push({ label: `Cambiar a «${l.name}»`, icon: GitBranch, onSelect: () => void switchRef(l) });
          if (!l.isHead && head) entries.push({ label: `Fusionar «${l.name}» en «${head}»`, icon: GitMerge, onSelect: () => void s().mergeBranch(l.name) });
          if (l.kind === 'local' && !l.isHead) entries.push({ label: `Eliminar la rama «${l.name}»`, icon: Trash2, danger: true, onSelect: () => void s().deleteBranch(l.name) });
        }
        entries.push({ label: 'Crear rama aquí…', icon: Plus, onSelect: () => void s().createBranch(undefined, row.id) });
        entries.push({ label: 'Crear etiqueta aquí…', icon: Tag, onSelect: () => void s().createTag(row.id) });
        entries.push({ label: 'Ir a este commit (sin rama)', icon: GitBranch, onSelect: () => void s().switchTo({ name: row.id, detach: true }) });
        entries.push({ label: 'Copiar el hash', icon: Copy, onSelect: () => void navigator.clipboard.writeText(row.id).then(() => toast.info('Hash copiado')) });
        return entries;
      },
    };
  }, [head]);
  const ref = useRef<HTMLDivElement>(null);
  const [top, setTop] = useState(0);
  const [h, setH] = useState(600);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setH(el.clientHeight));
    ro.observe(el);
    setH(el.clientHeight);
    return () => ro.disconnect();
  }, []);

  const total0 = graph?.rows.length ?? 0;
  const selectedIdx = graph && selection?.kind === 'commit' ? graph.rows.findIndex((r) => r.id === selection.id) : -1;

  /** Flechas, j/k, Inicio/Fin y Re Pág/Av Pág mueven la selección; el commit elegido se mantiene a la vista. */
  const onKey = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!graph || total0 === 0 || e.ctrlKey || e.metaKey || e.altKey) return;
    const page = Math.max(1, Math.floor(h / ROW_H) - 1);
    const moves: Record<string, number> = {
      ArrowDown: selectedIdx + 1, j: selectedIdx + 1, ArrowUp: selectedIdx - 1, k: selectedIdx - 1,
      PageDown: selectedIdx + page, PageUp: selectedIdx - page, Home: 0, End: total0 - 1,
    };
    if (!(e.key in moves)) return;
    e.preventDefault();
    const i = Math.min(total0 - 1, Math.max(0, moves[e.key]!));
    void useRepos.getState().selectCommit(graph.rows[i]!.id);
    const el = ref.current;
    if (el) {
      if (i * ROW_H < el.scrollTop) el.scrollTop = i * ROW_H;
      else if ((i + 1) * ROW_H > el.scrollTop + el.clientHeight) el.scrollTop = (i + 1) * ROW_H - el.clientHeight;
    }
    if (graph.truncated && i > total0 - 30) void loadMore();
  };

  if (!graph) return <div className="grid h-full place-items-center">{loading && <Spinner label="Cargando historial" />}</div>;
  if (graph.rows.length === 0) return <EmptyState title="sin commits todavía" hint="Cuando hagas el primer commit aparecerá aquí." />;

  const total = graph.rows.length;
  const start = Math.max(0, Math.floor(top / ROW_H) - OVERSCAN);
  const end = Math.min(total, Math.ceil((top + h) / ROW_H) + OVERSCAN);
  const width = graphWidth(graph.lanes);
  const selectedId = selection?.kind === 'commit' ? selection.id : null;

  return (
    <div
      ref={ref}
      role="listbox"
      aria-label="Historial de commits"
      aria-activedescendant={selectedIdx >= 0 ? `commit-${graph.rows[selectedIdx]!.id}` : undefined}
      tabIndex={0}
      onKeyDown={onKey}
      className="@container h-full overflow-auto"
      onScroll={(e) => {
        const el = e.currentTarget;
        setTop(el.scrollTop);
        if (graph.truncated && el.scrollTop + el.clientHeight > el.scrollHeight - ROW_H * 20) void loadMore();
      }}
    >
      <div style={{ height: total * ROW_H, position: 'relative' }}>
        <div style={{ position: 'absolute', top: start * ROW_H, left: 0, right: 0 }}>
          {graph.rows.slice(start, end).map((row) => (
            <GraphRowView key={row.id} row={row} width={width} selected={row.id === selectedId} actions={actions} />
          ))}
        </div>
      </div>
    </div>
  );
}
