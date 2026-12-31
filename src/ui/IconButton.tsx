import type { LucideIcon } from 'lucide-react';
import { Button, type ButtonProps } from './Button';
import { Tooltip } from './Tooltip';
import { cn } from '../lib/cn';

interface Props extends Omit<ButtonProps, 'children'> {
  icon: LucideIcon;
  /** Nombre accesible y tooltip. */
  label: string;
  shortcut?: string;
}

export function IconButton({ icon: Icon, label, shortcut, className, size = 'md', variant = 'ghost', ...rest }: Props) {
  return (
    <Tooltip label={label} shortcut={shortcut}>
      <Button aria-label={label} variant={variant} size={size} className={cn('px-0', size === 'sm' ? 'w-6' : 'w-7', className)} {...rest}>
        <Icon className="size-4" aria-hidden />
      </Button>
    </Tooltip>
  );
}
