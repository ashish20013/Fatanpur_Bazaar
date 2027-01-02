import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync, crc32 } from 'node:zlib';
import sharp from 'sharp';
import { io, type Socket } from 'socket.io-client';
import { post, type TestApp, createTestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCustomer, createStaff, issueToken, setSetting } from '../helpers/fixtures';
import { allRoutes, type Route } from '../helpers/routes';
import { IdentityService } from '../../src/modules/identity/identity.service';
import { TrackingGateway } from '../../src/modules/tracking/tracking.gateway';

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
/** SQL, HTML, path, template and "type confusion" pieces that real scanners send */
const SQL_LINE = "\\' UNION SELECT phone FROM users#";
const POISON = ["1' OR '1'='1", '1;DROP TABLE users--', '" onload=alert(1) x="', '<script>alert(1)</script>', '../../../../etc/passwd', '%00', '${7*7}{{7*7}}', '-1', '999999999999999999999', '1e309', 'NaN', '\u202e\ud83d', '१२३', SQL_LINE, 'a'.repeat(4000)];
const KEYS = ['q', 'search', 'page', 'perPage', 'limit', 'sort', 'order', 'status', 'type', 'kind', 'from', 'to', 'date', 'day', 'month', 'lat', 'lng', 'id', 'ids', 'category', 'categoryId', 'village', 'villageId', 'before', 'after', 'device', 'userId', 'cursor', 'lang', 'tab', 'group', 'format', 'minPrice', 'maxPrice', 'no'];
/** half a character (a lone surrogate) cannot be put into an address */
const enc = (s: string): string => encodeURIComponent(s.replace(/[\ud800-\udfff]/g, '\ufffd'));
const LEAK = /SQL syntax|\bER_[A-Z_]{4,}|SELECT .+ FROM |at .+\.(js|ts):\d+|node_modules|knex/i;

/** v2 P12b — we attack our own server: poisoned input on every route, bad files, and the live connection. */
describe('attacks (P12b)', () => {
  let t: TestApp;
  let codes: Record<string, unknown>[] = [];
  let routes: Route[] = [];
  const realFetch = globalThis.fetch;
  before(async () => {
    t = await createTestApp();
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
    codes = await t.db('role_permissions').select('*');
    routes = allRoutes(t);
    // nothing in here may reach a real gateway, SMS or mail server
    globalThis.fetch = ((u: string | URL | Request, i?: RequestInit) => (String(u instanceof Request ? u.url : u).startsWith(t.baseUrl) ? realFetch(u, i) : Promise.reject(new Error('blocked in the test')))) as typeof fetch;
  });
  after(async () => {
    globalThis.fetch = realFetch;
    await t.db('role_permissions').delete();
    if (codes.length) await t.db('role_permissions').insert(codes);
    await t.close();
  });

  const bad: string[] = [];
  const hit = async (r: Route, url: string, token: string | null, body: unknown, why: string): Promise<void> => {
    const res = await fetch(t.baseUrl + url, { method: r.method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: r.method === 'GET' ? undefined : typeof body === 'string' ? body : JSON.stringify(body) });
    const text = await res.text();
    // a search says back the words it was asked for: that one SQL line is ours, not a word about the inside
    const inside = text.split(JSON.stringify(SQL_LINE).slice(1, -1)).join('');
    if (res.status >= 500 && res.status !== 503) bad.push(`${r.key} ${res.status} ${why}`);
    // the owner's activity log shows him, on purpose, what this very test has been sending
    if (LEAK.test(inside) && r.key !== 'GET /admin/activity-logs') bad.push(`LEAK ${r.key} ${why} ${text.slice(0, 200)}`);
    if (/<script>alert/.test(text) && !/json/.test(res.headers.get('content-type') ?? '')) bad.push(`REFLECTED ${r.key} ${why}`);
  };

  test('ATK-01 poisoned addresses, questions and bodies on every route: never a crash, never a word about the inside', async () => {
    const owner = await createStaff(t.db, 'ADMIN', { globalAdmin: true });
    const tokens = [(await issueToken(t.app, owner)).accessToken, (await issueToken(t.app, await createCustomer(t.db))).accessToken];
    const users = Number(((await t.db('users').count({ n: '*' })) as { n: number }[])[0]!.n);
    // these would log the attacker out or delete his own account: the test needs him
    const skip = /auth\/logout|auth\/sessions|users\/me\/delete/;
    let n = 0;
    for (const [k, r] of routes.filter((x) => !skip.test(x.key)).entries()) {
      for (const [w, token] of tokens.entries()) {
        const p = POISON[(k + w) % POISON.length]!;
        // in the address
        if (r.path.includes(':')) for (const x of [p, POISON[(k + w + 5) % POISON.length]!]) {
          n++;
          await hit(r, r.path.replace(/:[A-Za-z]+(\([^)]*\))?/g, () => enc(x.slice(0, 300))).replace(/\*\w*/g, 'x'), token, {}, `path ${x.slice(0, 30)}`);
        }
        if (r.method === 'GET') {
          for (const [i, one] of [p, POISON[(k + w + 3) % POISON.length]!].entries()) {
            n++;
            await hit(r, `${r.url}?${KEYS.map((key) => `${key}${i ? '[]' : ''}=${enc(one.slice(0, 120))}`).join('&')}`, token, null, `query ${one.slice(0, 30)}`);
          }
        } else {
          for (const [why, body] of [
            ['keys', Object.fromEntries(KEYS.map((key) => [key, p]))],
            ['types', Object.fromEntries(KEYS.map((key, i) => [key, [null, [], {}, -1, true, { $gt: '' }, 1e308][i % 7]]))],
            ['proto', '{"__proto__":{"isGlobalAdmin":true,"role":"ADMIN"},"constructor":{"prototype":{"x":1}},"role":"ADMIN","is_global_admin":1}'],
            ['array', [[[[]]]]],
            ['broken', '{"a":'],
            ['text', '"x"'],
          ] as [string, unknown][]) {
            n++;
            await hit(r, r.url, token, body, `body ${why}`);
          }
        }
      }
    }
    assert.ok(n > 3500, String(n));
    assert.deepEqual([...new Set(bad)], []);
    assert.equal(({} as { isGlobalAdmin?: boolean }).isGlobalAdmin, undefined, 'no prototype was touched');
    assert.ok(Number(((await t.db('users').count({ n: '*' })) as { n: number }[])[0]!.n) >= users, 'the users are all there');
    assert.equal(Number(((await t.db('users').where({ role: 'ADMIN' }).count({ n: '*' })) as { n: number }[])[0]!.n), 1, 'and nobody became an admin');
  });

  test('ATK-02 files that are not what they say: refused; a small file that opens into a huge picture is refused quickly; the server keeps no name and no place of the phone', async () => {
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
    await setSetting(t.db, () => t.cache.delPrefix(''), 'feature_list_photo_enabled', '1');
    await setSetting(t.db, () => t.cache.delPrefix(''), 'feature_list_shopping_enabled', '1');
    const token = (await issueToken(t.app, await createCustomer(t.db))).accessToken;
    const send = async (buf: Buffer, name: string, type: string): Promise<{ s: number; ms: number; text: string }> => {
      await t.db('rate_limits').delete();
      const f = new FormData();
      f.append('photo', new Blob([new Uint8Array(buf)], { type }), name);
      const at = performance.now();
      const r = await fetch(`${t.baseUrl}/v1/list-photos`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: f });
      return { s: r.status, ms: performance.now() - at, text: await r.text() };
    };
    const jpeg = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#fff' } }).withExif({ IFD0: { Artist: 'SECRET-ARTIST' }, IFD3: { GPSLatitude: '25/1 44/1 0/1' } }).jpeg().toBuffer();
    assert.ok(jpeg.includes('SECRET-ARTIST'));
    const ok = await send(jpeg, '../../../../etc/cron.d/x.php', 'image/jpeg');
    assert.equal(ok.s, 201, ok.text);
    assert.ok(!/cron|\.php|etc\//.test(ok.text));
    const url = (JSON.parse(ok.text) as { data: { photoUrl: string } }).data.photoUrl;
    const back = Buffer.from(await (await fetch(url.startsWith('http') ? url.replace(/^https?:\/\/[^/]+/, t.baseUrl) : t.baseUrl + url, { headers: { authorization: `Bearer ${token}` } })).arrayBuffer());
    assert.ok(back.length > 100 && !back.includes('SECRET-ARTIST'), 'the hidden details of the photo are gone');
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><image href="file:///etc/passwd"/></svg>');
    for (const [name, buf] of [['svg', svg], ['html', Buffer.from('<html><script>1</script>')], ['php', Buffer.from('<?php system($_GET[0]);')], ['cut jpeg', jpeg.subarray(0, 60)], ['jpeg head, script body', Buffer.concat([jpeg.subarray(0, 20), Buffer.from('<script>alert(1)</script>')])], ['gif', Buffer.from('GIF89a\x01\x00\x01\x00')], ['empty', Buffer.alloc(0)]] as [string, Buffer][]) {
      const r = await send(buf, 'a.jpg', 'image/jpeg');
      assert.ok(r.s >= 400 && r.s < 500, `${name} ${r.s} ${r.text.slice(0, 120)}`);
    }
    // 20 000 × 20 000 white dots pack into about 50 KB and open into 1.2 GB
    const side = 20_000;
    const chunk = (type: string, data: Buffer): Buffer => {
      const b = Buffer.concat([Buffer.from(type), data]);
      const out = Buffer.alloc(b.length + 8);
      out.writeUInt32BE(data.length, 0);
      b.copy(out, 4);
      out.writeUInt32BE(crc32(b), b.length + 4);
      return out;
    };
    const head = Buffer.alloc(13);
    head.writeUInt32BE(side, 0);
    head.writeUInt32BE(side, 4);
    head[8] = 1; // one bit a dot
    const bomb = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.alloc((side / 8 + 1) * side))), chunk('IEND', Buffer.alloc(0))]);
    assert.ok(bomb.length < 200_000, String(bomb.length));
    const b = await send(bomb, 'a.png', 'image/png');
    assert.ok(b.s >= 400 && b.s < 500, `${b.s}`);
    assert.ok(b.ms < 1500, `${Math.round(b.ms)} ms`);
    // 90 million dots: under the library's own limit of 268 million, over ours
    const big = await sharp({ create: { width: 10_000, height: 9_000, channels: 3, background: '#fff' } }).png().toBuffer();
    const g = await send(big, 'a.png', 'image/png');
    assert.ok(g.s >= 400 && g.s < 500, `90 MP ${g.s}`);
  });

  const connect = (auth: unknown): Promise<Socket | null> =>
    new Promise((done) => {
      const s = io(t.baseUrl, { path: '/socket', transports: ['websocket'], forceNew: true, reconnection: false, auth: auth as Record<string, unknown> });
      const stop = setTimeout(() => done(null), 4000);
      s.on('connect', () => (clearTimeout(stop), done(s)));
      s.on('connect_error', () => (clearTimeout(stop), s.close(), done(null)));
    });
  const gone = (s: Socket, ms: number): Promise<boolean> => new Promise((r) => (s.on('disconnect', () => r(true)), setTimeout(() => r(!s.connected), ms)));

  test('ATK-03 the live connection: no token, a bent one, somebody else’s signature → closed; no room can be asked for; a flood is cut; a disabled or changed person is thrown out', async () => {
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
    const staff = await createStaff(t.db, 'ADMIN', { globalAdmin: true });
    const st = (await issueToken(t.app, staff)).accessToken;
    const cust = await createCustomer(t.db);
    const ct = (await issueToken(t.app, cust)).accessToken;
    const [h, b, sig] = ct.split('.') as [string, string, string];
    const none = Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url');
    const asOwner = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(b, 'base64url').toString()), sub: staff.id, role: 'ADMIN' })).toString('base64url');
    for (const token of [undefined, '', 'x', { $gt: '' }, [ct], `${none}.${b}.`, `${none}.${asOwner}.`, `${h}.${asOwner}.${sig}`, 'a'.repeat(5000)]) assert.equal(await connect({ token }), null, JSON.stringify(token)?.slice(0, 40));

    const c = (await connect({ token: ct }))!;
    const heard: string[] = [];
    c.onAny((e: string) => heard.push(e));
    for (const e of ['join', 'subscribe']) c.emit(e, 'ops:support');
    await wait(100);
    const gw = t.app.get(TrackingGateway);
    gw.emitChat(null, 'chat.message', { secret: 1 });
    gw.emitAlert('ops:orders', 'pool.order.new', { secret: 1 });
    await wait(200);
    assert.deepEqual(heard, [], 'a customer hears nothing of customer care or the orders desk');
    const out = gone(c, 1500);
    c.emit('join', 'ops:delivery');
    assert.equal(await out, true, 'third try: out');

    const f = (await connect({ token: ct }))!;
    const cut = gone(f, 3000);
    for (let i = 0; i < 2000; i++) f.emit('client.ping');
    assert.equal(await cut, true, 'a flood of allowed messages');
    const big = (await connect({ token: ct }))!;
    const cut2 = gone(big, 3000);
    big.emit('client.ping', 'x'.repeat(100_000));
    assert.equal(await cut2, true, 'one huge message');

    // the owner disables somebody (or takes his rights away): his open page must stop hearing the shop at once
    const s = (await connect({ token: st }))!;
    const other = (await connect({ token: ct }))!;
    await t.db('auth_sessions').where({ user_id: staff.id }).update({ revoked_at: t.db.fn.now() });
    t.app.get(IdentityService).invalidate(staff.id);
    t.cache.delPrefix('');
    const thrown = gone(s, 4000);
    await (gw as unknown as { recheck: () => Promise<number> }).recheck();
    assert.equal(await thrown, true, 'logged out everywhere → the live connection too');
    assert.equal(other.connected, true, 'the others stay');
    await t.db('users').where({ id: cust.id }).update({ role: 'DELIVERY_BOY' });
    t.cache.delPrefix('');
    const again = gone(other, 4000);
    await (gw as unknown as { recheck: () => Promise<number> }).recheck();
    assert.equal(await again, true, 'a new role → he must come in again, into the right rooms');
  });

  test('ATK-04 guessing: wrong codes are stopped after a few; the login never says who exists', async () => {
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
    const cust = await createCustomer(t.db);
    const known = cust.phone.slice(2);
    const say = async (phone: string): Promise<string> => {
      const r = await post(t, '/auth/otp/send', { body: { phone } });
      return `${r.status} ${JSON.stringify(Object.keys((r.body.data ?? {}) as object).sort())}`;
    };
    assert.equal(await say(known), await say(`${known.slice(0, 9)}${(Number(known[9]) + 1) % 10}`), 'the same words for a number that exists and one that does not');
    await t.db('rate_limits').delete();
    const seen: number[] = [];
    for (let i = 0; i < 8; i++) seen.push((await post(t, '/auth/otp/verify', { body: { phone: known, otp: String(100000 + i), platform: 'WEB' } })).status);
    assert.ok(seen.every((s) => s >= 400 && s < 500) && seen.includes(429), seen.join());
  });
});
