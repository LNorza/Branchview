import { ArrowDown, ArrowUp, ArrowUpFromLine, RefreshCw } from 'lucide-react';
import { useRepos } from '../../stores/repos';
import { Button, IconButton, confirm } from '../../ui';

/** Un solo botón que hace lo que toca según cómo esté la rama frente al servidor. */
export function SyncButton() {
  const { current, statuses, busy, push, pull, sync, fetch } = useRepos();
  const st = current ? statuses[current] : undefined;
  if (!st) return null;
  const off = !!busy;

  let main;
  if (!st.branch) main = null; // HEAD desacoplado: no hay rama que sincronizar
  else if (!st.upstream) main = <Button variant="primary" disabled={off} loading={busy === 'Subiendo'} onClick={() => void push()}><ArrowUpFromLine className="size-3.5" aria-hidden />Publicar rama</Button>;
  else if (st.ahead > 0 && st.behind > 0)
    main = (
      <Button variant="primary" disabled={off} loading={busy === 'Sincronizando'} title="Trae los cambios del servidor, reaplica tus commits encima y sube"
        onClick={async () => {
          const ok = await confirm({ title: 'Sincronizar', description: `Tu rama y el servidor tienen cambios distintos (${st.ahead} tuyos, ${st.behind} del servidor). Se traerán los del servidor, tus commits se reaplicarán encima y luego se subirán.`, confirmLabel: 'Sincronizar' });
          if (ok) await sync();
        }}>
        <RefreshCw className="size-3.5" aria-hidden />Sincronizar ↑{st.ahead} ↓{st.behind}
      </Button>
    );
  else if (st.ahead > 0) main = <Button variant="primary" disabled={off} loading={busy === 'Subiendo'} onClick={() => void push()}><ArrowUp className="size-3.5" aria-hidden />Subir {st.ahead}</Button>;
  else if (st.behind > 0) main = <Button variant="primary" disabled={off} loading={busy === 'Trayendo cambios'} onClick={() => void pull(false)}><ArrowDown className="size-3.5" aria-hidden />Traer {st.behind}</Button>;
  else main = null;

  return (
    <span className="flex items-center gap-1">
      {main}
      <IconButton icon={RefreshCw} label="Buscar cambios en el servidor" disabled={off} onClick={() => void fetch()} />
    </span>
  );
}
