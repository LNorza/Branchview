import { cva, type VariantProps } from 'class-variance-authority';
import type { ButtonHTMLAttributes } from 'react';
import { cn } from '../lib/cn';
import { Spinner } from './Spinner';

const button = cva(
  'inline-flex items-center justify-center gap-1.5 rounded-control font-medium whitespace-nowrap select-none transition-colors duration-[var(--duration-fast)] disabled:pointer-events-none disabled:opacity-45',
  {
    variants: {
      variant: {
        primary: 'bg-accent text-accent-fg hover:bg-accent-hover active:bg-accent-active',
        secondary: 'bg-raised text-fg-secondary border border-line hover:bg-raised-hover hover:border-line-strong',
        ghost: 'text-fg-muted hover:bg-accent-faint hover:text-fg',
        danger: 'bg-danger text-canvas hover:brightness-110',
        'danger-ghost': 'text-danger hover:bg-danger-soft',
      },
      size: { sm: 'h-6 px-2 text-sm', md: 'h-7 px-3 text-base', lg: 'h-9 px-4 text-md' },
    },
    defaultVariants: { variant: 'secondary', size: 'md' },
  },
);

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof button> {
  loading?: boolean;
}

export function Button({ variant, size, loading, className, children, disabled, ...rest }: ButtonProps) {
  return (
    <button
      type="button"
      className={cn(button({ variant, size }), className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading && <Spinner />}
      {children}
    </button>
  );
}
