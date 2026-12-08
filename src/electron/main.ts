// App de escritorio: arranca el mismo servidor local dentro del proceso y lo muestra en una ventana.
import { app, BrowserWindow, dialog, Menu, nativeTheme, session, shell } from 'electron';
import type { MenuItemConstructorOptions } from 'electron';
import { execFile, execFileSync } from 'node:child_process';
import path from 'node:path';

// Las apps lanzadas desde el menú (macOS/Linux) no heredan el PATH de la terminal: sin esto no se ven node/npm/pnpm (nvm, volta…), git de Homebrew, etc.
if (process.platform !== 'win32') {
  const cur = (process.env.PATH ?? '').split(path.delimiter).filter(Boolean);
  let fromShell: string[] = [];
  try {
    // Shell interactivo y de login: es donde nvm y similares se inicializan. Los marcadores aíslan el PATH del ruido que imprima el rc.
    const out = execFileSync(process.env.SHELL || '/bin/sh', ['-ilc', 'printf "__BV__%s__BV__" "$PATH"'], { encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'] });
    const m = /__BV__(.*?)__BV__/s.exec(out);
    if (m?.[1]) fromShell = m[1].split(path.delimiter).filter(Boolean);
  } catch { /* sin shell usable: se queda con los directorios fijos */ }
  const extra = [...fromShell, '/usr/local/bin', '/opt/homebrew/bin', '/opt/local/bin', '/usr/bin', '/bin'];
  process.env.PATH = [...new Set([...cur, ...extra])].join(path.delimiter);
}

const PREFERRED_PORT = 47577; // fijo para que localStorage (último repo, auto-refresco) persista entre sesiones
let win: BrowserWindow | null = null;
let stop: (() => Promise<void>) | null = null;

const gitInstalled = (): Promise<boolean> => new Promise((resolve) => { execFile('git', ['--version'], (e) => resolve(!e)); });

function buildMenu(): void {
  const mac = process.platform === 'darwin';
  const loginItems = mac || process.platform === 'win32'; // Linux no lo soporta
  const template: MenuItemConstructorOptions[] = [
    ...(mac ? [{ role: 'appMenu' } as MenuItemConstructorOptions] : []),
    {
      label: 'Archivo',
      submenu: [
        ...(loginItems ? [{
          label: 'Abrir al iniciar sesión', type: 'checkbox', checked: app.getLoginItemSettings().openAtLogin,
          click: (item: Electron.MenuItem) => app.setLoginItemSettings({ openAtLogin: item.checked }),
        } as MenuItemConstructorOptions, { type: 'separator' } as MenuItemConstructorOptions] : []),
        mac ? { role: 'close' } : { role: 'quit', label: 'Salir' },
      ],
    },
    { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function isWebUrl(target: string): boolean {
  try { return ['http:', 'https:'].includes(new URL(target).protocol); } catch { return false; }
}

function createWindow(url: string): void {
  const origin = new URL(url).origin;
  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 900, minHeight: 560, title: 'Branchview',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#14161a' : '#ffffff',
    icon: path.join(__dirname, '..', '..', 'build', 'icon.png'),
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  // Solo se muestra nuestra propia interfaz: sin ventanas nuevas ni navegación a otros sitios.
  // Los enlaces http(s) (descargas en GitHub, direcciones que imprime un proceso en Run como localhost:3000)
  // se abren en el navegador predeterminado del sistema; cualquier otro esquema (file:, javascript:…) se descarta.
  win.webContents.setWindowOpenHandler(({ url: target }) => {
    if (isWebUrl(target)) void shell.openExternal(target);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, target) => { if (new URL(target).origin !== origin) e.preventDefault(); });
  win.on('closed', () => { win = null; });
  void win.loadURL(url);
}

async function start(): Promise<void> {
  if (!(await gitInstalled())) {
    await dialog.showMessageBox({
      type: 'error', title: 'Git no encontrado', message: 'Branchview necesita Git instalado.',
      detail: 'Instálalo desde https://git-scm.com/downloads y vuelve a abrir la aplicación.',
    });
    app.quit();
    return;
  }
  session.defaultSession.setPermissionRequestHandler((_wc, _perm, cb) => cb(false));
  // require (y no import) para que el PATH de arriba ya esté fijado cuando lib/git copie el entorno.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { startServer } = require('../server') as typeof import('../server');
  let running;
  try { running = await startServer(PREFERRED_PORT); }
  catch { running = await startServer(0); } // puerto ocupado: uno libre
  stop = running.close;
  buildMenu();
  createWindow(`http://127.0.0.1:${running.port}`);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => { void stop?.(); });
  void app.whenReady().then(start);
}
