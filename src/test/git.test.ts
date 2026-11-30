import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

// Identidad de git para los commits de prueba (antes de cargar lib/git, que copia el entorno).
Object.assign(process.env, {
  GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t',
  GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null',
});
// require (no import estático) para que el entorno quede fijado antes de cargar el módulo.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const G: typeof import('../lib/git') = require('../lib/git');

const run = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();
const tmp = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gp-')));
const newRepo = (): string => { const d = tmp(); run(d, 'init', '-q', '-b', 'main'); return d; };
const write = (d: string, f: string, c: string): void => fs.writeFileSync(path.join(d, f), c);

test('stage, unstage y commit (incluye repo sin commits)', async () => {
  const d = newRepo();
  write(d, 'a.txt', '1'); write(d, 'b.txt', '2');
  await G.stage(d, ['a.txt']);
  let s = await G.status(d);
  assert.deepStrictEqual(s.staged.map((f) => f.file), ['a.txt']);
  assert.deepStrictEqual(s.untracked.map((f) => f.file), ['b.txt']);

  await G.unstage(d, ['a.txt']); // aún no existe HEAD
  assert.strictEqual((await G.status(d)).staged.length, 0);

  await G.stageAll(d);
  await G.unstageAll(d);
  assert.strictEqual((await G.status(d)).staged.length, 0);

  await G.stage(d, ['a.txt']);
  const hash = await G.commit(d, 'feat: primero');
  assert.match(hash, /^[0-9a-f]{7,}$/);
  assert.strictEqual(run(d, 'log', '-1', '--format=%s'), 'feat: primero');
  assert.strictEqual((await G.status(d)).untracked.length, 1); // b.txt no entró
});

test('commit valida mensaje y que haya algo preparado', async () => {
  const d = newRepo();
  write(d, 'a.txt', '1');
  await assert.rejects(G.commit(d, '   '), /vacío/);
  await assert.rejects(G.commit(d, 'x'), /No hay cambios preparados/);
});

test('rutas fuera del repo o inválidas se rechazan; los nombres son literales', async () => {
  const d = newRepo();
  await assert.rejects(G.stage(d, ['../fuera']), /fuera del repo/);
  await assert.rejects(G.stage(d, ['/etc/passwd']), /fuera del repo/);
  await assert.rejects(G.stage(d, []), /No se indicaron/);
  await assert.rejects(G.stage(d, [123]), /inválida/);
  write(d, '-rf', 'x'); write(d, 'otro.txt', 'y');
  await assert.rejects(G.stage(d, ['*.txt'])); // '*.txt' es un nombre literal, no un glob
  assert.strictEqual((await G.status(d)).staged.length, 0);
  await G.stage(d, ['-rf']); // nombre que empieza con '-' no se toma como opción
  assert.deepStrictEqual((await G.status(d)).staged.map((f) => f.file), ['-rf']);
});

test('renombrado preparado se puede quitar con ambos nombres', async () => {
  const d = newRepo();
  write(d, 'a.txt', 'contenido largo para detectar rename');
  await G.stage(d, ['a.txt']); await G.commit(d, 'a');
  run(d, 'mv', 'a.txt', 'b.txt'); // git mv ya lo deja preparado
  const s = await G.status(d);
  const renamed = s.staged[0]!;
  assert.strictEqual(renamed.status, 'R');
  assert.strictEqual(renamed.orig, 'a.txt');
  await G.unstage(d, [renamed.file, renamed.orig]);
  assert.strictEqual((await G.status(d)).staged.length, 0);
});

test('push (con -u) y pull fast-forward; pull rechaza divergencia', async () => {
  const remote = tmp(); run(remote, 'init', '-q', '--bare', '-b', 'main');
  const a = newRepo(); run(a, 'remote', 'add', 'origin', remote);
  write(a, 'f', '1'); await G.stage(a, ['f']); await G.commit(a, 'c1');

  await assert.rejects(G.pull(a), /upstream/);
  await G.push(a); // sin upstream: push -u origin HEAD
  let s = await G.status(a);
  assert.ok(s.hasUpstream); assert.strictEqual(s.ahead, 0);

  const b = path.join(tmp(), 'b'); run(os.tmpdir(), 'clone', '-q', remote, b);
  write(b, 'g', '2'); run(b, 'add', 'g'); run(b, 'commit', '-qm', 'c2'); run(b, 'push', '-q');
  await G.fetchAll(a);
  assert.strictEqual((await G.status(a)).behind, 1);
  await G.pull(a);
  assert.strictEqual(fs.readFileSync(path.join(a, 'g'), 'utf8'), '2');

  // divergencia: commit local + commit remoto distinto
  write(a, 'h', '3'); await G.stage(a, ['h']); await G.commit(a, 'local');
  write(b, 'i', '4'); run(b, 'add', 'i'); run(b, 'commit', '-qm', 'remoto'); run(b, 'push', '-q');
  await G.fetchAll(a);
  await assert.rejects(G.pull(a), /divergieron/);
  assert.strictEqual(run(a, 'log', '-1', '--format=%s'), 'local'); // historia intacta
});

test('push sin remoto da error claro', async () => {
  const d = newRepo(); write(d, 'f', '1'); await G.stage(d, ['f']); await G.commit(d, 'c');
  await assert.rejects(G.push(d), /no tiene remoto/);
});

test('detalle de commit: archivos tocados, raíz, renombrado, merge y diff', async () => {
  const d = newRepo();
  write(d, 'a.txt', 'contenido largo para detectar renombrado\nlinea2\nlinea3\n'); write(d, 'viejo.txt', 'x');
  await G.stageAll(d); const h1 = await G.commit(d, 'raíz');
  const root = await G.commitDetail(d, h1);
  assert.deepStrictEqual(root.files.map((f) => [f.file, f.status]).sort(), [['a.txt', 'A'], ['viejo.txt', 'A']]);
  assert.strictEqual(root.message, 'raíz'); assert.strictEqual(root.parents.length, 0);

  run(d, 'mv', 'a.txt', 'b.txt'); write(d, 'viejo.txt', 'y'); write(d, 'nuevo.txt', 'n');
  await G.stageAll(d); const h2 = await G.commit(d, 'feat: cambios\n\ncuerpo largo');
  const det = await G.commitDetail(d, h2);
  const byFile = Object.fromEntries(det.files.map((f) => [f.file, f]));
  assert.strictEqual(byFile['b.txt']?.status, 'R'); assert.strictEqual(byFile['b.txt']?.orig, 'a.txt');
  assert.strictEqual(byFile['viejo.txt']?.status, 'M'); assert.strictEqual(byFile['nuevo.txt']?.status, 'A');
  assert.strictEqual(det.message, 'feat: cambios\n\ncuerpo largo');

  const df = await G.commitFileDiff(d, h2, 'viejo.txt');
  assert.match(df.diff, /^-x$/m); assert.match(df.diff, /^\+y$/m);
  const dr = await G.commitFileDiff(d, h2, 'b.txt', 'a.txt');
  assert.match(dr.diff, /rename from a\.txt/);

  // merge: se compara contra el primer padre
  run(d, 'checkout', '-q', '-b', 'rama'); write(d, 'r.txt', 'r'); run(d, 'add', 'r.txt'); run(d, 'commit', '-qm', 'en rama');
  run(d, 'checkout', '-q', 'main'); write(d, 'm.txt', 'm'); run(d, 'add', 'm.txt'); run(d, 'commit', '-qm', 'en main');
  run(d, 'merge', '-q', '--no-ff', '-m', 'merge', 'rama');
  const mg = await G.commitDetail(d, run(d, 'rev-parse', 'HEAD'));
  assert.strictEqual(mg.parents.length, 2);
  assert.deepStrictEqual(mg.files.map((f) => f.file), ['r.txt']);

  await assert.rejects(G.commitDetail(d, '--help'), /Hash inválido/);
  await assert.rejects(G.commitDetail(d, 'deadbeef'), /no encontrado/);
  await assert.rejects(G.commitFileDiff(d, h2, '../x'), /fuera del repo/);
});
