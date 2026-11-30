import test from 'node:test';
import assert from 'node:assert';
import { checkForUpdate, isNewer, parseVersion, repoFromUrl } from '../lib/update';
import type { FetchLike } from '../lib/update';

const reply = (body: unknown, ok = true): FetchLike => async () => ({ ok, json: async () => body });
const release = { tag_name: 'v0.2.0', html_url: 'https://github.com/LNorza/Branchview/releases/tag/v0.2.0' };

test('comparación de versiones', () => {
  assert.deepStrictEqual(parseVersion('v1.2.3'), [1, 2, 3]);
  assert.deepStrictEqual(parseVersion('1.2.3-beta.1'), [1, 2, 3]);
  assert.strictEqual(parseVersion('1.2'), null);
  assert.ok(isNewer('v0.2.0', '0.1.0')); assert.ok(isNewer('0.1.10', '0.1.9')); assert.ok(isNewer('1.0.0', '0.99.99'));
  assert.ok(!isNewer('0.1.0', '0.1.0')); assert.ok(!isNewer('0.1.0', '0.2.0')); assert.ok(!isNewer('basura', '0.1.0'));
});

test('el repositorio se deduce de la URL de package.json', () => {
  assert.strictEqual(repoFromUrl('git+https://github.com/LNorza/Branchview.git'), 'LNorza/Branchview');
  assert.strictEqual(repoFromUrl('https://github.com/a/b'), 'a/b');
  assert.strictEqual(repoFromUrl('git@github.com:a/b.git'), 'a/b');
  assert.strictEqual(repoFromUrl('https://gitlab.com/a/b'), null);
});

test('aviso solo cuando hay una release más nueva', async () => {
  const r = await checkForUpdate('0.1.0', 'x/y', reply(release));
  assert.deepStrictEqual(r, { available: true, current: '0.1.0', latest: '0.2.0', url: release.html_url });
  assert.strictEqual((await checkForUpdate('0.2.0', 'x/y', reply(release))).available, false); // misma versión
  assert.strictEqual((await checkForUpdate('0.3.0', 'x/y', reply(release))).available, false); // local más nueva
});

test('respuestas raras, prereleases y errores de red no generan aviso ni lanzan', async () => {
  assert.strictEqual((await checkForUpdate('0.1.0', 'x/y', reply(release, false))).available, false);
  assert.strictEqual((await checkForUpdate('0.1.0', 'x/y', reply({ ...release, prerelease: true }))).available, false);
  assert.strictEqual((await checkForUpdate('0.1.0', 'x/y', reply({ ...release, draft: true }))).available, false);
  assert.strictEqual((await checkForUpdate('0.1.0', 'x/y', reply({ tag_name: 5 }))).available, false);
  assert.strictEqual((await checkForUpdate('0.1.0', 'x/y', reply(null))).available, false);
  // un enlace que no sea de github.com se descarta (se abre en el navegador del usuario)
  assert.strictEqual((await checkForUpdate('0.1.0', 'x/y', reply({ ...release, html_url: 'javascript:alert(1)' }))).available, false);
  assert.strictEqual((await checkForUpdate('0.1.0', 'x/y', reply({ ...release, html_url: 'https://evil.example/x' }))).available, false);
  const offline: FetchLike = async () => { throw new Error('sin red'); };
  assert.strictEqual((await checkForUpdate('0.1.0', 'x/y', offline)).available, false);
});
