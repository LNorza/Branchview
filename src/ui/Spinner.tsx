import { cn } from '../lib/cn';

/** Decorativo salvo que se le dé una etiqueta. */
export function Spinner({ className, label }: { className?: string; label?: string }) {
  return (
    <span
      role={label ? 'status' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn('inline-block size-3.5 rounded-full border-2 border-current border-r-transparent', className)}
      style={{ animation: 'bv-spin 700ms linear infinite' }}
    />
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn('rounded-chip bg-raised', className)} style={{ animation: 'bv-pulse 1.6s ease-in-out infinite' }} />;
}
