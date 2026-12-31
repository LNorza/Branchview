import { useEffect, useRef, useState } from 'react';
import { EmptyState, Spinner } from '../../ui';
import { useRepos } from '../../stores/repos';
import { GraphRowView, ROW_H, graphWidth } from './GraphRowView';

const OVERSCAN = 8;

export function GraphView() {
  const { graph, selection, selectCommit, loadMore, loading } = useRepos();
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
      className="h-full overflow-auto"
      onScroll={(e) => {
        const el = e.currentTarget;
        setTop(el.scrollTop);
        if (graph.truncated && el.scrollTop + el.clientHeight > el.scrollHeight - ROW_H * 20) void loadMore();
      }}
    >
      <div style={{ height: total * ROW_H, position: 'relative' }}>
        <div style={{ position: 'absolute', top: start * ROW_H, left: 0, right: 0 }}>
          {graph.rows.slice(start, end).map((row) => (
            <GraphRowView key={row.id} row={row} width={width} selected={row.id === selectedId} onSelect={(id) => void selectCommit(id)} />
          ))}
        </div>
      </div>
    </div>
  );
}
