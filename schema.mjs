// Les deux contrats sont dérivés de la même déclaration.
import { writeFileSync } from 'node:fs';
const str = (maxLength = 150, minLength = 1, pattern) => ({
  type: 'string',
  minLength,
  maxLength,
  pattern,
});
const obj = (properties, optional = []) => ({
  type: 'object',
  properties,
  additionalProperties: false,
  required: Object.keys(properties).filter((x) => !optional.includes(x)),
});
const list = (items, maxItems = 300) => ({ type: 'array', items, maxItems });
const flag = { type: 'boolean' },
  num = { type: 'integer', minimum: 1 },
  choice = (...values) => ({ enum: values });
const url = str(1900, 9, '^https://[^\\s]+$');
const app = {
  id: str(64, 1, '^[a-z0-9][a-z0-9-]*$'),
  name: str(80),
  type: choice('game', 'software'),
  description: str(6000),
  repository: str(145, 3, '^[A-Za-z0-9][A-Za-z0-9-]{0,38}/[A-Za-z0-9_.-]+$'),
  icon: url,
  visible: flag,
  featured: flag,
  installType: choice('portable-zip', 'portable-exe', 'exe', 'msi'),
  entryPoint: str(220, 0),
  architecture: choice('x64', 'x86', 'any'),
  channel: choice('stable', 'beta'),
  assetPattern: str(170, 1, '^[A-Za-z0-9_.+*-]+$'),
  requirements: str(500, 0),
  hideRepo: flag,
  status: choice('published', 'hidden', 'archived', 'draft', 'unavailable'),
  short: str(160, 0),
  author: str(80, 0),
  category: str(60, 0),
  website: { anyOf: [url, { const: '' }] },
  screenshots: list(url, 6),
};
const extra = [
  'requirements',
  'hideRepo',
  'status',
  'short',
  'author',
  'category',
  'website',
  'screenshots',
];
const info = { version: str(), tag: str(), publishedAt: str(50), changelog: str(30000, 0) };
const release = obj({
  ...info,
  filename: str(180),
  size: { ...num, maximum: 2147483647 },
  url,
  sha256: str(64, 64, '^[0-9a-f]{64}$'),
});
const base = {
  schemaVersion: { const: 1 },
  announcements: list(obj({ title: str(120), body: str(3000), date: str(40) }), 30),
  links: list(obj({ name: str(60), description: str(180, 0), url, hidden: flag }, ['hidden']), 30),
};
for (const [kind, attributes] of Object.entries({
  source: { applications: list(obj(app, extra)) },
  catalog: {
    catalogVersion: num,
    updatedAt: str(50),
    applications: list(obj({ ...app, latestRelease: release, history: list(obj(info), 8) }, extra)),
  },
})) {
  const schema = {
    $schema: 'http://json-schema.org/draft-07/schema#',
    title: 'TRUITE ' + kind + ' v1',
    ...obj({ ...base, ...attributes }),
  };
  writeFileSync(kind + '.schema.json', JSON.stringify(schema, null, 2) + '\n');
}
