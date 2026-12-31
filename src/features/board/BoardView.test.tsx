import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RepoStatus } from '../../api/types';

vi.mock('../../api', () => ({ api: {}, errorMessage: String, errorCode: () => null }));

import { useRepos } from '../../stores/repos';
import { useRun } from '../../stores/run';
import { useUi } from '../../stores/ui';
import { TooltipProvider } from '../../ui';
import { BoardView } from './BoardView';

const st = (o: Partial<RepoStatus> = {}): RepoStatus => ({ branch: 'main', head: 'abc', upstream: 'origin/main', ahead: 0, behind: 0, staged: [], unstaged: [], untracked: [], conflicts: [], state: null, ...o });
const boardOp = vi.fn();
const fetchAll = vi.fn();
const select = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  useUi.setState({ board: true });
  useRun.setState({ infos: {} });
  useRepos.setState({
    repos: [{ path: '/a', name: 'alfa' }, { path: '/b', name: 'beta' }, { path: '/c', name: 'gamma' }],
    statuses: {
      '/a': st(),
      '/b': st({ ahead: 2, behind: 1, unstaged: [{ path: 'x', kind: 'modified' }] }),
      '/c': st({ upstream: null }),
    },
    boardBusy: [], boardOp, fetchAll, select, refreshStatuses: async () => {},
  });
});

const view = () => render(<TooltipProvider><BoardView /></TooltipProvider>);
const row = (name: string) => screen.getByRole('row', { name: new RegExp(name) });

describe('Tablero', () => {
  it('muestra el estado de cada repo en palabras', () => {
    view();
    expect(within(row('alfa')).getByText('al día')).toBeInTheDocument();
    expect(within(row('beta')).getByText('1 cambio · 2 por subir · 1 por traer')).toBeInTheDocument();
    expect(within(row('gamma')).getByText(/sin publicar/)).toBeInTheDocument();
  });

  it('habilita Traer y Subir solo cuando corresponde', () => {
    view();
    const al = row('alfa');
    expect(within(al).getByRole('button', { name: /Traer/ })).toBeDisabled();
    expect(within(al).getByRole('button', { name: /Subir/ })).toBeDisabled();
    const be = row('beta');
    expect(within(be).getByRole('button', { name: 'Traer 1 (pull)' })).toBeEnabled();
    expect(within(be).getByRole('button', { name: 'Subir 2 (push)' })).toBeEnabled();
    expect(within(row('gamma')).getByRole('button', { name: 'Publicar rama' })).toBeEnabled();
  });

  it('las acciones de una fila actúan sobre ese repo', async () => {
    view();
    await userEvent.click(within(row('beta')).getByRole('button', { name: 'Subir 2 (push)' }));
    expect(boardOp).toHaveBeenCalledWith('/b', 'push');
    await userEvent.click(within(row('alfa')).getByRole('button', { name: /Buscar cambios/ }));
    expect(boardOp).toHaveBeenCalledWith('/a', 'fetch');
  });

  it('«solo con pendientes» oculta los repos al día', async () => {
    view();
    await userEvent.click(screen.getByRole('checkbox', { name: 'Solo con pendientes' }));
    expect(screen.queryByRole('row', { name: /alfa/ })).toBeNull();
    expect(row('beta')).toBeInTheDocument();
    expect(row('gamma')).toBeInTheDocument(); // sin publicar cuenta como pendiente
  });

  it('abrir un repo cierra el tablero y lo selecciona', async () => {
    view();
    await userEvent.click(within(row('beta')).getByTitle('Abrir este repositorio'));
    expect(select).toHaveBeenCalledWith('/b');
    expect(useUi.getState().board).toBe(false);
  });

  it('Buscar cambios en todos llama a fetchAll', async () => {
    view();
    await userEvent.click(screen.getByRole('button', { name: /Buscar cambios en todos/ }));
    expect(fetchAll).toHaveBeenCalled();
  });
});
