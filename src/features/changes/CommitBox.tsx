import { create } from 'zustand';
import { useRepos } from '../../stores/repos';
import { Button, Kbd, Textarea } from '../../ui';

/** Borradores por repo: el mensaje a medias sobrevive al cambiar de repo. */
const useDrafts = create<{ drafts: Record<string, string>; set: (path: string, v: string) => void }>((set) => ({
  drafts: {},
  set: (path, v) => set((s) => ({ drafts: { ...s.drafts, [path]: v } })),
}));

export function CommitBox() {
  const { current, statuses, makeCommit, busy } = useRepos();
  const { drafts, set } = useDrafts();
  const st = current ? statuses[current] : undefined;
  if (!current || !st) return null;
  const msg = drafts[current] ?? '';
  const merging = st.state === 'merge' && st.conflicts.length === 0;
  const canCommit = (st.staged.length > 0 || merging) && msg.trim().length > 0 && !busy && st.conflicts.length === 0;

  const go = async (andPush: boolean) => {
    if (!canCommit) return;
    if (await makeCommit(msg, andPush)) set(current, '');
  };

  const why = st.conflicts.length ? 'Resuelve los conflictos primero' : st.staged.length === 0 && !merging ? 'Prepara archivos con + para incluirlos' : !msg.trim() ? 'Escribe un mensaje' : '';

  return (
    <div className="flex flex-col gap-2 border-t border-line bg-mid p-3">
      <Textarea
        id="commit-message"
        rows={3}
        value={msg}
        placeholder="Mensaje del commit"
        aria-label="Mensaje del commit"
        onChange={(e) => set(current, e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); void go(false); } }}
        className="resize-none"
      />
      <div className="flex items-center gap-2">
        <Button variant="primary" disabled={!canCommit} loading={busy === 'Haciendo commit'} onClick={() => void go(false)} title={why || undefined}>
          Commit <Kbd keys="mod+enter" className="opacity-70" />
        </Button>
        <Button disabled={!canCommit} onClick={() => void go(true)} title={why || 'Hace el commit y lo sube al servidor'}>Commit y subir</Button>
        {why && <span className="truncate text-sm text-fg-subtle">{why}</span>}
      </div>
    </div>
  );
}
