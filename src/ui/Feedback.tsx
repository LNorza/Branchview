import { create } from 'zustand';
import { Button } from './Button';
import { Dialog } from './Dialog';

// ---------- Confirmación basada en promesas ----------
interface ConfirmReq { title: string; description?: string; confirmLabel: string; danger?: boolean; resolve: (ok: boolean) => void }
const useConfirm = create<{ req: ConfirmReq | null }>(() => ({ req: null }));

/** `await confirm({...})` → true si el usuario acepta. Enumera en la descripción lo que se va a perder. */
export function confirm(o: Omit<ConfirmReq, 'resolve'>): Promise<boolean> {
  return new Promise((resolve) => useConfirm.setState({ req: { ...o, resolve } }));
}

// ---------- Error con explicación ----------
interface ErrReq { title: string; hint: string | null; detail: string }
const useErr = create<{ req: ErrReq | null }>(() => ({ req: null }));
export const showErrorDialog = (req: ErrReq): void => useErr.setState({ req });

export function FeedbackHost() {
  const c = useConfirm((s) => s.req);
  const e = useErr((s) => s.req);
  const close = (ok: boolean) => { c?.resolve(ok); useConfirm.setState({ req: null }); };
  return (
    <>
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
