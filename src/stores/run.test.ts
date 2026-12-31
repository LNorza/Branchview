import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { RunInfo, RunLine } from '../api/types';

const api = vi.hoisted(() => ({
  runAllInfo: vi.fn(), runCommands: vi.fn(), runLogs: vi.fn(), runSuggest: vi.fn(), runStart: vi.fn(), runStop: vi.fn(),
  runRestart: vi.fn(), runClear: vi.fn(), runSaveCommand: vi.fn(),
}));
vi.mock('../api', () => ({ api, errorMessage: String, errorCode: () => null }));
const ui = vi.hoisted(() => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
  confirm: vi.fn(async () => true),
  choose: vi.fn(), ask: vi.fn(), showErrorDialog: vi.fn(),
}));
vi.mock('../ui', () => ui);

import { mergeLines, portOf, useRun } from './run';
import { useUi } from './ui';

const line = (id: number, t = 'x'): RunLine => ({ id, s: 'out', t });
const info = (o: Partial<RunInfo> = {}): RunInfo => ({ running: false, stopping: false, pid: null, startedAt: null, code: null, signal: null, runCommand: null, url: null, ...o });

beforeEach(() => {
  vi.clearAllMocks();
  useRun.setState({ infos: {}, logs: {}, commands: {}, suggestions: {} });
  useUi.setState({ view: 'history' });
  ui.confirm.mockResolvedValue(true);
});

describe('mergeLines', () => {
  it('no repite líneas ya recibidas (eventos y lectura inicial se solapan)', () => {
    expect(mergeLines([line(1), line(2)], [line(2), line(3)]).map((l) => l.id)).toEqual([1, 2, 3]);
    const same = [line(1)];
    expect(mergeLines(same, [line(1)])).toBe(same);
  });
  it('recorta a 5000 líneas conservando las más recientes', () => {
    const big = Array.from({ length: 5200 }, (_, i) => line(i + 1));
    const r = mergeLines([], big);
    expect(r).toHaveLength(5000);
    expect(r[r.length - 1]!.id).toBe(5200);
  });
});

describe('store de Run', () => {
  it('aplica eventos de estado y de líneas por repo', () => {
    useRun.getState().apply({ kind: 'state', path: '/r', info: info({ running: true, url: 'http://localhost:3000' }) });
    useRun.getState().apply({ kind: 'lines', path: '/r', lines: [line(1), line(2)] });
    useRun.getState().apply({ kind: 'lines', path: '/otro', lines: [line(1)] });
    expect(useRun.getState().infos['/r']!.running).toBe(true);
    expect(useRun.getState().logs['/r']).toHaveLength(2);
    expect(useRun.getState().logs['/otro']).toHaveLength(1);
  });

  it('un comando nuevo se confirma, se guarda y luego se inicia', async () => {
    api.runSaveCommand.mockResolvedValue({ '/r': 'npm run dev' });
    api.runStart.mockResolvedValue(undefined);
    await useRun.getState().start('/r', 'npm run dev');
    expect(ui.confirm).toHaveBeenCalledWith(expect.objectContaining({ description: expect.stringContaining('npm run dev') }));
    expect(api.runSaveCommand).toHaveBeenCalledWith('/r', 'npm run dev');
    expect(api.runStart).toHaveBeenCalledWith('/r', 'npm run dev');
  });

  it('si no confirmas el comando no se guarda ni se ejecuta', async () => {
    ui.confirm.mockResolvedValue(false);
    await useRun.getState().start('/r', 'rm -rf /');
    expect(api.runSaveCommand).not.toHaveBeenCalled();
    expect(api.runStart).not.toHaveBeenCalled();
  });

  it('un comando ya guardado se inicia sin preguntar', async () => {
    useRun.setState({ commands: { '/r': 'cargo run' } });
    api.runStart.mockResolvedValue(undefined);
    await useRun.getState().start('/r');
    expect(ui.confirm).not.toHaveBeenCalled();
    expect(api.runStart).toHaveBeenCalledWith('/r', 'cargo run');
  });

  it('sin comando configurado lleva a la vista Run y avisa', async () => {
    await useRun.getState().start('/r');
    expect(useUi.getState().view).toBe('run');
    expect(ui.toast.info).toHaveBeenCalled();
    expect(api.runStart).not.toHaveBeenCalled();
  });

  it('limpiar vacía el log local y el del servidor', async () => {
    useRun.setState({ logs: { '/r': [line(1)] } });
    api.runClear.mockResolvedValue(undefined);
    await useRun.getState().clear('/r');
    expect(useRun.getState().logs['/r']).toEqual([]);
    expect(api.runClear).toHaveBeenCalledWith('/r');
  });

  it('portOf extrae el puerto de la URL', () => {
    expect(portOf('http://localhost:5173')).toBe(':5173');
    expect(portOf(null)).toBeNull();
    expect(portOf('basura')).toBeNull();
  });
});
