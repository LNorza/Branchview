import { Check } from 'lucide-react';
import { cn } from '../lib/cn';

export function Checkbox({ checked, onChange, label, className }: { checked: boolean; onChange: (v: boolean) => void; label: string; className?: string }) {
  return (
    <label className={cn('inline-flex cursor-pointer items-center gap-2 text-base', className)}>
      <button
        type="button"
        role="checkbox"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={cn('grid size-4 place-items-center rounded-chip border transition-colors', checked ? 'border-accent bg-accent text-accent-fg' : 'border-line-strong bg-canvas hover:border-fg-subtle')}
      >
        {checked && <Check className="size-3" strokeWidth={3} aria-hidden />}
      </button>
      <span aria-hidden>{label}</span>
    </label>
  );
}
