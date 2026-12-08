import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

// Entorno de git aislado para las pruebas (antes de cargar lib/git, que copia el entorno):
// identidad fija, sin configuración de sistema (p. ej. autocrlf de Git for Windows) y con una config global vacía.
// Un archivo vacío en lugar de /dev/null u os.devNull: en Windows git no puede abrir "\\.\nul".
const emptyConfig = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'gp-cfg-')), 'gitconfig');
fs.writeFileSync(emptyConfig, '');
Object.assign(process.env, {
  GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t',
  GIT_CONFIG_GLOBAL: emptyConfig, GIT_CONFIG_NOSYSTEM: '1',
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

const seed = async (d: string): Promise<void> => { write(d, 'f.txt', 'base\n'); await G.stageAll(d); await G.commit(d, 'base'); };

test('ramas: listar, crear, cambiar, borrar y validar nombres', async () => {
  const d = newRepo(); await seed(d);
  await assert.rejects(G.createBranch(d, 'mala rama'), /no es un nombre/);
  await assert.rejects(G.createBranch(d, '--force'), /no es un nombre/);
  await assert.rejects(G.createBranch(d, 'main'), /ya existe/);
  await G.createBranch(d, 'feat/x');
  assert.strictEqual((await G.status(d)).branch, 'feat/x');
  const list = await G.branches(d);
  assert.deepStrictEqual(list.map((b) => b.name).sort(), ['feat/x', 'main']);
  assert.strictEqual(list.find((b) => b.current)?.name, 'feat/x');

  await G.switchBranch(d, 'main');
  assert.strictEqual((await G.status(d)).branch, 'main');
  await assert.rejects(G.switchBranch(d, 'no-existe'), /no existe/);
  await assert.rejects(G.switchBranch(d, '-c'), /inválido/);
  await assert.rejects(G.deleteBranch(d, 'main'), /rama actual/);

  await G.switchBranch(d, 'feat/x'); write(d, 'g.txt', 'g'); await G.stageAll(d); await G.commit(d, 'solo en x');
  await G.switchBranch(d, 'main');
  await assert.rejects(G.deleteBranch(d, 'feat/x'), /not fully merged/); // sin fusionar: -d se niega
  await G.deleteBranch(d, 'feat/x', true);
  assert.deepStrictEqual((await G.branches(d)).map((b) => b.name), ['main']);
});

test('ramas remotas: cambiar crea la rama local con seguimiento', async () => {
  const remote = tmp(); run(remote, 'init', '-q', '--bare', '-b', 'main');
  const a = newRepo(); await seed(a); run(a, 'remote', 'add', 'origin', remote);
  run(a, 'push', '-q', '-u', 'origin', 'main'); run(a, 'push', '-q', 'origin', 'main:otra');
  await G.fetchAll(a);
  const names = (await G.branches(a)).map((b) => `${b.kind}:${b.name}`).sort();
  assert.deepStrictEqual(names, ['local:main', 'remote:origin/main', 'remote:origin/otra']); // sin origin/HEAD
  await G.switchBranch(a, 'origin/otra');
  const s = await G.status(a);
  assert.strictEqual(s.branch, 'otra'); assert.strictEqual(s.upstream, 'origin/otra');
});

test('merge limpio, con conflicto, abortar y cerrar el merge con commit', async () => {
  const d = newRepo(); await seed(d);
  run(d, 'checkout', '-q', '-b', 'x'); write(d, 'f.txt', 'rama\n'); await G.stageAll(d); await G.commit(d, 'en x');
  run(d, 'checkout', '-q', 'main'); write(d, 'otro.txt', 'o'); await G.stageAll(d); await G.commit(d, 'en main');
  write(d, 'f.txt', 'main\n'); await G.stageAll(d); await G.commit(d, 'main toca f');

  const r = await G.mergeBranch(d, 'x'); // f.txt cambió en ambas
  assert.strictEqual(r.conflicts, true);
  let s = await G.status(d);
  assert.ok(s.merging); assert.strictEqual(s.conflicts.length, 1); assert.match(s.mergeMessage ?? '', /Merge branch 'x'/);
  await assert.rejects(G.mergeBranch(d, 'x'), /merge en curso/);
  await assert.rejects(G.commit(d, 'x'), /conflictos sin resolver/);

  await G.mergeAbort(d);
  s = await G.status(d); assert.strictEqual(s.merging, false); assert.strictEqual(s.conflicts.length, 0);
  await assert.rejects(G.mergeAbort(d), /No hay ningún merge/);

  await G.mergeBranch(d, 'x'); write(d, 'f.txt', 'resuelto\n'); await G.stage(d, ['f.txt']);
  await G.commit(d, "Merge branch 'x'");
  assert.strictEqual((await G.status(d)).merging, false);
  assert.strictEqual(run(d, 'rev-list', '--parents', '-n', '1', 'HEAD').split(' ').length, 3); // 2 padres

  run(d, 'checkout', '-q', '-b', 'limpia', 'HEAD~1'); write(d, 'l.txt', 'l'); await G.stageAll(d); await G.commit(d, 'l');
  run(d, 'checkout', '-q', 'main');
  assert.strictEqual((await G.mergeBranch(d, 'limpia')).conflicts, false);
});

test('stash: guardar, listar, aplicar, pop y borrar', async () => {
  const d = newRepo(); await seed(d);
  await assert.rejects(G.stashPush(d, 'nada', false), /No hay cambios/);
  write(d, 'nuevo.txt', 'n');
  await assert.rejects(G.stashPush(d, '', false), /sin seguimiento/);
  write(d, 'f.txt', 'cambio\n');
  await G.stashPush(d, 'mi trabajo', true);
  assert.strictEqual(fs.existsSync(path.join(d, 'nuevo.txt')), false); // -u también lo guardó
  assert.strictEqual(fs.readFileSync(path.join(d, 'f.txt'), 'utf8'), 'base\n');
  let list = await G.stashes(d);
  assert.strictEqual(list.length, 1); assert.match(list[0]!.message, /mi trabajo/);

  await G.stashApply(d, list[0]!.hash, false);
  assert.strictEqual(fs.readFileSync(path.join(d, 'f.txt'), 'utf8'), 'cambio\n');
  assert.strictEqual((await G.stashes(d)).length, 1); // apply conserva el stash
  run(d, 'checkout', '--', 'f.txt'); fs.rmSync(path.join(d, 'nuevo.txt'));
  await G.stashApply(d, list[0]!.hash, true); // pop lo elimina
  assert.strictEqual((await G.stashes(d)).length, 0);

  await assert.rejects(G.stashDrop(d, list[0]!.hash), /ya no existe/);
  write(d, 'f.txt', 'otro\n'); await G.stashPush(d, '', false);
  list = await G.stashes(d); await G.stashDrop(d, list[0]!.hash);
  assert.strictEqual((await G.stashes(d)).length, 0);

  await assert.rejects(G.stashClear(d), /nada guardado/);
  for (const n of ['1', '2', '3']) { write(d, 'f.txt', n + '\n'); await G.stashPush(d, n, false); }
  assert.strictEqual((await G.stashes(d)).length, 3);
  await G.stashClear(d);
  assert.strictEqual((await G.stashes(d)).length, 0);
});

test('búsqueda de commits por mensaje, autor y hash; validación', async () => {
  const d = newRepo(); await seed(d);
  write(d, 'b.txt', 'b'); await G.stageAll(d); await G.commit(d, 'feat: Pantalla de LOGIN');
  run(d, 'checkout', '-q', '-b', 'otra'); write(d, 'c.txt', 'c'); await G.stageAll(d);
  run(d, 'commit', '-qm', 'fix: algo en otra rama', '--author=Ana Pérez <ana@x>');
  run(d, 'checkout', '-q', 'main');

  assert.deepStrictEqual((await G.searchCommits(d, 'login')).map((h) => h.subject), ['feat: Pantalla de LOGIN']); // sin distinguir mayúsculas
  assert.deepStrictEqual((await G.searchCommits(d, 'otra rama')).map((h) => h.subject), ['fix: algo en otra rama']); // ramas no actuales
  assert.strictEqual((await G.searchCommits(d, 'ana pérez'))[0]?.author, 'Ana Pérez');
  const full = run(d, 'rev-parse', 'HEAD');
  assert.strictEqual((await G.searchCommits(d, full.slice(0, 7)))[0]?.hash, full);
  assert.deepStrictEqual(await G.searchCommits(d, 'no-existe-xyz'), []);
  assert.deepStrictEqual((await G.searchCommits(d, '.*')).length, 0); // texto literal, no regex
  await assert.rejects(G.searchCommits(d, 'a'), /al menos 2/);
  await assert.rejects(G.searchCommits(d, 'x'.repeat(201)), /demasiado larga/);
});

test('el fingerprint del estado cambia con cualquier modificación', async () => {
  const d = newRepo(); await seed(d);
  const a = (await G.summary(d)).version;
  assert.strictEqual((await G.summary(d)).version, a);
  write(d, 'f.txt', 'cambio\n');
  const b = (await G.summary(d)).version; assert.notStrictEqual(b, a);
  write(d, 'f.txt', 'otro cambio más largo\n'); // mismo archivo modificado, distinto contenido
  const c = (await G.summary(d)).version; assert.notStrictEqual(c, b);
  await G.stageAll(d); assert.notStrictEqual((await G.summary(d)).version, c);
});

test('rebase: limpio, con conflictos (continuar / abortar) y validaciones', async () => {
  const d = newRepo();
  write(d, 'a.txt', 'base\n'); await G.stageAll(d); await G.commit(d, 'base');
  run(d, 'switch', '-q', '-c', 'x');
  write(d, 'a.txt', 'de x\n'); await G.stageAll(d); await G.commit(d, 'x cambia a');
  run(d, 'switch', '-q', 'main');
  write(d, 'b.txt', 'b\n'); await G.stageAll(d); await G.commit(d, 'main agrega b');
  run(d, 'switch', '-q', 'x');

  write(d, 'sucio.txt', '1'); await G.stage(d, ['sucio.txt']);
  await assert.rejects(G.rebaseBranch(d, 'main'), /sin commitear/);
  await G.unstageAll(d); fs.unlinkSync(path.join(d, 'sucio.txt'));
  await assert.rejects(G.rebaseBranch(d, 'x'), /sí misma/);
  await assert.rejects(G.rebaseBranch(d, 'nada'), /no existe/);
  await assert.rejects(G.rebaseContinue(d), /No hay ningún rebase/);

  const r = await G.rebaseBranch(d, 'main'); // sin conflicto
  assert.ok(r.ok && !r.conflicts);
  assert.strictEqual(run(d, 'log', '--format=%s', '-2'), 'x cambia a\nmain agrega b');

  // con conflicto
  run(d, 'switch', '-q', 'main');
  write(d, 'a.txt', 'de main\n'); await G.stageAll(d); await G.commit(d, 'main cambia a');
  run(d, 'switch', '-q', 'x');
  const c = await G.rebaseBranch(d, 'main');
  assert.ok(c.conflicts);
  let s = await G.status(d);
  assert.ok(s.rebasing); assert.strictEqual(s.conflicts.length, 1);
  await assert.rejects(G.commit(d, 'x'), /rebase en curso/);
  await assert.rejects(G.rebaseBranch(d, 'main'), /rebase en curso/);
  await assert.rejects(G.rebaseContinue(d), /conflictos sin resolver/);

  write(d, 'a.txt', 'resuelto\n'); await G.stage(d, ['a.txt']);
  const k = await G.rebaseContinue(d);
  assert.ok(!k.conflicts);
  s = await G.status(d);
  assert.ok(!s.rebasing);
  assert.strictEqual(run(d, 'log', '-1', '--format=%s'), 'x cambia a');

  // abortar
  run(d, 'reset', '-q', '--hard', 'HEAD~1'); // x vuelve a estar sobre main sin su commit
  run(d, 'switch', '-q', '-c', 'y', 'HEAD~1');
  write(d, 'a.txt', 'y\n'); await G.stageAll(d); await G.commit(d, 'y cambia a');
  assert.ok((await G.rebaseBranch(d, 'main')).conflicts);
  await G.rebaseAbort(d);
  assert.ok(!(await G.status(d)).rebasing);
  assert.strictEqual(run(d, 'log', '-1', '--format=%s'), 'y cambia a');
});

test('pull --rebase reaplica commits locales sobre el upstream', async () => {
  const origin = tmp(); run(origin, 'init', '-q', '--bare', '-b', 'main');
  const a = tmp(); run(a, 'clone', '-q', origin, '.');
  write(a, 'f.txt', '1\n'); await G.stageAll(a); await G.commit(a, 'uno'); run(a, 'push', '-q', '-u', 'origin', 'main');
  const b = tmp(); run(b, 'clone', '-q', origin, '.');
  write(b, 'g.txt', 'g\n'); await G.stageAll(b); await G.commit(b, 'remoto'); run(b, 'push', '-q');
  write(a, 'h.txt', 'h\n'); await G.stageAll(a); await G.commit(a, 'local');
  await G.fetchAll(a);
  await assert.rejects(G.pull(a), /Pull --rebase/); // divergieron
  const r = await G.pullRebase(a);
  assert.ok(r.ok && !r.conflicts);
  assert.strictEqual(run(a, 'log', '--format=%s', '-3'), 'local\nremoto\nuno');
  assert.strictEqual((await G.status(a)).behind, 0);
});

test('errores de git: sin códigos ANSI ni hint, y aviso claro cuando vence el límite de tiempo', async () => {
  const out = { stderr: '\x1b[31mERROR\x1b[39m algo\nhint: usa otra cosa\nPASS src/a.spec.ts\n' };
  assert.strictEqual(G.gitErrorText(['push'], out), 'ERROR algo\nPASS src/a.spec.ts');
  const t = G.gitErrorText(['push', '-u', 'origin', 'HEAD'], out, 120000);
  assert.match(t, /^git push se canceló: superó el límite de 120 s\./);
  assert.match(t, /Última salida:\nERROR algo\nPASS src\/a\.spec\.ts$/);
  assert.match(G.gitErrorText(['-c', 'core.editor=true', 'rebase', 'main'], {}, 5000), /^git rebase se canceló/);

  // Un hook que tarda más que el límite: git se cancela y el error lo dice.
  const d = newRepo();
  write(d, 'a.txt', '1'); run(d, 'add', '.');
  const hook = path.join(d, '.git', 'hooks', 'pre-commit');
  fs.writeFileSync(hook, '#!/bin/sh\necho "corriendo pruebas" >&2\nsleep 5\n', { mode: 0o755 });
  if (process.platform === 'win32') return; // los hooks de shell no aplican igual en Windows
  await assert.rejects(G.git(d, ['commit', '-m', 'x'], { timeout: 500 }), (e: Error & { timedOut?: boolean }) => {
    assert.strictEqual(e.timedOut, true);
    assert.match(e.message, /^git commit se canceló: superó el límite de 1 s\./);
    return true;
  });
});
