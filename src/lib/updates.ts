import { getVersion } from '@tauri-apps/api/app';
import { openUrl } from '@tauri-apps/plugin-opener';
import { toast } from '../ui';
import { checkForUpdate } from './update';

/** Repositorio donde se publican las versiones. */
export const RELEASES_REPO = 'LNorza/Branchview';
const KEY = 'bv.checkUpdates';

/** Activado salvo que se desactive. */
export const updatesEnabled = (): boolean => localStorage.getItem(KEY) !== 'off';
export const setUpdatesEnabled = (on: boolean): void => localStorage.setItem(KEY, on ? 'on' : 'off');

/** Avisa de una versión nueva; solo ofrece abrir la página de la release (no descarga ni instala nada). */
export async function checkUpdates(manual = false): Promise<void> {
  const r = await checkForUpdate(await getVersion().catch(() => '0.0.0'), RELEASES_REPO);
  if (r.available && r.url) {
    const url = r.url;
    toast.info(`Hay una versión nueva: ${r.latest} (tienes ${r.current})`, { action: { label: 'Ver novedades', run: () => void openUrl(url) } });
  } else if (manual) {
    toast.success(`Estás al día (versión ${r.current})`);
  }
}
