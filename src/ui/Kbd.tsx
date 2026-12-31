import { cn } from '../lib/cn';

const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform);

const MAC: Record<string, string> = { mod: '⌘', ctrl: '⌃', shift: '⇧', alt: '⌥', enter: '↵' };
const PC: Record<string, string> = { mod: 'Ctrl', ctrl: 'Ctrl', shift: 'Shift', alt: 'Alt', enter: 'Enter' };

/** Traduce «mod+shift+p» a «⌘⇧P» en macOS y «Ctrl Shift P» en el resto. */
export function formatShortcut(keys: string, mac = isMac): string[] {
  return keys.split('+').map((k) => (mac ? MAC : PC)[k.toLowerCase()] ?? k.toUpperCase());
}

export function Kbd({ keys, className }: { keys: string; className?: string }) {
  return (
    <span className={cn('inline-flex gap-1', className)}>
      {formatShortcut(keys).map((k, i) => (
        <kbd key={i} className="rounded-chip border border-line-strong bg-mid px-1 font-mono text-2xs text-fg-muted">{k}</kbd>
      ))}
    </span>
  );
}
