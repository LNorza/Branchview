import type { ReactNode } from 'react';
import { cn } from '../lib/cn';

/** Título de sección con prefijo «>» en acento y contador opcional. */
export function SectionTitle({ children, count, className }: { children: ReactNode; count?: number; className?: string }) {
  return (
    <h2 className={cn('flex items-center gap-1.5 font-mono text-sm font-medium text-fg-muted', className)}>
      <span className="text-accent" aria-hidden>&gt;</span>
      {children}
      {count !== undefined && <span className="rounded-chip bg-raised px-1 text-2xs text-fg-muted">{count}</span>}
    </h2>
  );
}

/** Estado vacío con una acción para salir de él. */
export function EmptyState({ title, hint, action }: { title: string; hint?: string; action?: ReactNode }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-8 text-center">
      <p className="font-mono text-md text-fg-secondary"><span className="text-accent">&gt;</span> {title}</p>
      {hint && <p className="max-w-sm text-base text-fg-muted">{hint}</p>}
      {action}
    </div>
  );
}
