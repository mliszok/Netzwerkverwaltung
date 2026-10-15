import { readFileSync } from 'node:fs';

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));
const root = readJson('package.json');
const api = readJson('apps/api/package.json');
const web = readJson('apps/web/package.json');
const updater = readJson('apps/updater/package.json');
const notes = readJson('apps/web/src/release-notes.json');
const versionSource = readFileSync('apps/web/src/version.ts', 'utf8');
const match = /APP_VERSION\s*=\s*['"]([^'"]+)['"]/.exec(versionSource);

const problems = [];
const stationCompose = readFileSync('docker-compose.cs.yml', 'utf8');
for (const image of ['api', 'web']) {
  const imageMatch = new RegExp(`image:\\s*ghcr\\.io/mliszok/netzwerkverwaltung-${image}:([^\\s#]+)`).exec(stationCompose);
  if (imageMatch?.[1] !== root.version) problems.push(`Container-Station-${image}-Image ${imageMatch?.[1] ?? 'fehlt'} stimmt nicht mit ${root.version} überein.`);
}
const stationVersion = /APP_VERSION:\s*["']?([^\s"'#]+)/.exec(stationCompose)?.[1];
if (stationVersion !== root.version) problems.push(`Container-Station-APP_VERSION ${stationVersion ?? 'fehlt'} stimmt nicht mit ${root.version} überein.`);
for (const [name, value] of [['API', api.version], ['Web', web.version], ['Updater', updater.version], ['UI', match?.[1]]]) {
  if (value !== root.version) problems.push(`${name}-Version ${value ?? 'fehlt'} stimmt nicht mit ${root.version} überein.`);
}

if (notes.schemaVersion !== 1 || !Array.isArray(notes.releases)) {
  problems.push('release-notes.json hat kein unterstütztes Schema.');
} else {
  const current = notes.releases.find((entry) => entry.version === root.version);
  if (!current) problems.push(`Release-Notiz für ${root.version} fehlt.`);
  if (current && (!current.date || !current.title)) problems.push(`Release-Notiz für ${root.version} ist unvollständig.`);
  const ids = notes.releases.map((entry) => entry.version);
  if (new Set(ids).size !== ids.length) problems.push('Versionskennungen in release-notes.json sind nicht eindeutig.');
  for (const entry of notes.releases) {
    const sections = ['added', 'changed', 'fixed', 'security'];
    if (!sections.some((key) => Array.isArray(entry[key]) && entry[key].length > 0)) {
      problems.push(`Release-Notiz ${entry.version} enthält keine Änderungspunkte.`);
    }
  }
}

if (problems.length) {
  console.error(problems.map((problem) => `- ${problem}`).join('\n'));
  process.exit(1);
}

console.log(`Release-Notizen für ${root.version} sind konsistent.`);
