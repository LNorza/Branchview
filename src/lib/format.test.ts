import { authorColor, initials, relativeTime } from './format';
import { statusText } from '../features/sidebar/RepoList';
import type { RepoStatus } from '../api/types';

const NOW = 1_700_000_000_000;
const t = (s: number) => Math.floor(NOW / 1000) - s;

describe('format', () => {
  it('relativeTime habla en español', () => {
    expect(relativeTime(t(10), NOW)).toBe('ahora');
    expect(relativeTime(t(3 * 3600), NOW)).toBe('hace 3 horas');
    expect(relativeTime(t(86400), NOW)).toBe('ayer');
  });
  it('authorColor es estable y cae en la paleta', () => {
    expect(authorColor('a@x.dev')).toBe(authorColor('a@x.dev'));
    expect(authorColor('a@x.dev')).toBeLessThan(8);
  });
  it('initials toma hasta dos iniciales', () => {
    expect(initials('Ana María López')).toBe('AM');
    expect(initials('')).toBe('?');
  });
});

describe('statusText', () => {
  const base: RepoStatus = { branch: 'main', head: 'abc', upstream: null, ahead: 0, behind: 0, staged: [], unstaged: [], untracked: [], conflicts: [], state: null };
  it('dice «al día» sin pendientes', () => expect(statusText(base)).toBe('al día'));
  it('cuenta cambios y sincronización en palabras', () => {
    const s = { ...base, unstaged: [{ path: 'a', kind: 'modified' as const }], ahead: 2, behind: 1 };
    expect(statusText(s)).toBe('1 cambio · 2 por subir · 1 por traer');
  });
});
