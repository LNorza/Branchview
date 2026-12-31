import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RunInfo } from '../../api/types';

const api = vi.hoisted(() => ({ runLogs: vi.fn(), runSuggest: vi.fn(), openLocal: vi.fn() }));
vi.mock('../../api', () => ({ api, errorMessage: String, errorCode: () => null }));

import { useRepos } from '../../stores/repos';
import { useRun } from '../../stores/run';
import { TooltipProvider } from '../../ui';
import { RunView } from './RunView';

const renderView = () => render(<TooltipProvider><RunView /></TooltipProvider>);

const info = (o: Partial<RunInfo> = {}): RunInfo => ({ running: false, stopping: false, pid: null, startedAt: null, code: null, signal: null, runCommand: null, url: null, ...o });
const start = vi.fn();
const stop = vi.fn();

beforeEach(() => {
  vi.clearAllMocks();
  api.runLogs.mockResolvedValue({ info: info(), lines: [], skipped: 0, next: 0 });
  api.runSuggest.mockResolvedValue('pnpm run dev');
  api.openLocal.mockResolvedValue(undefined);
  useRepos.setState({ current: '/r' });
  useRun.setState({ infos: {}, logs: {}, commands: {}, suggestions: {}, start, stop });
});

describe('RunView', () => {
  it('sin comando propone el sugerido y lo coloca en el campo', async () => {
    renderView();
    await userEvent.click(await screen.findByText(/Usar «pnpm run dev»/));
    expect(screen.getByLabelText('Comando de ejecución')).toHaveValue('pnpm run dev');
    expect(screen.getByRole('button', { name: /Iniciar/ })).toBeEnabled();
  });

  it('Iniciar está deshabilitado sin comando', async () => {
    renderView();
    expect(await screen.findByRole('button', { name: /Iniciar/ })).toBeDisabled();
  });

  it('en ejecución muestra Detener, Reiniciar y el enlace a localhost', async () => {
    const running = info({ running: true, startedAt: Date.now(), url: 'http://localhost:5173' });
    api.runLogs.mockResolvedValue({ info: running, lines: [], skipped: 0, next: 2 }); // el servidor confirma que sigue corriendo
    useRun.setState({
      commands: { '/r': 'pnpm dev' },
      infos: { '/r': info({ running: true, startedAt: Date.now(), url: 'http://localhost:5173' }) },
      logs: { '/r': [{ id: 1, s: 'sys', t: '$ pnpm dev' }, { id: 2, s: 'out', t: '\x1b[32mlisto\x1b[0m en 120 ms' }] },
    });
    renderView();
    expect(await screen.findByRole('button', { name: /Detener/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Reiniciar/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Iniciar/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: /Abrir localhost:5173/ }));
    expect(api.openLocal).toHaveBeenCalledWith('http://localhost:5173');
    // el log se ve sin los códigos de color
    expect(screen.getByText('listo')).toBeInTheDocument();
    expect(screen.queryByText(/\x1b/)).toBeNull();
  });

  it('el filtro oculta las líneas que no coinciden', async () => {
    useRun.setState({ logs: { '/r': [{ id: 1, s: 'out', t: 'compilando' }, { id: 2, s: 'err', t: 'ERROR en main.rs' }] } });
    renderView();
    await userEvent.type(await screen.findByLabelText('Filtrar el log'), 'error');
    expect(screen.getByText('ERROR en main.rs')).toBeInTheDocument();
    expect(screen.queryByText('compilando')).toBeNull();
  });

  it('un proceso que terminó con error lo dice', async () => {
    useRun.setState({ infos: { '/r': info({ startedAt: 1, code: 1 }) } });
    renderView();
    expect(await screen.findByText(/terminó con error \(código 1\)/)).toBeInTheDocument();
  });
});
