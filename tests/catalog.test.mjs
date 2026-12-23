import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, verify } from 'node:crypto';
import { matches, select, resolve, envelope, validate } from '../resolve.mjs';
const app = {
  id: 'outil',
  name: 'Outil',
  type: 'software',
  description: 'Pour les tests',
  repository: 'test/app',
  icon: 'https://github.com/image.png',
  visible: true,
  featured: false,
  installType: 'portable-zip',
  architecture: 'x64',
  channel: 'stable',
  entryPoint: 'mon-jeu.exe',
  assetPattern: '*.zip',
};
const src = { schemaVersion: 1, applications: [app], links: [], announcements: [] };
function release(version = '1.0.0', name = 'outil-win-x64.zip') {
  const tag = 'v' + version;
  return {
    tag_name: tag,
    published_at: '2026-03-10T12:15:00Z',
    assets: [
      {
        name,
        digest: 'sha256:' + '1'.repeat(64),
        state: 'uploaded',
        size: 500,
        browser_download_url: 'https://github.com/test/app/releases/download/' + tag + '/' + name,
      },
    ],
  };
}
test('aucune archive source, Linux, macOS, ARM ni x86 sur canal x64', () => {
  for (const bad of [
    'src',
    'source',
    'arm64',
    'linux',
    'win32',
    'x86',
    'mac',
    'osx',
    'macos',
    'aarch64',
    'symbols',
    'debug',
    'android',
  ])
    assert.equal(matches(app, release('1.0.0', 'app-' + bad + '.zip').assets[0]), false, bad);
  assert.ok(matches(app, release('1.0.0', 'outil-x86_64.zip').assets[0]));
});
test('SemVer, bêta et brouillons', () => {
  const rows = [
    release('1.9.0'),
    release('1.10.0'),
    release('2.0.0-beta.1'),
    { ...release('3.0.0'), draft: true },
  ];
  assert.equal(select(app, rows).info.version, '1.10.0');
  assert.equal(select({ ...app, channel: 'beta' }, rows).info.version, '2.0.0-beta.1');
});
test('URL et ambiguïté', () => {
  const r = release();
  r.assets[0].browser_download_url = 'https://invalid.local/x';
  assert.throws(() => select(app, [r]), /URL/);
  r.assets.push(release().assets[0]);
  assert.throws(() => select(app, [r]), /ambiguë/);
});
test('schéma, identifiants, champs et chemins', () => {
  for (const patch of [
    { id: 'aux' },
    { entryPoint: '../x.exe' },
    { token: 'ab' },
    { icon: 'https://notgithub.com/a' },
    { name: ' ' },
  ])
    assert.throws(() => validate({ ...src, applications: [{ ...app, ...patch }] }));
  assert.throws(() => validate({ ...src, applications: [app, app] }));
});
test('création, stabilité, édition, mise à jour et retrait', async () => {
  const load = async () => [release()];
  const p = await resolve(src, null, load);
  assert.equal(p.catalogVersion, 1);
  assert.equal((await resolve(src, p, load)).catalogVersion, 1);
  const q = await resolve({ ...src, applications: [{ ...app, name: 'Jeu' }] }, p, load);
  assert.equal(q.catalogVersion, 2);
  const next = await resolve(src, q, async () => [release('1.1.0'), release()]);
  assert.equal(next.applications[0].history.length, 1);
  assert.equal((await resolve({ ...src, applications: [] }, next, load)).applications.length, 0);
});
test('échec fermé si remplacement de binaire', async () => {
  const p = await resolve(src, null, async () => [release()]);
  const r = release();
  r.assets[0].digest = 'sha256:' + '2'.repeat(64);
  await assert.rejects(
    resolve(src, p, async () => [r]),
    /empreinte/,
  );
});
test('versions retirées, aucune rétrogradation', async () => {
  const p = await resolve(src, null, async () => [release('2.0.0')]);
  assert.equal((await resolve(src, p, async () => [release()])).applications.length, 0);
  assert.equal((await resolve(src, p, async () => [])).applications.length, 0);
});
test('brouillons et liens masqués exclus', async () => {
  const p = await resolve(
    {
      ...src,
      links: [{ name: 'Lien', description: '', url: 'https://github.com', hidden: true }],
      applications: [{ ...app, status: 'draft' }],
    },
    null,
    async () => {
      throw Error('appel inattendu');
    },
  );
  assert.deepEqual(p.applications, []);
  assert.deepEqual(p.links, []);
});
test('signature réelle Ed25519', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const c = await resolve(src, null, async () => [release()]);
  const data = envelope(c, privateKey);
  const p = Buffer.from(data.payload, 'base64'),
    sig = Buffer.from(data.signature, 'base64');
  assert.ok(verify(null, p, publicKey, sig));
  assert.deepEqual(JSON.parse(p), c);
  p[0] ^= 1;
  assert.equal(verify(null, p, publicKey, sig), false);
});
