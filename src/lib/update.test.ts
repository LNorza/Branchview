import { checkForUpdate, isNewer, parseVersion, repoFromUrl } from './update';
import type { FetchLike } from './update';

const reply = (body: unknown, ok = true): FetchLike => async () => ({ ok, json: async () => body });
const release = { tag_name: 'v0.2.0', html_url: 'https://github.com/LNorza/Branchview/releases/tag/v0.2.0' };

describe('versiones', () => {
  it('se comparan por número y no por texto', () => {
    expect(parseVersion('v1.2.3')).toEqual([1, 2, 3]);
    expect(parseVersion('1.2.3-beta.1')).toEqual([1, 2, 3]);
    expect(parseVersion('1.2')).toBeNull();
    expect(isNewer('v0.2.0', '0.1.0')).toBe(true);
    expect(isNewer('0.1.10', '0.1.9')).toBe(true);
    expect(isNewer('1.0.0', '0.99.99')).toBe(true);
    expect(isNewer('0.1.0', '0.1.0')).toBe(false);
    expect(isNewer('0.1.0', '0.2.0')).toBe(false);
    expect(isNewer('basura', '0.1.0')).toBe(false);
  });
  it('el repositorio se deduce de una URL de GitHub', () => {
    expect(repoFromUrl('git+https://github.com/LNorza/Branchview.git')).toBe('LNorza/Branchview');
    expect(repoFromUrl('git@github.com:a/b.git')).toBe('a/b');
    expect(repoFromUrl('https://gitlab.com/a/b')).toBeNull();
  });
});

describe('checkForUpdate', () => {
  it('avisa solo si hay una release más nueva', async () => {
    expect(await checkForUpdate('0.1.0', 'x/y', reply(release))).toEqual({ available: true, current: '0.1.0', latest: '0.2.0', url: release.html_url });
    expect((await checkForUpdate('0.2.0', 'x/y', reply(release))).available).toBe(false);
    expect((await checkForUpdate('0.3.0', 'x/y', reply(release))).available).toBe(false);
  });
  it('respuestas raras, prereleases, enlaces ajenos y errores de red no avisan ni lanzan', async () => {
    const cases = [reply(release, false), reply({ ...release, prerelease: true }), reply({ ...release, draft: true }), reply({ tag_name: 5 }), reply(null),
      reply({ ...release, html_url: 'javascript:alert(1)' }), reply({ ...release, html_url: 'https://evil.example/x' }),
      (async () => { throw new Error('sin red'); }) as FetchLike];
    for (const f of cases) expect((await checkForUpdate('0.1.0', 'x/y', f)).available).toBe(false);
  });
});
