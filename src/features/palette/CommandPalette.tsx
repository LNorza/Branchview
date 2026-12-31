import * as D from '@radix-ui/react-dialog';
import { Command as Cmdk } from 'cmdk';
import { Cloud, FolderGit2, GitBranch, Plus } from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { relativeTime } from '../../lib/format';
import { useRepos } from '../../stores/repos';
import { Kbd } from '../../ui';
import { commandFor, commands } from './commands';
import { usePalette, type PaletteMode } from './store';

const PLACEHOLDER: Record<PaletteMode, string> = {
  commands: 'Escribe un comando…',
  branches: 'Cambiar a la rama… (o escribe un nombre nuevo para crearla)',
  repos: 'Cambiar de repositorio…',
  merge: 'Fusionar en la rama actual la rama…',
  delete: 'Eliminar la rama…',
};

const itemCls = 'flex cursor-default items-center gap-2.5 rounded-control px-2.5 py-1.5 text-base text-fg-secondary select-none data-[selected=true]:bg-accent-soft data-[selected=true]:text-fg';

function Item({ value, onSelect, icon, children, right, forceMount }: { value: string; onSelect: () => void; icon?: ReactNode; children: ReactNode; right?: ReactNode; forceMount?: boolean }) {
  return (
    <Cmdk.Item value={value} onSelect={onSelect} className={itemCls} forceMount={forceMount}>
      <span className="grid size-4 shrink-0 place-items-center text-fg-muted">{icon}</span>
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {right && <span className="shrink-0 text-sm text-fg-muted">{right}</span>}
    </Cmdk.Item>
  );
}

/** Paleta tipo VS Code: comandos, cambio de rama, de repositorio, fusionar y eliminar ramas. */
export function CommandPalette() {
  const { mode, open, close } = usePalette();
  const { branches, repos, current, statuses, loadBranches, switchTo, createBranch, mergeBranch, deleteBranch, select } = useRepos();
  const [query, setQuery] = useState('');

  useEffect(() => {
    if (!mode) return;
    setQuery('');
    if (mode !== 'commands' && mode !== 'repos') void loadBranches();
  }, [mode, loadBranches]);

  // Atajos globales. Se escuchan en la fase de captura para ganarle al campo de texto enfocado.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const c = commandFor(e);
      if (!c) return;
      e.preventDefault();
      if (usePalette.getState().mode && c.id === 'palette') return usePalette.getState().close();
      void c.run();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const head = current ? statuses[current]?.branch ?? null : null;
  const q = query.trim();
  const available = useMemo(() => (mode === 'commands' ? commands.filter((c) => c.when?.() ?? true) : []), [mode]);
  const go = (fn: () => void | Promise<unknown>) => { close(); void fn(); };

  const locals = branches.filter((b) => !b.remote);
  const remotes = branches.filter((b) => b.remote && !b.hasLocal);
  const exact = branches.some((b) => b.name === q);

  const branchRow = (b: (typeof branches)[number], onSelect: () => void) => (
    <Item key={b.name} value={b.name} onSelect={onSelect} icon={b.remote ? <Cloud className="size-4" /> : <GitBranch className="size-4" />}
      right={<>{b.isHead ? 'actual · ' : ''}{b.ahead > 0 && `↑${b.ahead} `}{b.behind > 0 && `↓${b.behind} `}{relativeTime(b.time)}</>}>
      <span className="font-mono text-sm">{b.name}</span><span className="ml-2 text-fg-subtle">{b.summary}</span>
    </Item>
  );

  let body: ReactNode = null;
  if (mode === 'commands') {
    const groups = [...new Set(available.map((c) => c.group))];
    body = groups.map((g) => (
      <Cmdk.Group key={g} heading={g} className="[&_[cmdk-group-heading]]:px-2.5 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:font-mono [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:text-fg-subtle">
        {available.filter((c) => c.group === g).map((c) => (
          <Item key={c.id} value={`${c.group} ${c.title}`} onSelect={() => go(c.run)} right={c.shortcut && <Kbd keys={c.shortcut} />}>{c.title}</Item>
        ))}
      </Cmdk.Group>
    ));
  } else if (mode === 'branches') {
    body = (
      <>
        {locals.map((b) => branchRow(b, () => go(() => switchTo({ name: b.name }))))}
        {remotes.length > 0 && <Cmdk.Group heading="En el servidor, aún sin rama local">{remotes.map((b) => branchRow(b, () => go(() => switchTo({ name: b.name, remote: true }))))}</Cmdk.Group>}
        {q && !exact && (
          <Item forceMount value={`__crear ${q}`} onSelect={() => go(() => createBranch(q))} icon={<Plus className="size-4" />}>
            Crear la rama nueva «<span className="font-mono text-sm text-accent">{q}</span>» y cambiar a ella
          </Item>
        )}
      </>
    );
  } else if (mode === 'merge') {
    body = branches.filter((b) => b.name !== head).map((b) => branchRow(b, () => go(() => mergeBranch(b.name))));
  } else if (mode === 'delete') {
    body = locals.filter((b) => !b.isHead).map((b) => branchRow(b, () => go(() => deleteBranch(b.name))));
  } else if (mode === 'repos') {
    body = repos.map((r) => (
      <Item key={r.path} value={`${r.name} ${r.path}`} onSelect={() => go(() => select(r.path))} icon={<FolderGit2 className="size-4" />} right={r.path === current ? 'abierto' : statuses[r.path]?.branch}>
        {r.name}<span className="ml-2 text-fg-subtle">{r.path}</span>
      </Item>
    ));
  }

  return (
    <D.Root open={!!mode} onOpenChange={(o) => { if (o && !mode) open('commands'); if (!o) close(); }}>
      <D.Portal>
        <D.Overlay className="anim-in fixed inset-0 z-40 bg-canvas/60" />
        <D.Content aria-describedby={undefined} className="anim-in fixed top-[14vh] left-1/2 z-50 w-[min(92vw,640px)] -translate-x-1/2 overflow-hidden rounded-panel bg-raised shadow-overlay">
          <D.Title className="sr-only">Paleta de comandos</D.Title>
          <div className="accent-rule" />
          <Cmdk label="Paleta de comandos" loop>
            <div className="flex items-center gap-2 border-b border-line px-3">
              <span className="font-mono text-accent" aria-hidden>&gt;</span>
              <Cmdk.Input value={query} onValueChange={setQuery} placeholder={mode ? PLACEHOLDER[mode] : ''} className="h-11 flex-1 bg-transparent text-md text-fg outline-none placeholder:text-fg-subtle" autoFocus />
            </div>
            <Cmdk.List className="max-h-[50vh] overflow-auto p-1.5">
              <Cmdk.Empty className="px-3 py-6 text-center text-base text-fg-muted">{mode === 'branches' && q ? 'Pulsa Enter para crear la rama' : 'Sin resultados'}</Cmdk.Empty>
              {body}
            </Cmdk.List>
          </Cmdk>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
