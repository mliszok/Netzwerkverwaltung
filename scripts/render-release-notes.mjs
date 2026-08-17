import { readFileSync, writeFileSync } from 'node:fs';

const version = (process.argv[2] ?? '').replace(/^v/, '');
const notes = JSON.parse(readFileSync('apps/web/src/release-notes.json', 'utf8'));
const release = notes.releases.find((entry) => entry.version === version);
if (!release) {
  console.error(`Keine Release-Notiz für ${version} gefunden.`);
  process.exit(1);
}

const labels = { added: 'Neu', changed: 'Geändert', fixed: 'Behoben', security: 'Sicherheit' };
const lines = [`# Netzwerkverwaltung ${version}`, '', release.title, ''];
for (const [key, label] of Object.entries(labels)) {
  if (!release[key]?.length) continue;
  lines.push(`## ${label}`, '', ...release[key].map((item) => `- ${item}`), '');
}
lines.push('Die Installationspakete enthalten Compose-Dateien, Installations- und Update-Skripte sowie die vollständige Versionshistorie.', '');
writeFileSync(process.argv[3] ?? 'release-notes.md', lines.join('\n'), 'utf8');
