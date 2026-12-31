import { create } from 'zustand';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

type Kind = 'success' | 'error' | 'info';
interface ToastItem { id: number; kind: Kind; text: string; action?: { label: string; run: () => void } }

interface Store { items: ToastItem[]; push: (t: Omit<ToastItem, 'id'>) => void; dismiss: (id: number) => void }

let next = 1;
export const useToasts = create<Store>((set, get) => ({
  items: [],
  push: (t) => {
    const id = next++;
    set((s) => ({ items: [...s.items, { ...t, id }] }));
    // Los errores se quedan hasta que se cierran; el resto desaparece solo.
    if (t.kind !== 'error') setTimeout(() => get().dismiss(id), t.action ? 8000 : 4000);
  },
  dismiss: (id) => set((s) => ({ items: s.items.filter((i) => i.id !== id) })),
}));

type Opts = Pick<ToastItem, 'action'>;
export const toast = {
  success: (text: string, o?: Opts) => useToasts.getState().push({ kind: 'success', text, ...o }),
  error: (text: string, o?: Opts) => useToasts.getState().push({ kind: 'error', text, ...o }),
  info: (text: string, o?: Opts) => useToasts.getState().push({ kind: 'info', text, ...o }),
};

const ICON = { success: CheckCircle2, error: AlertCircle, info: Info } as const;
const TONE = { success: 'text-success', error: 'text-danger', info: 'text-accent' } as const;

export function Toaster() {
  const { items, dismiss } = useToasts();
  return (
    <div aria-live="polite" className="pointer-events-none fixed right-4 bottom-4 z-[60] flex flex-col gap-2">
      {items.map((t) => {
        const Icon = ICON[t.kind];
        return (
          <div key={t.id} role={t.kind === 'error' ? 'alert' : 'status'} className="anim-in pointer-events-auto flex max-w-sm items-start gap-2.5 rounded-panel border border-line-strong bg-raised p-3 shadow-overlay">
            <Icon className={`mt-0.5 size-4 shrink-0 ${TONE[t.kind]}`} aria-hidden />
            <p className="flex-1 text-base text-fg-secondary">{t.text}</p>
            {t.action && (
              <button className="text-base font-medium text-accent hover:text-accent-hover" onClick={() => { t.action?.run(); dismiss(t.id); }}>{t.action.label}</button>
            )}
            <button aria-label="Cerrar aviso" className="text-fg-subtle hover:text-fg" onClick={() => dismiss(t.id)}><X className="size-4" aria-hidden /></button>
          </div>
        );
      })}
    </div>
  );
}
