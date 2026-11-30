// Lanza la app de escritorio en desarrollo. En Linux añade --no-sandbox: el helper SUID de
// node_modules/electron no es de root, así que Chromium abortaría (la app solo carga su propia interfaz local).
const { spawn } = require('node:child_process');
const electron = require('electron');
const args = ['.', ...(process.platform === 'linux' ? ['--no-sandbox'] : []), ...process.argv.slice(2)];
spawn(electron, args, { stdio: 'inherit' }).on('exit', (code) => process.exit(code ?? 0));
