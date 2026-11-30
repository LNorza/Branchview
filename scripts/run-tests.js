// Ejecuta las pruebas compiladas (dist/test/*.test.js) con el runner de Node.
// `node --test <carpeta>` solo funciona en Node <= 20; pasar los archivos explícitos sirve en todas las versiones y sistemas.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const dir = path.join(__dirname, '..', 'dist', 'test');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.test.js')).map((f) => path.join(dir, f));
if (!files.length) { console.error('No hay pruebas compiladas en dist/test'); process.exit(1); }
process.exit(spawnSync(process.execPath, ['--test', ...files], { stdio: 'inherit' }).status ?? 1);
