import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BranchInfo } from '../../api/types';

const switchTo = vi.hoisted(() => vi.fn());
const createBranch = vi.hoisted(() => vi.fn());
vi.mock('../../api', () => ({ api: {}, errorMessage: String, errorCode: () => null }));

import { useRepos } from '../../stores/repos';
import { CommandPalette } from './CommandPalette';
import { usePalette } from './store';

const b = (name: string, o: Partial<BranchInfo> = {}): BranchInfo => ({ name, remote: false, isHead: false, upstream: null, ahead: 0, behind: 0, time: 1_700_000_000, summary: 'algo', hasLocal: false, ...o });

beforeEach(() => {
  switchTo.mockReset();
  createBranch.mockReset();
  usePalette.setState({ mode: null });
  useRepos.setState({
    current: '/r',
    repos: [{ path: '/r', name: 'r' }],
    statuses: { '/r': { branch: 'main', head: 'abc', upstream: null, ahead: 0, behind: 0, staged: [], unstaged: [], untracked: [], conflicts: [], state: null } },
    branches: [b('main', { isHead: true }), b('feat/login'), b('origin/solo-remota', { remote: true })],
    loadBranches: async () => {},
    switchTo,
    createBranch,
  });
});

describe('paleta', () => {
  it('Ctrl+Shift+P abre la lista de comandos', async () => {
    render(<CommandPalette />);
    await userEvent.keyboard('{Control>}{Shift>}p{/Shift}{/Control}');
    expect(await screen.findByText('Cambiar de rama…')).toBeInTheDocument();
    expect(screen.getByText('Subir cambios (push)')).toBeInTheDocument();
  });

  it('Ctrl+B abre el selector de ramas con locales y remotas sin local', async () => {
    render(<CommandPalette />);
    await userEvent.keyboard('{Control>}b{/Control}');
    expect(await screen.findByText('feat/login')).toBeInTheDocument();
    expect(screen.getByText('origin/solo-remota')).toBeInTheDocument();
  });

  it('elegir una rama la cambia y cierra la paleta', async () => {
    render(<CommandPalette />);
    usePalette.getState().open('branches');
    await userEvent.click(await screen.findByText('feat/login'));
    expect(switchTo).toHaveBeenCalledWith({ name: 'feat/login' });
    await waitFor(() => expect(usePalette.getState().mode).toBeNull());
  });

  it('una remota sin rama local se cambia como remota', async () => {
    render(<CommandPalette />);
    usePalette.getState().open('branches');
    await userEvent.click(await screen.findByText('origin/solo-remota'));
    expect(switchTo).toHaveBeenCalledWith({ name: 'origin/solo-remota', remote: true });
  });

  it('un nombre que no existe ofrece crear la rama', async () => {
    render(<CommandPalette />);
    usePalette.getState().open('branches');
    await userEvent.type(await screen.findByRole('combobox'), 'nueva-idea');
    await userEvent.keyboard('{Enter}');
    expect(createBranch).toHaveBeenCalledWith('nueva-idea');
  });

  it('Escape la cierra', async () => {
    render(<CommandPalette />);
    usePalette.getState().open('commands');
    await screen.findByText('Cambiar de rama…');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(usePalette.getState().mode).toBeNull());
  });
});
