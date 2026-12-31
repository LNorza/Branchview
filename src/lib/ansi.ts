// Convierte una línea con secuencias ANSI (colores de la terminal) en tramos con estilo.
// Los colores usan los tokens de la app; cualquier otra secuencia (cursor, títulos…) se descarta.

export interface Span { text: string; color?: string; bold?: boolean; dim?: boolean; italic?: boolean; underline?: boolean }

// eslint-disable-next-line no-control-regex
const ESC = /\x1b\[([0-9;:]*)([A-Za-z])|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[()][A-Z0-9]|\x1b./g;

const BASE = ['var(--color-fg-subtle)', 'var(--color-danger)', 'var(--color-success)', 'var(--color-warning)', 'var(--color-lane-5)', 'var(--color-lane-4)', 'var(--color-accent)', 'var(--color-fg-secondary)'];
const BRIGHT = ['var(--color-fg-muted)', 'var(--color-danger)', 'var(--color-success)', 'var(--color-warning)', 'var(--color-lane-5)', 'var(--color-lane-4)', 'var(--color-accent-hover)', 'var(--color-fg)'];

/** Color de la paleta de 256 colores. */
function color256(n: number): string | undefined {
  if (n < 0 || n > 255) return undefined;
  if (n < 8) return BASE[n];
  if (n < 16) return BRIGHT[n - 8];
  if (n >= 232) { const v = 8 + (n - 232) * 10; return `rgb(${v} ${v} ${v})`; }
  const i = n - 16;
  const lvl = (x: number) => (x === 0 ? 0 : 55 + x * 40);
  return `rgb(${lvl(Math.floor(i / 36))} ${lvl(Math.floor(i / 6) % 6)} ${lvl(i % 6)})`;
}

/** Texto sin ninguna secuencia de escape. */
export const stripAnsi = (s: string): string => s.replace(ESC, '');

export function parseAnsi(line: string): Span[] {
  const spans: Span[] = [];
  let st: Omit<Span, 'text'> = {};
  let last = 0;
  const emit = (text: string) => { if (text) spans.push({ text, ...st }); };

  for (const m of line.matchAll(ESC)) {
    emit(line.slice(last, m.index));
    last = m.index + m[0].length;
    if (m[2] !== 'm') continue; // solo interesan los colores y estilos (SGR)
    const codes = (m[1] || '0').split(/[;:]/).map((x) => (x === '' ? 0 : Number(x)));
    for (let i = 0; i < codes.length; i++) {
      const c = codes[i]!;
      if (c === 0) st = {};
      else if (c === 1) st = { ...st, bold: true };
      else if (c === 2) st = { ...st, dim: true };
      else if (c === 3) st = { ...st, italic: true };
      else if (c === 4) st = { ...st, underline: true };
      else if (c === 22) st = { ...st, bold: false, dim: false };
      else if (c === 23) st = { ...st, italic: false };
      else if (c === 24) st = { ...st, underline: false };
      else if (c >= 30 && c <= 37) st = { ...st, color: BASE[c - 30] };
      else if (c >= 90 && c <= 97) st = { ...st, color: BRIGHT[c - 90] };
      else if (c === 39) st = { ...st, color: undefined };
      else if (c === 38 && codes[i + 1] === 5) { st = { ...st, color: color256(codes[i + 2] ?? -1) }; i += 2; }
      else if (c === 38 && codes[i + 1] === 2) { st = { ...st, color: `rgb(${codes[i + 2] ?? 0} ${codes[i + 3] ?? 0} ${codes[i + 4] ?? 0})` }; i += 4; }
      // fondos (40–49, 100–107) se ignoran: sobre el fondo oscuro de la app quedarían ilegibles
    }
  }
  emit(line.slice(last));
  return spans;
}
