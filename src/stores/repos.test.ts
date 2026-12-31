import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RepoStatus } from '../api/types';

const status: RepoStatus = { branch: 'main', head: 'abc', upstream: 'origin/main', ahead: 0, behind: 0, staged: [], unstaged: [], untracked: [], conflicts: [], state: null };

const api = vi.hoisted(() => ({
  status: vi.fn(), graph: vi.fn(), watch: vi.fn(), stage: vi.fn(), unstage: vi.fn(), push: vi.fn(), stashList: vi.fn(),
  commit: vi.fn(), undoCommit: vi.fn(),
}));
vi.mock('../api', () => ({
  api,
  errorMessage: (e: unknown) => (e as { message?: string })?.message ?? String(e),
  errorCode: (e: unknown) => (e as { code?: string })?.code ?? null,
}));
const dialog = vi.hoisted(() => vi.fn());
vi.mock('../ui', () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  confirm: vi.fn(async () => true),
  showErrorDialog: dialog,
}));

import { useRepos } from './repos';

beforeEach(() => {
  vi.clearAllMocks();
  api.status.mockResolvedValue(status);
  api.graph.mockResolvedValue({ rows: [], lanes: 0, truncated: false });
  api.watch.mockResolvedValue(undefined);
  useRepos.setState({ current: '/r', statuses: { '/r': status }, busy: null, tab: 'changes', limit: 300, selection: null });
});

describe('acciones del store', () => {
  it('prepara archivos y relee el estado al terminar', async () => {
    api.stage.mockResolvedValue(undefined);
    await useRepos.getState().stage(['a.txt']);
    expect(api.stage).toHaveBeenCalledWith('/r', ['a.txt']);
    expect(api.status).toHaveBeenCalled();
    expect(useRepos.getState().busy).toBeNull();
  });

  it('ignora una segunda operación mientras hay una en curso (doble clic)', async () => {
    let release!: () => void;
    api.push.mockReturnValue(new Promise<void>((r) => { release = r; }));
    const first = useRepos.getState().push();
    await useRepos.getState().push(); // se ignora
    expect(api.push).toHaveBeenCalledTimes(1);
    release();
    await first;
  });

  it('un error de git abre el diálogo con explicación y relee igualmente', async () => {
    api.push.mockRejectedValue({ code: 'cli', message: " ! [rejected] main -> main (fetch first)" });
    await useRepos.getState().push();
    expect(dialog).toHaveBeenCalledWith(expect.objectContaining({ hint: expect.stringContaining('antes que tú') }));
    expect(api.status).toHaveBeenCalled();
    expect(useRepos.getState().busy).toBeNull();
  });

  it('commit y subir hace las dos cosas en orden', async () => {
    const order: string[] = [];
    api.commit.mockImplementation(async () => { order.push('commit'); return 'deadbeef'; });
    api.push.mockImplementation(async () => { order.push('push'); });
    expect(await useRepos.getState().makeCommit('msg', true)).toBe(true);
    expect(order).toEqual(['commit', 'push']);
  });

  it('si el commit falla no intenta subir', async () => {
    api.commit.mockRejectedValue({ code: 'cli', message: 'nothing to commit' });
    expect(await useRepos.getState().makeCommit('msg', true)).toBe(false);
    expect(api.push).not.toHaveBeenCalled();
  });
});
