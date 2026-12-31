import * as DM from '@radix-ui/react-dropdown-menu';
import * as CM from '@radix-ui/react-context-menu';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn';
import { Kbd } from './Kbd';

export interface MenuEntry {
  label: string;
  icon?: LucideIcon;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

const content = 'anim-in z-50 min-w-48 rounded-panel border border-line-strong bg-raised p-1 shadow-overlay';
const item = (danger?: boolean) =>
  cn('flex cursor-default items-center gap-2 rounded-control px-2 py-1.5 text-base outline-none select-none data-[disabled]:opacity-45',
    danger ? 'text-danger data-[highlighted]:bg-danger-soft' : 'text-fg-secondary data-[highlighted]:bg-accent-soft data-[highlighted]:text-fg');

function Row({ e }: { e: MenuEntry }) {
  return (
    <>
      {e.icon && <e.icon className="size-4" aria-hidden />}
      <span className="flex-1">{e.label}</span>
      {e.shortcut && <Kbd keys={e.shortcut} />}
    </>
  );
}

export function DropdownMenu({ trigger, entries }: { trigger: ReactNode; entries: MenuEntry[] }) {
  return (
    <DM.Root>
      <DM.Trigger asChild>{trigger}</DM.Trigger>
      <DM.Portal>
        <DM.Content align="end" sideOffset={6} className={content}>
          {entries.map((e) => (
            <DM.Item key={e.label} disabled={e.disabled} onSelect={e.onSelect} className={item(e.danger)}><Row e={e} /></DM.Item>
          ))}
        </DM.Content>
      </DM.Portal>
    </DM.Root>
  );
}

export function ContextMenu({ children, entries }: { children: ReactNode; entries: MenuEntry[] }) {
  return (
    <CM.Root>
      <CM.Trigger asChild>{children}</CM.Trigger>
      <CM.Portal>
        <CM.Content className={content}>
          {entries.map((e) => (
            <CM.Item key={e.label} disabled={e.disabled} onSelect={e.onSelect} className={item(e.danger)}><Row e={e} /></CM.Item>
          ))}
        </CM.Content>
      </CM.Portal>
    </CM.Root>
  );
}
