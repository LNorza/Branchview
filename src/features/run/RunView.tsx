import { Copy, ExternalLink, Eraser, Play, RotateCw, Square } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../api';
import { parseAnsi, stripAnsi } from '../../lib/ansi';
import { cn } from '../../lib/cn';
import { portOf, useRun } from '../../stores/run';
import { useRepos } from '../../stores/repos';
import { Button, EmptyState, IconButton, Input, toast } from '../../ui';

const LINE_H = 18;
const OVERSCAN = 10;
const NO_LINES: never[] = [];

function since(ms: number | null, now: number): string {
  if (!ms) return '';
  const s = Math.max(0, Math.floor((now - ms) / 1000));
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min`;
  return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
}

export function RunView() {
  const path = useRepos((s) => s.current);
  const info = useRun((s) => (path ? s.infos[path] : undefined));
  const lines = useRun((s) => (path ? s.logs[path] : undefined)) ?? NO_LINES;
  const saved = useRun((s) => (path ? s.commands[path] : undefined)) ?? '';
  const suggestion = useRun((s) => (path ? s.suggestions[path] : undefined));
  const { start, stop, restart, clear, loadLogs, loadSuggestion } = useRun();

  const [draft, setDraft] = useState(saved);
  const [filter, setFilter] = useState('');
  const [now, setNow] = useState(Date.now());
  const ref = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const [top, setTop] = useState(0);
  const [h, setH] = useState(400);

  useEffect(() => { setDraft(saved); }, [path, saved]);
  useEffect(() => { if (path) { void loadLogs(path); void loadSuggestion(path); } }, [path, loadLogs, loadSuggestion]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 5000); return () => clearInterval(t); }, []);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setH(el.clientHeight));
    ro.observe(el);
    setH(el.clientHeight);
    return () => ro.disconnect();
  }, [path]);

  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return q ? lines.filter((l) => stripAnsi(l.t).toLowerCase().includes(q)) : lines;
  }, [lines, filter]);

  // Si estabas al final, el log sigue a la salida nueva; si subiste a leer, no te mueve.
  useEffect(() => {
    const el = ref.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [shown.length]);

  if (!path) return <EmptyState title="elige un repositorio" />;
  const running = !!info?.running;
  const dirty = draft.trim() !== saved;
  const url = info?.url ?? null;
  const port = portOf(url);

  const status = running
    ? info?.stopping ? 'deteniendo…' : `en ejecución desde hace ${since(info?.startedAt ?? null, now)}`
    : info?.startedAt ? (info.code === 0 ? 'terminó sin errores' : `terminó con error (${info.signal ? `señal ${info.signal}` : `código ${info.code}`})`) : 'detenido';

  const start0 = Math.max(0, Math.floor(top / LINE_H) - OVERSCAN);
  const end = Math.min(shown.length, Math.ceil((top + h) / LINE_H) + OVERSCAN);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-col gap-2 border-b border-line bg-mid p-3">
        <div className="flex items-center gap-2">
          <Input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !running && draft.trim()) void start(path, draft); if (e.key === 'Escape') setDraft(saved); }}
            placeholder="Comando a ejecutar, p. ej. npm run dev"
            aria-label="Comando de ejecución"
            className="flex-1 font-mono"
          />
          {!running && <Button variant="primary" disabled={!draft.trim()} onClick={() => void start(path, draft)}><Play className="size-3.5" aria-hidden />Iniciar</Button>}
          {running && (
            <>
              <Button variant="secondary" disabled={info?.stopping} onClick={() => void restart(path, draft)}><RotateCw className="size-3.5" aria-hidden />Reiniciar</Button>
              <Button variant="danger-ghost" disabled={info?.stopping} onClick={() => void stop(path)}><Square className="size-3.5" aria-hidden />Detener</Button>
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
          <span className={cn('flex items-center gap-1.5', running ? 'text-success' : info?.startedAt && info.code !== 0 ? 'text-danger' : 'text-fg-muted')}>
            <span className={cn('size-2 rounded-full', running ? 'bg-success' : info?.startedAt && info.code !== 0 ? 'bg-danger' : 'bg-fg-subtle')} aria-hidden />{status}
          </span>
          {running && url && (
            <button className="flex items-center gap-1 text-accent hover:text-accent-hover" onClick={() => void api.openLocal(url).catch((e) => toast.error(String(e)))}>
              <ExternalLink className="size-3.5" aria-hidden />Abrir localhost{port}
            </button>
          )}
          {!saved && !draft && suggestion && <button className="text-accent hover:text-accent-hover" onClick={() => setDraft(suggestion)}>Usar «{suggestion}»</button>}
          {dirty && !running && <span className="text-fg-subtle">Se guardará al iniciar (Esc descarta)</span>}
          <span className="flex-1" />
          <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filtrar log" aria-label="Filtrar el log" className="h-6 w-36" />
          <IconButton icon={Copy} size="sm" label="Copiar el log (lo que se ve)" onClick={() => void navigator.clipboard.writeText(shown.map((l) => stripAnsi(l.t)).join('\n')).then(() => toast.info('Log copiado'))} />
          <IconButton icon={Eraser} size="sm" label="Limpiar el log" onClick={() => void clear(path)} />
        </div>
      </div>

      <div
        ref={ref}
        role="log"
        aria-label="Salida del proceso"
        className="min-h-0 flex-1 overflow-auto bg-canvas py-2 font-mono text-sm"
        onScroll={(e) => {
          const el = e.currentTarget;
          setTop(el.scrollTop);
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < LINE_H * 2;
        }}
      >
        {shown.length === 0 ? (
          <p className="px-4 text-fg-subtle">{lines.length ? 'Ninguna línea coincide con el filtro.' : 'La salida del proceso aparecerá aquí.'}</p>
        ) : (
          <div style={{ height: shown.length * LINE_H, position: 'relative', minWidth: 'max-content' }}>
            <div style={{ position: 'absolute', top: start0 * LINE_H, left: 0, right: 0 }}>
              {shown.slice(start0, end).map((l) => (
                <div key={l.id} className={cn('px-4 whitespace-pre', l.s === 'sys' ? 'text-fg-subtle italic' : 'text-fg-secondary')} style={{ height: LINE_H, lineHeight: `${LINE_H}px` }}>
                  {l.s === 'sys' ? l.t : parseAnsi(l.t).map((sp, i) => (
                    <span key={i} style={{ color: sp.color, fontWeight: sp.bold ? 600 : undefined, opacity: sp.dim ? 0.6 : undefined, fontStyle: sp.italic ? 'italic' : undefined, textDecoration: sp.underline ? 'underline' : undefined }}>{sp.text}</span>
                  ))}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
