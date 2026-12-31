import { describe, expect, it } from 'vitest';
import { commands, matches } from './commands';

const ev = (init: KeyboardEventInit) => new KeyboardEvent('keydown', init);

describe('atajos', () => {
  it('mod+shift+p coincide con Ctrl+Shift+P y con ⌘⇧P', () => {
    expect(matches(ev({ key: 'P', ctrlKey: true, shiftKey: true }), 'mod+shift+p')).toBe(true);
    expect(matches(ev({ key: 'p', metaKey: true, shiftKey: true }), 'mod+shift+p')).toBe(true);
  });
  it('no confunde combinaciones parecidas', () => {
    expect(matches(ev({ key: 'p', ctrlKey: true }), 'mod+shift+p')).toBe(false); // falta shift
    expect(matches(ev({ key: 'b', ctrlKey: true, shiftKey: true }), 'mod+b')).toBe(false); // sobra shift
    expect(matches(ev({ key: 'b' }), 'mod+b')).toBe(false); // falta mod
  });
  it('no hay dos comandos con el mismo atajo ni el mismo id', () => {
    const sc = commands.map((c) => c.shortcut).filter(Boolean);
    expect(new Set(sc).size).toBe(sc.length);
    const ids = commands.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('incluye los atajos pedidos: paleta y cambio de rama', () => {
    expect(commands.find((c) => c.id === 'palette')?.shortcut).toBe('mod+shift+p');
    expect(commands.find((c) => c.id === 'branch.switch')?.shortcut).toBe('mod+b');
  });
});
