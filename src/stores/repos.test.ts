import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RepoStatus } from '../api/types';

const status: RepoStatus = { branch: 'main', head: 'abc', upstream: 'origin/main', ahead: 0, behind: 0, staged: [], unstaged: [], untracked: [], conflicts: [], state: null };

const api = vi.hoisted(() => ({
  status: vi.fn(), graph: vi.fn(), watch: vi.fn(), stage: vi.fn(), unstage: vi.fn(), push: vi.fn(), stashList: vi.fn(),
  commit: vi.fn(), undoCommit: vi.fn(), switchBranch: vi.fn(), fetch: vi.fn(), pull: vi.fn(), branches: vi.fn(), createBranch: vi.fn(), deleteBranch: vi.fn(),
}));
vi.mock('../api', () => ({
  api,
  errorMessage: (e: unknown) => (e as { message?: string })?.message ?? String(e),
  errorCode: (e: unknown) => (e as { code?: string })?.code ?? null,
}));
const dialog = vi.hoisted(() => vi.fn());
const ui = vi.hoisted(() => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  confirm: vi.fn(async () => true),
  choose: vi.fn(),
  ask: vi.fn(),
  showErrorDialog: dialog,
}));
vi.mock('../ui', () => ui);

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

  describe('cambio de rama', () => {
    beforeEach(() => {
      api.switchBranch.mockResolvedValue(undefined);
      api.branches.mockResolvedValue([]);
      api.stashList.mockResolvedValue([]);
    });

    it('con el árbol limpio cambia sin preguntar', async () => {
      expect(await useRepos.getState().switchTo({ name: 'otra' })).toBe(true);
      expect(ui.choose).not.toHaveBeenCalled();
      expect(api.switchBranch).toHaveBeenCalledWith('/r', 'otra', expect.objectContaining({ autoStash: false }));
    });

    it('si ya estás en esa rama no hace nada', async () => {
      expect(await useRepos.getState().switchTo({ name: 'main' })).toBe(true);
      expect(api.switchBranch).not.toHaveBeenCalled();
    });

    it('con cambios pregunta y respeta «guardar en stash»', async () => {
      useRepos.setState({ statuses: { '/r': { ...status, unstaged: [{ path: 'a', kind: 'modified' }] } } });
      ui.choose.mockResolvedValue('stash');
      expect(await useRepos.getState().switchTo({ name: 'otra' })).toBe(true);
      expect(api.switchBranch).toHaveBeenCalledWith('/r', 'otra', expect.objectContaining({ autoStash: true }));
    });

    it('con cambios y «llevarlos» no guarda stash', async () => {
      useRepos.setState({ statuses: { '/r': { ...status, untracked: [{ path: 'a', kind: 'untracked' }] } } });
      ui.choose.mockResolvedValue('carry');
      await useRepos.getState().switchTo({ name: 'otra' });
      expect(api.switchBranch).toHaveBeenCalledWith('/r', 'otra', expect.objectContaining({ autoStash: false }));
    });

    it('si se cancela el diálogo no se toca nada', async () => {
      useRepos.setState({ statuses: { '/r': { ...status, unstaged: [{ path: 'a', kind: 'modified' }] } } });
      ui.choose.mockResolvedValue(null);
      expect(await useRepos.getState().switchTo({ name: 'otra' })).toBe(false);
      expect(api.switchBranch).not.toHaveBeenCalled();
    });

    it('con un merge a medias se niega a cambiar', async () => {
      useRepos.setState({ statuses: { '/r': { ...status, state: 'merge' } } });
      expect(await useRepos.getState().switchTo({ name: 'otra' })).toBe(false);
      expect(ui.toast.error).toHaveBeenCalled();
      expect(api.switchBranch).not.toHaveBeenCalled();
    });

    it('ofrece recuperar los cambios guardados al volver a una rama', async () => {
      api.stashList.mockResolvedValue([{ index: 0, message: 'On otra: branchview: cambios en otra', time: 1 }]);
      await useRepos.getState().switchTo({ name: 'otra' });
      expect(ui.toast.info).toHaveBeenCalledWith(expect.stringContaining('cambios guardados'), expect.objectContaining({ action: expect.objectContaining({ label: 'Recuperarlos' }) }));
    });

    it('un nombre nuevo crea la rama y cambia a ella', async () => {
      api.createBranch.mockResolvedValue(undefined);
      await useRepos.getState().createBranch('feat/x');
      expect(api.createBranch).toHaveBeenCalledWith('/r', 'feat/x', null, true);
    });
  });

  describe('tablero', () => {
    beforeEach(() => {
      useRepos.setState({ repos: [{ path: '/r', name: 'r' }, { path: '/o', name: 'o' }], boardBusy: [] });
      api.fetch.mockResolvedValue(undefined);
      api.pull.mockResolvedValue(undefined);
      api.push.mockResolvedValue(undefined);
    });

    it('una acción de fila no necesita que el repo esté abierto y refresca solo su estado', async () => {
      await useRepos.getState().boardOp('/o', 'pull');
      expect(api.pull).toHaveBeenCalledWith('/o', false);
      expect(api.status).toHaveBeenCalledWith('/o');
      expect(useRepos.getState().boardBusy).toEqual([]);
    });

    it('un error en una fila se reporta y libera el bloqueo', async () => {
      api.push.mockRejectedValue({ code: 'cli', message: 'Authentication failed' });
      await useRepos.getState().boardOp('/o', 'push');
      expect(dialog).toHaveBeenCalledWith(expect.objectContaining({ hint: expect.stringContaining('credenciales') }));
      expect(useRepos.getState().boardBusy).toEqual([]);
    });

    it('«Buscar en todos» revisa cada repo y sigue aunque alguno falle', async () => {
      api.fetch.mockImplementation(async (p: string) => { if (p === '/o') throw new Error('sin red'); });
      await useRepos.getState().fetchAll();
      expect(api.fetch).toHaveBeenCalledTimes(2);
      expect(ui.toast.error).toHaveBeenCalledWith(expect.stringContaining('1 repositorio'));
      expect(useRepos.getState().boardBusy).toEqual([]);
    });

    it('no lanza dos «buscar en todos» a la vez', async () => {
      useRepos.setState({ boardBusy: ['*'] });
      await useRepos.getState().fetchAll();
      expect(api.fetch).not.toHaveBeenCalled();
    });
  });
});
