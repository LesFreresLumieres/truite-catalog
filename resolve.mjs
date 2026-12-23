import { readFileSync } from 'node:fs';
import { createHash, sign } from 'node:crypto';
import semver from 'semver';
import Ajv from 'ajv';
const ajv = new Ajv();
const validators = Object.fromEntries(
  ['source', 'catalog'].map((k) => [
    k,
    ajv.compile(JSON.parse(readFileSync(new URL(k + '.schema.json', import.meta.url)))),
  ]),
);
export function validate(data, kind = 'source') {
  const test = validators[kind];
  if (!test(data)) throw Error(ajv.errorsText(test.errors));
  const ids = new Set();
  for (const n of data.announcements)
    if (!n.title.trim() || !n.body.trim() || !Number.isFinite(Date.parse(n.date)))
      throw Error('Annonce invalide');
  for (const a of data.applications) {
    if (a.id === 'constructor' || ids.has(a.id) || /^(con|nul|aux|prn|com[0-9]|lpt[0-9])$/i.test(a.id))
      throw Error('Identifiant en double ou réservé');
    ids.add(a.id);
    if (
      !a.name.trim() ||
      !a.description.trim() ||
      a.repository.split('/')[1].length > 100 ||
      ['.', '..'].includes(a.repository.split('/')[1])
    )
      throw Error('Dépôt invalide');
    if (
      a.installType === 'portable-zip' &&
      (!/\.exe$/i.test(a.entryPoint) ||
        a.entryPoint.split('/').some((s) => !s || /[. ]$|[<>:"\\|?*\x00-\x1f]/.test(s)))
    )
      throw Error('Chemin EXE relatif invalide');
    for (const u of [a.icon, ...(a.screenshots || [])]) {
      const url = new URL(u);
      if (
        ![
          'github.com',
          'raw.githubusercontent.com',
          'avatars.githubusercontent.com',
          'user-images.githubusercontent.com',
          'private-user-images.githubusercontent.com',
          'objects.githubusercontent.com',
        ].includes(url.hostname) ||
        url.username ||
        url.password ||
        url.port
      )
        throw Error('Image hors de GitHub');
    }
  }
  for (const u of data.links
    .map((x) => x.url)
    .concat(data.applications.map((x) => x.website).filter(Boolean))) {
    const url = new URL(u);
    if (u.includes('\\') || url.port || url.username || url.password || url.protocol !== 'https:')
      throw Error('Lien non autorisé');
  }
  return data;
}
export function matches(a, f) {
  const n = f.name;
  if (/(?:^|[-_.])(src|sources?|mac|osx|symbols|pdb|debug)(?:[._-]|$)/i.test(n)) return false;
  if (
    !/^[a-zA-Z0-9_.+-]{1,180}$/.test(n) ||
    !f.size ||
    f.state !== 'uploaded' ||
    /(?:arm(?:64)?|aarch64|linux|macos|darwin|android|source[-_.]?code)(?:[._-]|$)/i.test(n)
  )
    return false;
  if (a.architecture === 'x64' && /(?:^|[-_.])(x86(?!_64)|i[36]86|win32)(?:[-_.]|$)/i.test(n)) return false;
  if (a.architecture === 'x86' && /(?:x64|x86_64|amd64|win64)/i.test(n)) return false;
  const ext = a.installType === 'portable-zip' ? 'zip' : a.installType === 'msi' ? 'msi' : 'exe';
  if (!n.toLowerCase().endsWith('.' + ext)) return false;
  const parts = a.assetPattern.toLowerCase().split('*');
  let rest = n.toLowerCase();
  if (parts.length === 1) return rest === parts[0];
  if (
    !rest.startsWith(parts[0]) ||
    !rest.endsWith(parts.at(-1)) ||
    parts[0].length + parts.at(-1).length > rest.length
  )
    return false;
  rest = rest.slice(parts[0].length, rest.length - parts.at(-1).length);
  for (const p of parts.slice(1, -1)) {
    const i = rest.indexOf(p);
    if (i < 0) return false;
    rest = rest.slice(i + p.length);
  }
  return true;
}
class Unavailable extends Error {}
export function select(a, rows) {
  const picks = [];
  for (const r of rows) {
    const tag = r.tag_name;
    if (
      r.draft ||
      !r.published_at ||
      !/^v?\d+\.\d+\.\d+(?:-[\w.-]+)?(?:\+[\w.-]+)?$/.test(tag) ||
      !semver.valid(tag)
    )
      continue;
    if (a.channel === 'stable' && (r.prerelease || semver.prerelease(tag))) continue;
    const files = r.assets.filter((f) => matches(a, f));
    if (files.length)
      picks.push({
        info: {
          tag,
          version: new semver.SemVer(tag).raw.replace(/^v/, ''),
          publishedAt: r.published_at,
          changelog: (r.body || '').slice(0, 30000),
        },
        files,
      });
  }
  picks.sort((x, y) => semver.rcompare(x.info.version, y.info.version));
  const p = picks[0];
  if (!p) throw new Unavailable(a.id + ' · aucune release compatible');
  if (p.files.length !== 1) throw Error(a.id + ' · sélection ambiguë, précisez assetPattern');
  const f = p.files[0],
    url = 'https://github.com/' + a.repository + '/releases/download/' + p.info.tag + '/' + f.name;
  if (f.browser_download_url?.replaceAll('%2B', '+').toLowerCase() !== url.toLowerCase())
    throw Error('URL de release inattendue');
  return { info: p.info, file: f, url, history: picks.slice(1, 9).map((x) => x.info) };
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url, headers = {}) {
  for (let attempt = 0; ; attempt++) {
    const r = await fetch(url, { headers, redirect: 'manual', signal: AbortSignal.timeout(240000) });
    if (r.ok || [301, 302, 307, 308].includes(r.status)) return r;
    if (attempt >= 3 || ![403, 429, 502, 503, 504].includes(r.status))
      throw Error('GitHub HTTP ' + r.status);
    await wait(Math.min(60, Number(r.headers.get('retry-after')) || 2 ** (attempt + 1)) * 1000);
  }
}
export async function releases(repo) {
  let all = [];
  for (let page = 1; page <= 10; page++) {
    const r = await get(
      'https://api.github.com/repos/' + repo + '/releases?per_page=100&page=' + page,
      process.env.GH_TOKEN ? { Authorization: 'Bearer ' + process.env.GH_TOKEN } : {},
    );
    if (!r.ok) throw Error('Vérifier le nom canonique du dépôt');
    const rows = await r.json();
    all.push(...rows);
    if (rows.length < 100) return all;
  }
  throw Error('Plus de 1 000 versions, réduire la fenêtre de recherche');
}
async function digest(file, url) {
  if (/^sha256:[0-9a-f]{64}$/.test(file.digest)) return file.digest.slice(7);
  for (let i = 0; i < 5; i++) {
    const res = await get(url);
    if (res.ok) {
      const h = createHash('sha256');
      let n = 0;
      for await (const chunk of res.body) {
        h.update(chunk);
        n += chunk.length;
        if (n > file.size) throw Error('Taille dépassée');
      }
      if (n !== file.size) throw Error('Taille incorrecte');
      return h.digest('hex');
    }
    const next = new URL(res.headers.get('location'), url);
    if (
      next.protocol !== 'https:' ||
      !['release-assets.githubusercontent.com', 'objects.githubusercontent.com', 'github.com'].includes(
        next.host,
      )
    )
      throw Error('Redirection refusée');
    url = next.href;
  }
  throw Error('Trop de redirections');
}
export async function resolve(source, previous, load = releases) {
  validate(source);
  const applications = [];
  for (const a of source.applications.filter((a) => a.visible && (!a.status || a.status === 'published'))) {
    try {
      const { info, file, url, history } = select(a, await load(a.repository));
      const latestRelease = {
        ...info,
        filename: file.name,
        size: file.size,
        url,
        sha256: await digest(file, url),
      };
      const last = previous?.applications.find((x) => x.id === a.id)?.latestRelease;
      if (last && semver.eq(last.version, info.version) && last.sha256 !== latestRelease.sha256)
        throw Error('Même version avec une empreinte différente, créer un nouveau tag');
      if (last && semver.lt(info.version, last.version))
        throw new Unavailable(a.id + ' · retour de version refusé');
      applications.push({ ...a, latestRelease, history });
    } catch (e) {
      if (!(e instanceof Unavailable)) throw e;
      console.warn(e.message + ' · entrée omise');
    }
  }
  const next = { ...source, links: source.links.filter((x) => !x.hidden), applications };
  if (previous) {
    const { catalogVersion, updatedAt, ...old } = previous;
    if (JSON.stringify(old) === JSON.stringify(next)) return previous;
  }
  return validate(
    { ...next, catalogVersion: (previous?.catalogVersion || 0) + 1, updatedAt: new Date().toISOString() },
    'catalog',
  );
}
export function envelope(data, key) {
  const bytes = Buffer.from(JSON.stringify(data));
  if (bytes.length > 6000000) throw Error('Catalogue trop volumineux');
  return { payload: bytes.toString('base64'), signature: sign(null, bytes, key).toString('base64') };
}
