import { useId, type InputHTMLAttributes, type ReactNode, type TextareaHTMLAttributes } from 'react';
import { cn } from '../lib/cn';

const field =
  'w-full rounded-control border border-line bg-canvas px-2.5 text-base text-fg placeholder:text-fg-subtle transition-colors hover:border-line-strong focus-visible:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-faint';

export const Input = ({ className, ...p }: InputHTMLAttributes<HTMLInputElement>) => <input className={cn(field, 'h-7', className)} {...p} />;
export const Textarea = ({ className, ...p }: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea className={cn(field, 'py-1.5', className)} {...p} />;

/** Asocia etiqueta, ayuda y error al control. */
export function Field({ label, help, error, children }: { label: string; help?: string; error?: string; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium text-fg-secondary">{label}</label>
      {children(id)}
      {error ? <p role="alert" className="text-sm text-danger">{error}</p> : help && <p className="text-sm text-fg-muted">{help}</p>}
    </div>
  );
}
