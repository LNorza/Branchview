import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const emptyConfig = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gp-cfg-')), 'gitconfig');
fs.writeFileSync(emptyConfig, '');
Object.assign(process.env, { GIT_CONFIG_GLOBAL: emptyConfig, GIT_CONFIG_NOSYSTEM: '1' });
// eslint-disable-next-line @typescript-eslint/no-require-imports
const E: typeof import('../lib/env') = require('../lib/env');

const repo = (): string => {
  const d = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gp-env-')));
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: d });
  return d;
};

test('lista .env, detecta si git los ignora y salta node_modules', async () => {
  const d = repo();
  fs.writeFileSync(path.join(d, '.gitignore'), '.env\n');
  fs.writeFileSync(path.join(d, '.env'), 'A=1\n');
  fs.writeFileSync(path.join(d, '.env.example'), 'A=\n');
  fs.writeFileSync(path.join(d, 'notenv'), 'x');
  fs.mkdirSync(path.join(d, 'api')); fs.writeFileSync(path.join(d, 'api', '.env.local'), 'B=2\n');
  fs.mkdirSync(path.join(d, 'node_modules')); fs.writeFileSync(path.join(d, 'node_modules', '.env'), 'X=1\n');
  const list = await E.listEnv(d);
  assert.deepStrictEqual(list.map((f) => [f.file, f.ignored]), [['.env', true], ['.env.example', false], ['api/.env.local', false]]);
});

test('lee y guarda de forma atómica, conserva permisos y crea con 0600', async () => {
  const d = repo();
  fs.writeFileSync(path.join(d, '.env'), 'A=1\n', { mode: 0o640 });
  assert.strictEqual((await E.readEnv(d, '.env')).content, 'A=1\n');
  await E.writeEnv(d, '.env', 'A=2\n# nota\n');
  assert.strictEqual(fs.readFileSync(path.join(d, '.env'), 'utf8'), 'A=2\n# nota\n');
  if (process.platform !== 'win32') {
    assert.strictEqual(fs.statSync(path.join(d, '.env')).mode & 0o777, 0o640);
    await E.writeEnv(d, '.env.nuevo', 'N=1\n');
    assert.strictEqual(fs.statSync(path.join(d, '.env.nuevo')).mode & 0o777, 0o600);
  }
  assert.deepStrictEqual(fs.readdirSync(d).filter((f) => f.includes('tmp')), []); // sin temporales
  await assert.rejects(E.readEnv(d, '.env.noexiste'), /no existe/);
});

test('rechaza rutas peligrosas, nombres que no son .env, symlinks y contenido inválido', async () => {
  const d = repo();
  for (const bad of ['../.env', '/etc/passwd', '..', 'a/../../.env', 'package.json', '.envrc', 'env', '.git/.env', 'node_modules/.env', '']) {
    await assert.rejects(E.writeEnv(d, bad, 'x'), Error, `debía rechazar ${bad}`);
  }
  const outside = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gp-out-')), 'secreto');
  fs.writeFileSync(outside, 'S=1');
  if (process.platform !== 'win32') {
    fs.symlinkSync(outside, path.join(d, '.env'));
    await assert.rejects(E.readEnv(d, '.env'), /enlaces simbólicos/);
    await assert.rejects(E.writeEnv(d, '.env', 'pisado'), /enlaces simbólicos/);
    assert.strictEqual(fs.readFileSync(outside, 'utf8'), 'S=1');
    fs.symlinkSync(path.dirname(outside), path.join(d, 'enlace'));
    await assert.rejects(E.writeEnv(d, 'enlace/.env', 'x'), /fuera del repo/);
  }
  await assert.rejects(E.writeEnv(d, '.env.ok', 'a\0b'), /no válidos/);
  await assert.rejects(E.writeEnv(d, '.env.ok', 'x'.repeat(40 * 1024)), /demasiado grande/);
  await assert.rejects(E.writeEnv(d, '.env.ok', 123), /inválido/);
});
