/** Stops a commit that carries a secret. Prints the file and line only, never the value. */
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const RULES = [
  ['private key', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----\s*\n?[A-Za-z0-9+/]{40}/],
  ['Google key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['AWS key', /\bAKIA[0-9A-Z]{16}\b/],
  ['GitHub token', /\bgh[pousr]_[A-Za-z0-9]{36,}\b/],
  ['Cashfree secret', /\bcfsk_(?:ma_)?(?:prod|test)_[A-Za-z0-9_]{20,}/],
  ['JSON web token', /\beyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/],
  ['password in a URL', /\b[a-z]+:\/\/[^\s:/@"'`$<{]+:[^\s@/"'`$<{]{6,}@[a-z0-9.-]+/i],
];
/** Made-up values the tests and the CI database use. */
const ALLOWED = [/^apps\/api\/test\//, /^\.github\/workflows\//];

let found = 0;
for (const file of execSync('git ls-files -z', { maxBuffer: 1 << 26 }).toString().split('\0').filter(Boolean)) {
  if (/\.(png|webp|jpe?g|ico|woff2?|ttf|zip|jar|mp3|pbf)$/i.test(file) || ALLOWED.some((a) => a.test(file))) continue;
  const text = readFileSync(file, 'utf8');
  for (const [what, re] of RULES) {
    const m = re.exec(text);
    if (!m) continue;
    found++;
    console.error(`${file}:${text.slice(0, m.index).split('\n').length} looks like a ${what}`);
  }
}
console.log(found ? `${found} possible secret(s)` : 'no secrets in the repository');
process.exit(found ? 1 : 0);
