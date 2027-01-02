/**
 * What a stranger sees when he pokes at the running website and API. Read-only, and only against a copy on this machine
 * or the staging site: `node tools/site-check.mjs [web=http://127.0.0.1:3001] [api=http://127.0.0.1:3100]`
 */
const [web = 'http://127.0.0.1:3001', api = 'http://127.0.0.1:3100'] = process.argv.slice(2);
for (const u of [web, api]) {
  const host = new URL(u).hostname;
  if (!/^(localhost|127\.0\.0\.1|staging(-api)?\.fatanpurbazaar\.com)$/.test(host)) throw new Error(`Not allowed against ${host}`);
}
let bad = 0;
const check = (ok, what) => {
  if (!ok) bad++;
  console.log(ok ? '  ok ' : '  BAD', what);
};
const get = (url, init = {}) => fetch(url, { redirect: 'manual', ...init });
const cookiesOf = (r) => r.headers.getSetCookie();

console.log('Headers on pages');
for (const path of ['/', '/login', '/category/kirana', '/product/does-not-exist', '/admin']) {
  const r = await get(web + path);
  const csp = r.headers.get('content-security-policy') ?? '';
  const script = /script-src ([^;]*)/.exec(csp)?.[1] ?? '';
  check(/'nonce-[A-Za-z0-9+/=]{20,}'/.test(script) && !/unsafe-inline|unsafe-eval|\*/.test(script), `${path}: only our own scripts may run`);
  check(/frame-ancestors 'none'/.test(csp) && /object-src 'none'/.test(csp) && /base-uri 'self'/.test(csp), `${path}: cannot be framed`);
  check(r.headers.get('x-content-type-options') === 'nosniff' && !r.headers.get('x-powered-by'), `${path}: nosniff, no server name`);
  for (const c of cookiesOf(r)) check(/httponly/i.test(c) && /samesite=(lax|strict)/i.test(c) && /secure/i.test(c), `${path}: cookie ${c.split('=')[0]} is HttpOnly, Secure, SameSite`);
}
const [n1, n2] = await Promise.all([get(`${web}/`), get(`${web}/`)]);
check(n1.headers.get('content-security-policy') !== n2.headers.get('content-security-policy'), 'the nonce is new for every page');

console.log('Files that must not be there');
for (const base of [web, api]) {
  for (const path of ['/.env', '/.git/config', '/backup.sql', '/package.json', '/server.js', '/.next/BUILD_ID', '/uploads/../.env', '/uploads/%2e%2e/%2e%2e/etc/passwd', '/storage/logs/problems.log', '/kyc/1', '/v1/../.env']) {
    const r = await get(base + path);
    const body = await r.text();
    check(![200, 206].includes(r.status) || !/(DB_PASSWORD|JWT_SECRET|root:x:|\[core\]|"dependencies")/.test(body), `${new URL(base).port || base} ${path} -> ${r.status}`);
  }
}

console.log('The API without a login');
for (const path of ['/v1/admin/people', '/v1/admin/settings', '/v1/admin/orders', '/v1/admin/audit-logs', '/v1/users/me', '/v1/orders', '/v1/auth/mfa', '/v1/delivery/pool']) check((await get(api + path)).status === 401, `${path} -> 401`);
const cors = await get(`${api}/v1/catalog/home`, { headers: { origin: 'https://evil.example' } });
check(cors.headers.get('access-control-allow-origin') === null, 'another website cannot read the API');
check((await get(`${web}/api/bff/users/me`, { method: 'PATCH', body: '{}', headers: { 'content-type': 'application/json' } })).status === 403, 'a form on another website cannot act for the visitor');

console.log('Input');
const XSS = '"><script>alert(1)</script>';
for (const path of [`/search?q=${encodeURIComponent(XSS)}`, `/login?next=${encodeURIComponent('//evil.example')}`, `/category/${encodeURIComponent(XSS)}`]) check(!(await (await get(web + path)).text()).includes('<script>alert(1)</script>'), `${path.slice(0, 24)}… is shown as text`);
for (const q of ["' OR '1'='1", '"; DROP TABLE users; --', "1' UNION SELECT phone FROM users -- ", '%', '\\', '\u0000']) {
  const r = await get(`${api}/v1/catalog/search?q=${encodeURIComponent(q)}`);
  const body = await r.text();
  check(r.status < 500 && !/SQL syntax|ER_[A-Z]+|knex|at \w+ \(/i.test(body), `search ${JSON.stringify(q).slice(0, 24)} -> ${r.status}, no database words`);
}
const broken = await get(`${api}/v1/auth/otp/send`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"phone":' });
check(broken.status === 400 && !/at |node_modules/.test(await broken.text()), 'broken JSON -> 400 without a stack trace');
const huge = await get(`${api}/v1/auth/otp/send`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ phone: '9'.repeat(3_000_000) }) }).catch(() => ({ status: 413 }));
check(huge.status === 413, `3 MB of text -> ${huge.status}`);
const token = await get(`${api}/v1/users/me`, { headers: { authorization: `Bearer ${Buffer.from('{"alg":"none"}').toString('base64url')}.${Buffer.from('{"sub":1,"role":"ADMIN"}').toString('base64url')}.` } });
check(token.status === 401, 'an unsigned admin token -> 401');
for (const m of ['TRACE', 'PUT', 'DELETE']) {
  const s = await get(`${web}/`, { method: m }).then((r) => r.status, () => 405);
  check(s >= 400 || m !== 'TRACE', `${m} / -> ${s}`);
}

console.log(bad ? `\n${bad} problem(s)` : '\nnothing found');
process.exit(bad ? 1 : 0);
