import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GraphRow } from '../../api/types';

vi.mock('../../api', () => ({ api: {}, errorMessage: String, errorCode: () => null }));

import { useRepos } from '../../stores/repos';
import { TooltipProvider } from '../../ui';
import { GraphView } from './GraphView';

const row = (n: number): GraphRow => ({ id: `id${n}`, short: `s${n}`, summary: `commit ${n}`, author: 'Ana', email: 'a@x.dev', time: 1_700_000_000, parents: [], refs: [], col: 0, color: 0, up: [], down: [], pass: [] });
const selectCommit = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  useRepos.setState({ current: '/r', statuses: {}, graph: { rows: [row(0), row(1), row(2), row(3)], lanes: 1, truncated: false }, selection: null, selectCommit });
});

const view = () => render(<TooltipProvider><GraphView /></TooltipProvider>);

describe('Historial con teclado', () => {
  it('es una lista enfocable con nombre accesible', () => {
    view();
    const list = screen.getByRole('listbox', { name: 'Historial de commits' });
    expect(list).toHaveAttribute('tabindex', '0');
    expect(screen.getAllByRole('option')).toHaveLength(4);
  });

  it('↓ y j seleccionan el siguiente; ↑ y k el anterior', async () => {
    view();
    screen.getByRole('listbox').focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(selectCommit).toHaveBeenLastCalledWith('id0'); // sin selección previa, baja al primero
    useRepos.setState({ selection: { kind: 'commit', id: 'id1' } });
    await userEvent.keyboard('j');
    expect(selectCommit).toHaveBeenLastCalledWith('id2');
    await userEvent.keyboard('k');
    expect(selectCommit).toHaveBeenLastCalledWith('id0');
  });

  it('Inicio y Fin saltan a los extremos y no se sale de la lista', async () => {
    view();
    screen.getByRole('listbox').focus();
    await userEvent.keyboard('{End}');
    expect(selectCommit).toHaveBeenLastCalledWith('id3');
    useRepos.setState({ selection: { kind: 'commit', id: 'id3' } });
    await userEvent.keyboard('{ArrowDown}');
    expect(selectCommit).toHaveBeenLastCalledWith('id3');
    await userEvent.keyboard('{Home}');
    expect(selectCommit).toHaveBeenLastCalledWith('id0');
  });

  it('anuncia el commit activo con aria-activedescendant', () => {
    useRepos.setState({ selection: { kind: 'commit', id: 'id2' } });
    view();
    expect(screen.getByRole('listbox')).toHaveAttribute('aria-activedescendant', 'commit-id2');
  });
});
