import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateKeyPairSync } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { resolve, envelope } from '../resolve.mjs';
const folder = mkdtempSync(join(tmpdir(), 'truite-test-'));
try {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const app = {
    id: 'outil-test',
    name: 'Test',
    type: 'software',
    description: 'Exclusivement pour les tests',
    repository: 'sharkdp/bat',
    icon: 'https://github.com/image.png',
    visible: true,
    featured: false,
    installType: 'portable-zip',
    architecture: 'x64',
    channel: 'stable',
    entryPoint: 'bat-v0.27.0-x86_64-pc-windows-msvc/bat.exe',
    assetPattern: 'bat-*-x86_64-pc-windows-msvc.zip',
  };
  const file = 'bat-v0.27.0-x86_64-pc-windows-msvc.zip';
  const fixture = {
    body: '',
    published_at: '2026-03-10T12:15:00Z',
    tag_name: 'v0.27.0',
    assets: [
      {
        state: 'uploaded',
        name: file,
        browser_download_url: 'https://github.com/sharkdp/bat/releases/download/v0.27.0/' + file,
        size: 4014447,
        digest: 'sha256:3c0b0a9765bd4679de82a1f2772c522025eea5a1de5f7b97c6fa119c25721b1b',
      },
    ],
  };
  const data = await resolve(
    { schemaVersion: 1, applications: [app], links: [], announcements: [] },
    null,
    async () => [process.argv[2] ? JSON.parse(readFileSync(process.argv[2])) : fixture],
  );
  const env = {
    ...process.env,
    TRUITE_TEST_APP: join(folder, 'app.json'),
    TRUITE_TEST_ENVELOPE: join(folder, 'signed.json'),
    TRUITE_TEST_KEY: Buffer.from(publicKey.export({ format: 'jwk' }).x, 'base64url').toString('base64'),
  };
  writeFileSync(env.TRUITE_TEST_APP, JSON.stringify(data.applications[0]));
  writeFileSync(env.TRUITE_TEST_ENVELOPE, JSON.stringify(envelope(data, privateKey)));
  for (const name of ['node_to_rust', ...(process.argv[2] ? ['live_github_asset'] : [])])
    execFileSync(
      'cargo',
      ['test', '--manifest-path', '../launcher/tests/core/Cargo.toml', '--locked', name, '--', '--ignored'],
      { stdio: 'inherit', env },
    );
} finally {
  rmSync(folder, { recursive: true, force: true });
}
