import { parseAnsi, stripAnsi } from './ansi';

describe('ansi', () => {
  it('texto sin secuencias es un solo tramo', () => {
    expect(parseAnsi('hola')).toEqual([{ text: 'hola' }]);
  });
  it('aplica color y lo restablece', () => {
    const s = parseAnsi('\x1b[31mrojo\x1b[0m normal');
    expect(s).toHaveLength(2);
    expect(s[0]).toMatchObject({ text: 'rojo', color: 'var(--color-danger)' });
    expect(s[1]).toEqual({ text: ' normal' });
  });
  it('combina negrita y color, y soporta 256 colores y RGB', () => {
    expect(parseAnsi('\x1b[1;32mok')[0]).toMatchObject({ bold: true, color: 'var(--color-success)' });
    expect(parseAnsi('\x1b[38;5;196mx')[0]!.color).toMatch(/^rgb\(/);
    expect(parseAnsi('\x1b[38;2;10;20;30mx')[0]!.color).toBe('rgb(10 20 30)');
  });
  it('descarta cursor, títulos y fondos', () => {
    expect(stripAnsi('\x1b[2K\x1b[1Gcargando\x1b]0;título\x07 listo')).toBe('cargando listo');
    expect(parseAnsi('\x1b[41mfondo\x1b[0m')[0]).toEqual({ text: 'fondo' });
  });
  it('una secuencia cortada al final no rompe', () => {
    expect(() => parseAnsi('texto\x1b[3')).not.toThrow();
  });
});
