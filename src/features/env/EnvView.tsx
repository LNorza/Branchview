import { AlertTriangle, FilePlus2, Save } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage } from '../../api';
import type { EnvFile } from '../../api/types';
import { cn } from '../../lib/cn';
import { useRepos } from '../../stores/repos';
import { Button, EmptyState, IconButton, SectionTitle, Textarea, ask, confirm, toast } from '../../ui';

export function EnvView() {
  const path = useRepos((s) => s.current);
  const [files, setFiles] = useState<EnvFile[] | null>(null);
  const [file, setFile] = useState<string | null>(null);
  const [orig, setOrig] = useState('');
  const [text, setText] = useState('');
  const [ignored, setIgnored] = useState(true);
  const dirty = text !== orig;

  const reload = useCallback(async () => {
    if (!path) return;
    try { setFiles(await api.envList(path)); } catch (e) { toast.error(errorMessage(e)); }
  }, [path]);

  useEffect(() => { setFile(null); setFiles(null); void reload(); }, [path, reload]);

  const open = async (f: string) => {
    if (!path) return;
    if (dirty && !(await confirm({ title: 'Cambios sin guardar', description: `Se perderán los cambios de «${file}».`, confirmLabel: 'Descartar', danger: true }))) return;
    try {
      const c = await api.envRead(path, f);
      setFile(c.file); setOrig(c.content); setText(c.content); setIgnored(c.ignored);
    } catch (e) { toast.error(errorMessage(e)); }
  };

  const save = async () => {
    if (!path || !file) return;
    try {
      const c = await api.envWrite(path, file, text);
      setOrig(c.content); setIgnored(c.ignored);
      toast.success(`«${file}» guardado`);
    } catch (e) { toast.error(errorMessage(e)); }
  };

  const create = async () => {
    if (!path) return;
    const name = await ask({ title: 'Nuevo archivo de entorno', label: 'Nombre (empieza con .env)', initial: '.env.local', confirmLabel: 'Crear' });
    if (!name) return;
    try {
      const c = await api.envWrite(path, name, '');
      await reload();
      setFile(c.file); setOrig(''); setText(''); setIgnored(c.ignored);
    } catch (e) { toast.error(errorMessage(e)); }
  };

  if (!path) return <EmptyState title="elige un repositorio" />;
  return (
    <div className="grid h-full min-h-0 grid-cols-[200px_1fr]">
      <aside className="flex min-h-0 flex-col border-r border-line bg-surface">
        <div className="flex items-center justify-between px-3 py-2">
          <SectionTitle count={files?.length}>archivos .env</SectionTitle>
          <IconButton icon={FilePlus2} size="sm" label="Crear archivo .env" onClick={() => void create()} />
        </div>
        <ul className="min-h-0 flex-1 overflow-auto px-1.5">
          {files?.length === 0 && <li className="px-2 py-1 text-sm text-fg-muted">No hay archivos .env en este repo.</li>}
          {files?.map((f) => (
            <li key={f.file}>
              <button onClick={() => void open(f.file)} className={cn('flex w-full items-center gap-1.5 rounded-control px-2 py-1.5 text-left text-base', file === f.file ? 'bg-accent-soft text-fg' : 'hover:bg-accent-faint')} title={f.file}>
                <span className="truncate font-mono text-sm">{f.file}</span>
                {!f.ignored && <AlertTriangle className="ml-auto size-3.5 shrink-0 text-warning" aria-label="No está en .gitignore" />}
              </button>
            </li>
          ))}
        </ul>
      </aside>
      <section className="flex min-h-0 flex-col">
        {!file ? (
          <EmptyState title="elige un archivo para editarlo" hint="Los valores se guardan tal cual, en el mismo archivo del repositorio." />
        ) : (
          <>
            <div className="flex items-center gap-2 border-b border-line bg-mid px-3 py-2">
              <span className="font-mono text-base text-fg">{file}</span>
              {dirty && <span className="text-sm text-warning">sin guardar</span>}
              <span className="flex-1" />
              <Button size="sm" variant="ghost" disabled={!dirty} onClick={() => setText(orig)}>Restablecer</Button>
              <Button size="sm" variant="primary" disabled={!dirty} onClick={() => void save()}><Save className="size-3.5" aria-hidden />Guardar</Button>
            </div>
            {!ignored && (
              <p className="flex items-center gap-2 border-b border-warning/30 bg-warning-soft px-3 py-1.5 text-sm text-fg-secondary">
                <AlertTriangle className="size-4 shrink-0 text-warning" aria-hidden />Este archivo no está en .gitignore: podrías subir contraseñas o claves por accidente.
              </p>
            )}
            <Textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 's' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); if (dirty) void save(); } }}
              spellCheck={false}
              aria-label={`Contenido de ${file}`}
              className="min-h-0 flex-1 resize-none rounded-none border-0 bg-canvas p-3 font-mono text-sm leading-[18px] focus-visible:ring-0"
            />
          </>
        )}
      </section>
    </div>
  );
}
