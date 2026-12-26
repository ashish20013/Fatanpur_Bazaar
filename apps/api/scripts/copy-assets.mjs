// Copies non-TS assets (SQL migrations, data files) next to the compiled JS so `node dist/cli.js migrate` works
// from a deployed artifact that has no src/ folder.
import { cpSync, existsSync, mkdirSync } from 'node:fs';
const out = process.argv[2] ?? 'dist';
const from = 'src/database/migrations';
const to = `${out}/database/migrations`;
if (existsSync(from)) {
  mkdirSync(to, { recursive: true });
  cpSync(from, to, { recursive: true, filter: (p) => !p.endsWith('.ts') });
}
// A52 / C72 — India boundary (Natural Earth 1:10m), read by common/utils/india.ts at runtime.
const dataFrom = 'src/data';
const dataTo = `${out}/data`;
if (existsSync(dataFrom)) {
  mkdirSync(dataTo, { recursive: true });
  cpSync(dataFrom, dataTo, { recursive: true });
}
console.log(`assets → ${to}, ${dataTo}`);
