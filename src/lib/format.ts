const RTF = new Intl.RelativeTimeFormat('es', { numeric: 'auto', style: 'short' });

/** «hace 3 h», «ayer», «hace 2 sem»… a partir de segundos Unix. */
export function relativeTime(sec: number, now = Date.now()): string {
  const d = sec - Math.floor(now / 1000);
  const abs = Math.abs(d);
  if (abs < 45) return 'ahora';
  const steps: [number, Intl.RelativeTimeFormatUnit][] = [[60, 'minute'], [3600, 'hour'], [86400, 'day'], [604800, 'week'], [2629800, 'month'], [31557600, 'year']];
  for (let i = steps.length - 1; i >= 0; i--) {
    const [size, unit] = steps[i]!;
    if (abs >= size) return RTF.format(Math.trunc(d / size), unit);
  }
  return RTF.format(Math.trunc(d / 60), 'minute');
}

/** Color de carril estable para una persona, a partir de su correo. */
export function authorColor(email: string): number {
  let h = 0;
  for (const c of email) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % 8;
}

export const initials = (name: string): string =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('') || '?';

export const LANE_VAR = (i: number): string => `var(--color-lane-${i % 8})`;
