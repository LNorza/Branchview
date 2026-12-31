import { useEffect, useState } from 'react';
import { relativeTime } from '../../lib/format';
import { useRepos } from '../../stores/repos';
import { Button, Checkbox, Input, SectionTitle } from '../../ui';

export function StashPanel() {
  const { stashes, loadStashes, stashSave, stashApply, stashDrop, busy, current, statuses } = useRepos();
  const [msg, setMsg] = useState('');
  const [untracked, setUntracked] = useState(true);
  useEffect(() => { void loadStashes(); }, [loadStashes, current]);
  const st = current ? statuses[current] : undefined;
  const dirty = !!st && st.staged.length + st.unstaged.length + st.untracked.length > 0;

  return (
    <div className="flex flex-col gap-4 overflow-auto p-3">
      <div className="flex flex-col gap-2">
        <SectionTitle>guardar cambios para después</SectionTitle>
        <Input value={msg} placeholder="Mensaje (opcional)" aria-label="Mensaje del stash" onChange={(e) => setMsg(e.target.value)} />
        <Checkbox checked={untracked} onChange={setUntracked} label="Incluir archivos nuevos (sin seguimiento)" />
        <Button variant="primary" className="self-start" disabled={!dirty || !!busy} onClick={() => void stashSave(msg, untracked).then(() => setMsg(''))}>Guardar en stash</Button>
        {!dirty && <p className="text-sm text-fg-subtle">No hay cambios que guardar.</p>}
      </div>
      <div className="flex flex-col gap-1">
        <SectionTitle count={stashes.length}>guardados</SectionTitle>
        {stashes.length === 0 && <p className="text-base text-fg-muted">Todavía no hay nada guardado.</p>}
        {stashes.map((s) => (
          <div key={s.index} className="flex flex-col gap-1.5 rounded-control border border-line bg-raised p-2.5">
            <span className="text-base text-fg-secondary">{s.message}</span>
            <span className="text-sm text-fg-muted">{relativeTime(s.time)}</span>
            <div className="flex gap-1.5">
              <Button size="sm" disabled={!!busy} title="Aplica los cambios y conserva el stash" onClick={() => void stashApply(s.index, false)}>Aplicar</Button>
              <Button size="sm" disabled={!!busy} title="Aplica los cambios y elimina el stash" onClick={() => void stashApply(s.index, true)}>Aplicar y quitar</Button>
              <Button size="sm" variant="danger-ghost" disabled={!!busy} onClick={() => void stashDrop(s.index)}>Eliminar</Button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
