import { create } from 'zustand';
import { Button } from './Button';
import { useState } from 'react';
import { Dialog } from './Dialog';
import { Input } from './Input';

// ---------- Confirmación basada en promesas ----------
interface ConfirmReq { title: string; description?: string; confirmLabel: string; danger?: boolean; resolve: (ok: boolean) => void }
const useConfirm = create<{ req: ConfirmReq | null }>(() => ({ req: null }));

/** `await confirm({...})` → true si el usuario acepta. Enumera en la descripción lo que se va a perder. */
export function confirm(o: Omit<ConfirmReq, 'resolve'>): Promise<boolean> {
  return new Promise((resolve) => useConfirm.setState({ req: { ...o, resolve } }));
}

// ---------- Elegir entre varias acciones ----------
export interface Choice { id: string; label: string; variant?: 'primary' | 'secondary' | 'danger' }
interface ChooseReq { title: string; description?: string; options: Choice[]; resolve: (id: string | null) => void }
const useChoose = create<{ req: ChooseReq | null }>(() => ({ req: null }));

/** Diálogo con varias salidas; devuelve el `id` elegido o `null` si se cancela. */
export function choose(o: Omit<ChooseReq, 'resolve'>): Promise<string | null> {
  return new Promise((resolve) => useChoose.setState({ req: { ...o, resolve } }));
}

// ---------- Pedir un texto ----------
interface AskReq { title: string; label: string; placeholder?: string; initial?: string; confirmLabel: string; resolve: (v: string | null) => void }
const useAsk = create<{ req: AskReq | null }>(() => ({ req: null }));

/** Pide una línea de texto; devuelve el texto (sin espacios sobrantes) o `null` si se cancela. */
export function ask(o: Omit<AskReq, 'resolve'>): Promise<string | null> {
  return new Promise((resolve) => useAsk.setState({ req: { ...o, resolve } }));
}

function AskDialog({ req }: { req: AskReq | null }) {
  const [text, setText] = useState('');
  const [seen, setSeen] = useState<AskReq | null>(null);
  if (req !== seen) { setSeen(req); setText(req?.initial ?? ''); } // reinicia el campo con cada petición
  const done = (v: string | null) => { req?.resolve(v); useAsk.setState({ req: null }); };
  const ok = text.trim().length > 0;
  return (
    <Dialog
      open={!!req}
      onOpenChange={(o) => { if (!o) done(null); }}
      title={req?.title ?? ''}
      footer={<><Button variant="ghost" onClick={() => done(null)}>Cancelar</Button><Button variant="primary" disabled={!ok} onClick={() => done(text.trim())}>{req?.confirmLabel}</Button></>}
    >
      <form onSubmit={(e) => { e.preventDefault(); if (ok) done(text.trim()); }} className="flex flex-col gap-1.5">
        <label htmlFor="ask-input" className="text-sm font-medium text-fg-secondary">{req?.label}</label>
        <Input id="ask-input" autoFocus value={text} placeholder={req?.placeholder} onChange={(e) => setText(e.target.value)} />
      </form>
    </Dialog>
  );
}

// ---------- Error con explicación ----------
interface ErrReq { title: string; hint: string | null; detail: string }
const useErr = create<{ req: ErrReq | null }>(() => ({ req: null }));
export const showErrorDialog = (req: ErrReq): void => useErr.setState({ req });

export function FeedbackHost() {
  const c = useConfirm((s) => s.req);
  const e = useErr((s) => s.req);
  const ch = useChoose((s) => s.req);
  const a = useAsk((s) => s.req);
  const pick = (id: string | null) => { ch?.resolve(id); useChoose.setState({ req: null }); };
  const close = (ok: boolean) => { c?.resolve(ok); useConfirm.setState({ req: null }); };
  return (
    <>
      <AskDialog req={a} />
      <Dialog
        open={!!ch}
        onOpenChange={(o) => { if (!o) pick(null); }}
        title={ch?.title ?? ''}
        description={ch?.description}
        className="w-[min(92vw,520px)]"
        footer={<><Button variant="ghost" onClick={() => pick(null)}>Cancelar</Button>{ch?.options.map((o) => <Button key={o.id} variant={o.variant ?? 'secondary'} onClick={() => pick(o.id)}>{o.label}</Button>)}</>}
      />
      <Dialog
        open={!!c}
        onOpenChange={(o) => { if (!o) close(false); }}
        title={c?.title ?? ''}
        description={c?.description}
        footer={<><Button variant="ghost" onClick={() => close(false)}>Cancelar</Button><Button variant={c?.danger ? 'danger' : 'primary'} onClick={() => close(true)}>{c?.confirmLabel}</Button></>}
      />
      <Dialog
        open={!!e}
        onOpenChange={(o) => { if (!o) useErr.setState({ req: null }); }}
        title={e?.title ?? ''}
        description={e?.hint ?? undefined}
        className="w-[min(92vw,640px)]"
        footer={<><Button variant="ghost" onClick={() => void navigator.clipboard.writeText(e?.detail ?? '')}>Copiar detalle</Button><Button variant="primary" onClick={() => useErr.setState({ req: null })}>Cerrar</Button></>}
      >
        {e && <pre className="max-h-64 overflow-auto rounded-control border border-line bg-canvas p-3 font-mono text-xs whitespace-pre-wrap text-fg-muted">{e.detail}</pre>}
      </Dialog>
    </>
  );
}
