import { useState } from 'react';
import { GitBranch, Plus, RefreshCw } from 'lucide-react';
import { Button, Checkbox, Dialog, EmptyState, Field, IconButton, Input, SectionTitle, Toaster, TooltipProvider, toast } from './ui';

/** Vitrina del sistema de diseño (fase 0.6): se sustituye por la app real en las fases siguientes. */
export function App() {
  const [open, setOpen] = useState(false);
  const [on, setOn] = useState(true);
  return (
    <TooltipProvider>
      <div className="flex h-full flex-col">
        <header className="flex h-10 items-center gap-3 border-b border-line bg-mid px-3">
          <GitBranch className="size-4 text-accent" aria-hidden />
          <span className="font-semibold text-fg">Branchview</span>
          <span className="flex-1" />
          <IconButton icon={RefreshCw} label="Actualizar" shortcut="mod+r" />
        </header>
        <main className="grid flex-1 grid-cols-[260px_1fr] overflow-hidden">
          <aside className="border-r border-line bg-surface p-3">
            <SectionTitle count={3}>repositorios</SectionTitle>
          </aside>
          <section className="flex flex-col gap-4 overflow-auto p-6">
            <SectionTitle>componentes</SectionTitle>
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" onClick={() => toast.success('Cambios guardados')}>Primario</Button>
              <Button>Secundario</Button>
              <Button variant="ghost">Ghost</Button>
              <Button variant="danger-ghost" onClick={() => setOpen(true)}>Eliminar rama</Button>
              <Button loading>Cargando</Button>
              <IconButton icon={Plus} label="Nueva rama" shortcut="mod+shift+n" />
            </div>
            <div className="flex max-w-sm flex-col gap-3">
              <Field label="Nombre de la rama" help="Sin espacios.">{(id) => <Input id={id} placeholder="feature/mi-rama" />}</Field>
              <Checkbox checked={on} onChange={setOn} label="Incluir archivos sin seguimiento" />
            </div>
            <EmptyState title="sin repositorios todavía" hint="Añade una carpeta para empezar." />
          </section>
        </main>
      </div>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Eliminar rama"
        description="Esta rama tiene commits que no están en ninguna otra. Se perderán."
        footer={<><Button variant="ghost" onClick={() => setOpen(false)}>Cancelar</Button><Button variant="danger" onClick={() => { setOpen(false); toast.error('Rama eliminada'); }}>Eliminar</Button></>}
      />
      <Toaster />
    </TooltipProvider>
  );
}
