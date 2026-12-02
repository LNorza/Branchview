#!/usr/bin/env node
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import * as runner from './lib/runner';
import { startServer, configuredPort, configFile } from './server';

const USAGE = `branchview — panel local para tus repos git

Uso: branchview [opciones]

  -p, --port <n>   Puerto (por defecto 4577; también PORT o "port" en la config)
  -o, --open       Abre el navegador al arrancar
  -v, --version    Muestra la versión
  -h, --help       Muestra esta ayuda
`;

function parseArgs(argv: string[]): { port?: number; open: boolean } {
  const out: { port?: number; open: boolean } = { open: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '-h' || a === '--help') { console.log(USAGE); process.exit(0); }
    else if (a === '-v' || a === '--version') {
      console.log((JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8')) as { version: string }).version);
      process.exit(0);
    } else if (a === '-o' || a === '--open') out.open = true;
    else if (a === '-p' || a === '--port') {
      const n = Number(argv[++i]);
      if (!Number.isInteger(n) || n < 1 || n > 65535) { console.error('Puerto inválido'); process.exit(2); }
      out.port = n;
    } else { console.error(`Opción desconocida: ${a}\n\n${USAGE}`); process.exit(2); }
  }
  return out;
}

function openBrowser(url: string): void {
  const [cmd, args]: [string, string[]] = process.platform === 'darwin' ? ['open', [url]]
    : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : ['xdg-open', [url]];
  spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => { /* sin navegador disponible */ }).unref();
}

const cli = parseArgs(process.argv.slice(2));
const PORT = Number(process.env.PORT) || cli.port || configuredPort() || 4577;

startServer(PORT).then(({ url }) => {
  console.log(`branchview listo: ${url}  (config: ${configFile})`);
  if (cli.open) openBrowser(url);
}, (e: NodeJS.ErrnoException) => {
  console.error(e.code === 'EADDRINUSE' ? `El puerto ${PORT} ya está en uso. Prueba otro con --port.` : e.message);
  process.exit(1);
});

// Los procesos lanzados desde la pestaña Run van en su propio grupo: hay que cerrarlos al salir con Ctrl+C.
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(sig, () => { runner.stopAll(); process.exit(0); });
