import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createPrivateKey, createPublicKey, verify } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { resolve, envelope, validate } from './resolve.mjs';
const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
const key = createPrivateKey(Buffer.from(process.env.CATALOG_PRIVATE_KEY || '', 'base64'));
const pub = createPublicKey(key);
if (
  pub.asymmetricKeyType !== 'ed25519' ||
  Buffer.from(pub.export({ format: 'jwk' }).x, 'base64url').toString('base64') !==
    process.env.CATALOG_PUBLIC_KEY
)
  throw Error('La clé privée doit correspondre à la clé publique Ed25519 configurée.');
let prev = null;
if (existsSync('catalog.json') || existsSync('signed.json')) {
  const old = read('signed.json'),
    bytes = Buffer.from(old.payload, 'base64');
  if (!verify(null, bytes, pub, Buffer.from(old.signature, 'base64')))
    throw Error('La dernière enveloppe ne correspond pas à la clé configurée.');
  prev = validate(JSON.parse(bytes), 'catalog');
  if (!isDeepStrictEqual(prev, read('catalog.json')))
    throw Error('Catalogue précédent incohérent avec sa signature.');
}
const data = await resolve(read('source.json'), prev);
const signed = envelope(data, key);
writeFileSync('catalog.json', JSON.stringify(data, null, 2) + '\n');
writeFileSync('signed.json', JSON.stringify(signed) + '\n');
console.log('Catalogue', data.catalogVersion, '·', data.applications.length, 'applications');
