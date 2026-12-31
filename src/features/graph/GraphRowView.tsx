import { memo } from 'react';
import type { GraphRow, RefLabel, Seg } from '../../api/types';
import { LANE_VAR, authorColor, initials, relativeTime } from '../../lib/format';
import { cn } from '../../lib/cn';
import { ContextMenu, type MenuEntry } from '../../ui';

export const ROW_H = 30;
export const LANE_W = 14;
const MAX_LANES = 12;

export const graphWidth = (lanes: number): number => Math.min(lanes, MAX_LANES) * LANE_W + 10;
const x = (lane: number): number => Math.min(lane, MAX_LANES - 1) * LANE_W + LANE_W / 2 + 4;

function Lines({ row, width }: { row: GraphRow; width: number }) {
  const mid = ROW_H / 2;
  const cx = x(row.col);
  // Los carriles que llegan o salen se dibujan como curvas suaves hasta el nodo.
  const curve = (from: Seg, top: boolean) => {
    const fx = x(from.lane);
    const [y0, y1] = top ? [0, mid] : [mid, ROW_H];
    const [ax, bx] = top ? [fx, cx] : [cx, fx];
    const d = ax === bx ? `M${ax} ${y0}V${y1}` : `M${ax} ${y0}C${ax} ${(y0 + y1) / 2} ${bx} ${(y0 + y1) / 2} ${bx} ${y1}`;
    return <path key={`${top ? 'u' : 'd'}${from.lane}`} d={d} stroke={LANE_VAR(from.color)} strokeWidth={1.75} fill="none" />;
  };
  return (
    <svg width={width} height={ROW_H} className="shrink-0" aria-hidden>
      {row.pass.map((s) => <path key={`p${s.lane}`} d={`M${x(s.lane)} 0V${ROW_H}`} stroke={LANE_VAR(s.color)} strokeWidth={1.75} fill="none" />)}
      {row.up.map((s) => curve(s, true))}
      {row.down.map((s) => curve(s, false))}
      <circle cx={cx} cy={mid} r={4} fill="var(--color-canvas)" stroke={LANE_VAR(row.color)} strokeWidth={2} />
      {row.parents.length > 1 && <circle cx={cx} cy={mid} r={1.6} fill={LANE_VAR(row.color)} />}
    </svg>
  );
}

function Chip({ l, onOpen }: { l: RefLabel; onOpen: (l: RefLabel) => void }) {
  const tone =
    l.isHead ? 'border-accent bg-accent-soft text-accent'
    : l.kind === 'tag' ? 'border-warning/40 bg-warning-soft text-warning'
    : l.kind === 'remote' ? 'border-line-strong bg-raised text-fg-muted'
    : 'border-lane-1/40 bg-lane-1/10 text-lane-1';
  return <span className={cn('max-w-40 shrink-0 truncate rounded-chip border px-1.5 font-mono text-2xs', tone)} title={l.kind === 'tag' ? l.name : `${l.name} · doble clic para cambiar a esta rama`} onDoubleClick={(e) => { e.stopPropagation(); onOpen(l); }}>{l.name}</span>;
}

export interface RowActions {
  select: (id: string) => void;
  /** Doble clic: cambia a la rama indicada, o a la primera rama del commit. */
  open: (row: GraphRow, ref?: RefLabel) => void;
  menu: (row: GraphRow) => MenuEntry[];
}

interface Props { row: GraphRow; width: number; selected: boolean; actions: RowActions }

export const GraphRowView = memo(function GraphRowView({ row, width, selected, actions }: Props) {
  return (
    <ContextMenu entries={actions.menu(row)}>
    <div
      id={`commit-${row.id}`}
      role="option"
      aria-selected={selected}
      onClick={() => actions.select(row.id)}
      onDoubleClick={() => actions.open(row)}
      className={cn('flex cursor-default items-center gap-2 pr-3 text-base', selected ? 'bg-accent-soft' : 'hover:bg-accent-faint')}
      style={{ height: ROW_H }}
    >
      <Lines row={row} width={width} />
      {row.refs.length > 0 && <span className="flex max-w-[45%] min-w-0 shrink gap-1 overflow-hidden">{row.refs.slice(0, 3).map((l) => <Chip key={l.kind + l.name} l={l} onOpen={(ref) => actions.open(row, ref)} />)}{row.refs.length > 3 && <span className="text-2xs text-fg-subtle">+{row.refs.length - 3}</span>}</span>}
      <span className={cn('min-w-0 flex-1 truncate', selected ? 'text-fg' : 'text-fg-secondary')}>{row.summary}</span>
      <span
        className="hidden size-5 shrink-0 place-items-center rounded-full text-2xs font-semibold text-canvas @sm:grid"
        style={{ background: LANE_VAR(authorColor(row.email)) }}
        title={`${row.author} <${row.email}>`}
      >{initials(row.author)}</span>
      <span className="hidden w-14 shrink-0 font-mono text-xs text-fg-muted @md:block">{row.short}</span>
      <span className="w-[4.5rem] shrink-0 text-right text-sm whitespace-nowrap text-fg-muted">{relativeTime(row.time)}</span>
    </div>
    </ContextMenu>
  );
});
