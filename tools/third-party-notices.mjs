/** Lists the licence of every package that ships in the website, the server or the app. Run after changing a dependency. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const LOCKS = [
  ['Website and server', '.'],
  ['Android app', 'apps/mobile'],
];
const CHECK = process.argv.includes('--check');

/** Licences that would oblige us to publish our own source. */
const COPYLEFT = /\b(A?GPL|SSPL|EUPL|OSL)-?\d?/i;

function licenceOf(meta) {
  const l = meta.license ?? meta.licenses;
  if (Array.isArray(l)) return l.map((x) => x.type ?? x).join(' OR ');
  return typeof l === 'object' && l ? l.type : (l ?? 'not stated');
}

function packagesOf(root) {
  const lock = JSON.parse(readFileSync(`${root}/package-lock.json`, 'utf8'));
  const found = new Map();
  for (const [path, entry] of Object.entries(lock.packages)) {
    if (!path.includes('node_modules/') || entry.dev || entry.link) continue;
    const name = path.slice(path.lastIndexOf('node_modules/') + 13);
    const manifest = `${root}/${path}/package.json`;
    const licence = entry.license ?? (existsSync(manifest) ? licenceOf(JSON.parse(readFileSync(manifest, 'utf8'))) : 'not stated');
    found.set(`${name}@${entry.version}`, licence);
  }
  return found;
}

const out = [
  '# Third-party notices',
  '',
  'Fatanpur Bazaar is © 2026 Ashish Yadav. The parts below belong to other people and are used under their own licences.',
  '',
  '| Part | Owner | Licence |',
  '|---|---|---|',
  '| Icons (sprite.svg) | Tabler Icons, Paweł Kuna | MIT |',
  '| Mukta | Ek Type | SIL Open Font License 1.1 |',
  '| Tiro Devanagari Hindi | Tiro Typeworks | SIL Open Font License 1.1 |',
  '| Marcellus | Astigmatic | SIL Open Font License 1.1 |',
  '| Map data | OpenStreetMap contributors | ODbL 1.0 |',
  '| India boundary | Natural Earth | Public domain |',
  '| Google Maps | Google | Google Maps Platform terms |',
];
const copyleft = [];
for (const [title, root] of LOCKS) {
  const byLicence = new Map();
  for (const [pkg, licence] of packagesOf(root)) {
    if (COPYLEFT.test(licence) && !/ OR /i.test(licence)) copyleft.push(`${pkg} (${licence})`);
    byLicence.set(licence, [...(byLicence.get(licence) ?? []), pkg]);
  }
  out.push('', `## ${title}`);
  for (const [licence, list] of [...byLicence].sort((a, b) => b[1].length - a[1].length)) out.push('', `**${licence}** (${list.length})  `, list.sort().join(', '));
}
if (copyleft.length) {
  console.error(`These licences could force our own source open:\n${copyleft.join('\n')}`);
  process.exit(1);
}
if (!CHECK) writeFileSync('THIRD-PARTY-NOTICES.md', `${out.join('\n')}\n`);
console.log('third-party licences ok');
