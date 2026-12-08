import test from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as R from '../lib/runner';

const dir = (): string => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'gp-run-')));
const script = (d: string, code: string): string => {
  const f = path.join(d, 'app.js');
  fs.writeFileSync(f, code);
  return `"${process.execPath}" "${f}"`;
};
const until = async (cond: () => boolean, ms = 8000): Promise<void> => {
  const t0 = Date.now();
  while (!cond()) { if (Date.now() - t0 > ms) throw new Error('timeout esperando la condición'); await new Promise((r) => setTimeout(r, 25)); }
};
const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true; } catch { return false; } };

test('captura stdout/stderr por líneas, el código de salida y lecturas incrementales', async () => {
  const d = dir();
  R.start(d, script(d, "console.log('uno'); console.error('dos'); process.stdout.write('sin salto'); process.exitCode = 3;"));
  await until(() => !R.isRunning(d));
  const l = R.logs(d, 'saved', 0);
  assert.deepStrictEqual(l.lines.map((x) => [x.s, x.t]).slice(1, 4), [['out', 'uno'], ['err', 'dos'], ['out', 'sin salto']]);
  assert.match(l.lines[0]!.t, /^\$ /);
  assert.match(l.lines.at(-1)!.t, /código 3/);
  assert.strictEqual(l.code, 3); assert.strictEqual(l.running, false); assert.strictEqual(l.command, 'saved');
  assert.strictEqual(R.logs(d, '', l.next).lines.length, 0); // nada nuevo desde el último id
  R.clear(d);
  assert.strictEqual(R.logs(d, '', 0).lines.length, 0);
});

test('no arranca sin comando ni dos veces; detener mata también a los hijos', async () => {
  const d = dir();
  assert.throws(() => R.start(d, '  '), /Configura primero/);
  R.start(d, script(d, "const c = require('child_process').spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { stdio: 'ignore' }); console.log('hijo ' + c.pid); setInterval(() => {}, 1000);"));
  assert.throws(() => R.start(d, 'x'), /Ya hay un proceso/);
  await until(() => R.logs(d, '', 0).lines.some((x) => x.t.startsWith('hijo ')));
  const pid = Number(R.logs(d, '', 0).lines.find((x) => x.t.startsWith('hijo '))!.t.slice(5));
  assert.ok(alive(pid));
  await R.stop(d);
  assert.strictEqual(R.isRunning(d), false);
  await until(() => !alive(pid));
  await R.stop(d); // detener algo parado no falla
});

test('reiniciar sustituye el proceso por uno nuevo con log limpio', async () => {
  const d = dir();
  const cmd = script(d, "console.log('pid ' + process.pid); setInterval(() => {}, 1000);");
  R.start(d, cmd);
  await until(() => R.logs(d, '', 0).lines.some((x) => x.t.startsWith('pid ')));
  const first = R.info(d, '').pid;
  await R.restart(d, cmd);
  assert.ok(R.isRunning(d)); assert.notStrictEqual(R.info(d, '').pid, first);
  await until(() => R.logs(d, '', 0).lines.filter((x) => x.t.startsWith('pid ')).length === 1);
  await R.stop(d);
});

test('sugiere el comando según package.json', () => {
  const d = dir();
  assert.strictEqual(R.suggest(d), null);
  fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify({ scripts: { start: 'x' } }));
  assert.strictEqual(R.suggest(d), 'npm start');
  fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify({ scripts: { start: 'x', dev: 'y' } }));
  fs.writeFileSync(path.join(d, 'pnpm-lock.yaml'), '');
  assert.strictEqual(R.suggest(d), 'pnpm run dev');
});

test('con salida muy rápida solo se envían las últimas líneas y se cuenta lo omitido', async () => {
  const d = dir();
  R.start(d, script(d, "let s = ''; for (let i = 0; i < 6000; i++) s += 'l' + i + '\\n'; process.stdout.write(s);"));
  await until(() => !R.isRunning(d));
  const a = R.logs(d, '', 0);
  assert.strictEqual(a.lines.length, 2000);
  assert.ok(a.skipped > 0);
  assert.strictEqual(a.lines.at(-1)!.t, '[proceso terminado con código 0]');
  assert.strictEqual(a.next, a.lines.at(-1)!.id);
  const b = R.logs(d, '', 10); // lectura incremental: tope menor, y el contador cuadra
  assert.strictEqual(b.lines.length, 500);
  assert.ok(b.skipped > 0);
  assert.strictEqual(b.lines.at(-1)!.id, a.next); // lo que se envía son siempre las más recientes
  assert.strictEqual(R.logs(d, '', a.next).lines.length, 0);
});

test('detecta la dirección local que imprime un proceso', () => {
  assert.strictEqual(R.localUrlIn('  \x1b[32m➜\x1b[39m  Local:   \x1b[36mhttp://localhost:\x1b[1m5173\x1b[22m/\x1b[39m'), 'http://localhost:5173');
  assert.strictEqual(R.localUrlIn('Network: http://0.0.0.0:3000/'), 'http://localhost:3000');
  assert.strictEqual(R.localUrlIn('API docs at 127.0.0.1:8080/docs.'), 'http://127.0.0.1:8080/docs');
  assert.strictEqual(R.localUrlIn('ver https://github.com/x/y'), null);
  assert.strictEqual(R.localUrlIn('compilado en 3.2 s'), null);
});
