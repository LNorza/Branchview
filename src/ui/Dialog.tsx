import * as D from '@radix-ui/react-dialog';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children?: ReactNode;
  /** Pie de acciones. */
  footer?: ReactNode;
  className?: string;
}

export function Dialog({ open, onOpenChange, title, description, children, footer, className }: Props) {
  return (
    <D.Root open={open} onOpenChange={onOpenChange}>
      <D.Portal>
        <D.Overlay className="anim-in fixed inset-0 z-40 bg-canvas/70 backdrop-blur-[2px]" />
        <D.Content
          className={cn('anim-in fixed top-1/2 left-1/2 z-50 w-[min(92vw,460px)] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-panel bg-raised shadow-overlay', className)}
        >
          <div className="accent-rule" />
          <div className="flex flex-col gap-3 p-5">
            <D.Title className="text-lg font-semibold text-fg">{title}</D.Title>
            {description && <D.Description className="text-base text-fg-muted">{description}</D.Description>}
            {children}
          </div>
          {footer && <div className="flex justify-end gap-2 border-t border-line bg-mid/60 px-5 py-3">{footer}</div>}
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
