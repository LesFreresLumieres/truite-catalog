import { generateKeyPairSync } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { resolve, relative, isAbsolute, sep } from 'node:path';
const file = process.argv[2];
const rel = file ? relative(process.cwd(), resolve(file)) : '';
if (!file || !(isAbsolute(rel) || rel.startsWith('..' + sep)))
  throw Error('Donne un chemin hors du dossier courant pour la clé privée.');
const { privateKey, publicKey } = generateKeyPairSync('ed25519');
const key = privateKey.export({ format: 'pem', type: 'pkcs8' });
writeFileSync(file, Buffer.from(key).toString('base64'), { flag: 'wx', mode: 0o600 });
console.log('Clé publique du catalogue (à copier dans les deux éditions)');
console.log(
  publicKey.export({ format: 'jwk' }).x &&
    Buffer.from(publicKey.export({ format: 'jwk' }).x, 'base64url').toString('base64'),
);
