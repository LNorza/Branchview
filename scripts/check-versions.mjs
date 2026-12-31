// Comprueba que package.json, tauri.conf.json y el workspace de Cargo tengan la misma versión
// (y que coincida con la etiqueta, si se pasa como argumento: `node scripts/check-versions.mjs v1.0.0`).
import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync('package.json', 'utf8')).version;
const tauri = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8')).version;
const cargo = /\[workspace\.package\][^[]*?\bversion\s*=\s*"([^"]+)"/s.exec(readFileSync('Cargo.toml', 'utf8'))?.[1];

const versions = { 'package.json': pkg, 'tauri.conf.json': tauri, 'Cargo.toml': cargo };
const tag = process.argv[2]?.replace(/^v/, '');
if (tag) versions['etiqueta'] = tag;

const distinct = new Set(Object.values(versions));
if (distinct.size !== 1 || distinct.has(undefined)) {
  console.error('Las versiones no coinciden:\n' + Object.entries(versions).map(([k, v]) => `  ${k}: ${v}`).join('\n'));
  process.exit(1);
}
console.log(`Versión ${pkg} consistente en ${Object.keys(versions).join(', ')}`);
