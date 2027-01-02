// node --test infra/shared/georoute/switch.test.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { Switch, dayEnd, monthEnd, serve } from './switch.mjs';

const dir = mkdtempSync(join(tmpdir(), 'switch-'));
after(() => rmSync(dir, { recursive: true, force: true }));
let n = 0;
/** 1 January 2027, 10:00 in California, unless said otherwise */
const make = (at = Date.parse('2027-01-01T18:00:00Z'), free = { web_map: 100, routes: 100 }, path = join(dir, `${n++}.db`)) => {
  const clock = { t: at };
  return { clock, path, sw: new Switch(path, { now: () => clock.t, free }) };
};
const A = { project: 'fatanpur', sku: 'web_map', day: 2000 };
const many = (sw, k, q = A) => Array.from({ length: k }, () => sw.take(q)).filter((x) => x.ok).length;

test('Google\'s day and month end at midnight in California, winter and summer', () => {
  assert.equal(new Date(dayEnd(Date.parse('2027-01-10T12:00:00Z'))).toISOString().slice(0, 16), '2027-01-11T08:00');
  assert.equal(new Date(dayEnd(Date.parse('2027-07-10T12:00:00Z'))).toISOString().slice(0, 16), '2027-07-11T07:00');
  assert.equal(new Date(monthEnd(Date.parse('2027-02-10T12:00:00Z'))).toISOString().slice(0, 16), '2027-03-01T08:00');
  // 1 March in India is still February for Google
  assert.equal(new Date(monthEnd(Date.parse('2027-02-28T20:00:00Z'))).toISOString().slice(0, 16), '2027-03-01T08:00');
});

test('90 % of the month and not one more, then OSM for every project and every service until the month ends', () => {
  const { sw, clock } = make();
  assert.equal(many(sw, 500), 90);
  assert.deepEqual(sw.take({ project: 'badshahpur', sku: 'routes' }), { ok: false, mode: 'OSM', reason: 'MONTH', until: monthEnd(clock.t) });
  assert.equal(sw.state('badshahpur').mode, 'OSM');
  clock.t = monthEnd(clock.t) + 1000;
  assert.equal(sw.state('fatanpur').mode, 'GOOGLE');
  assert.equal(many(sw, 500), 90);
});

test('the share is counted over all projects together', () => {
  const { sw } = make();
  assert.equal(many(sw, 50), 50);
  assert.equal(many(sw, 500, { ...A, project: 'badshahpur' }), 40);
});

test('the day has its own edge; next day Google comes back', () => {
  const { sw, clock } = make(undefined, { web_map: 70_000, routes: 70_000 });
  assert.equal(many(sw, 3000, { ...A, day: 1800 }), 1800);
  assert.equal(sw.state('fatanpur').reason, 'DAY');
  clock.t = dayEnd(clock.t) + 1000;
  assert.equal(sw.take(A).ok, true);
});

test('a whole month at full speed stays inside the free share', () => {
  const { sw, clock } = make(undefined, { web_map: 70_000, routes: 70_000 });
  const end = monthEnd(clock.t);
  let given = 0;
  while (clock.t < end) {
    given += many(sw, 2100, { ...A, day: 999_999, percent: 100 }); // a panel asking for more than is allowed
    clock.t = dayEnd(clock.t) + 1000;
  }
  assert.ok(given <= 63_000, String(given));
});

test('a panel can lower the limit for all, never raise it', () => {
  const { sw } = make();
  sw.take({ ...A, percent: 50 });
  assert.equal(many(sw, 500, { ...A, project: 'other', percent: 100 }), 49);
});

test('a restart forgets nothing', () => {
  const a = make();
  many(a.sw, 70);
  a.sw.db.close();
  const b = make(a.clock.t, { web_map: 100, routes: 100 }, a.path);
  assert.equal(many(b.sw, 500), 20);
});

test('a clock set back does not open the old share again', () => {
  const { sw, clock } = make(Date.parse('2027-02-10T18:00:00Z'));
  const left = many(sw, 500);
  assert.ok(left > 0);
  sw.db.exec('DELETE FROM stops');
  clock.t = Date.parse('2027-01-31T18:00:00Z');
  assert.equal(many(sw, 500), 0);
});

test('started in the middle of a month: the days gone by count as used', () => {
  const { sw } = make(Date.parse('2027-01-17T18:00:00Z'));
  assert.equal(many(sw, 500), 90 - Math.ceil((100 * 16) / 31));
});

test('Google says no: quota stops all for the day, a wrong key only that project for half an hour', () => {
  const { sw, clock } = make();
  sw.fail({ ...A, kind: 'DENIED' });
  assert.equal(sw.take(A).reason, 'GOOGLE_DENIED');
  assert.equal(sw.take({ ...A, project: 'other' }).ok, true);
  sw.resume(A);
  assert.equal(sw.take(A).ok, true);
  sw.fail({ ...A, kind: 'QUOTA' });
  assert.equal(sw.take({ ...A, project: 'other' }).reason, 'GOOGLE_QUOTA');
  sw.resume(A);
  assert.equal(sw.take(A).ok, false, 'resume does not lift what Google itself has closed');
  clock.t = dayEnd(clock.t) + 1000;
  assert.equal(sw.take(A).ok, true);
});

test('Google\'s console shows more than we counted: it can only go up', () => {
  const { sw } = make();
  many(sw, 10);
  assert.equal(sw.raise({ ...A, used: 60 }).month, 60);
  assert.equal(sw.raise({ ...A, used: 5 }).month, 60);
  assert.equal(many(sw, 500), 30);
});

test('over HTTP: many at once are counted exactly, nonsense is refused', async () => {
  const { sw } = make();
  const server = serve(sw, 0, '127.0.0.1');
  await new Promise((r) => server.on('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (path, body) => fetch(base + path, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) });
  const got = await Promise.all(Array.from({ length: 200 }, () => post('/v1/take', A).then((r) => r.json())));
  assert.equal(got.filter((x) => x.ok).length, 90);
  for (const [path, body] of [['/v1/take', { ...A, sku: 'x' }], ['/v1/take', { ...A, sku: '__proto__' }], ['/v1/take', { ...A, project: '*' }], ['/v1/raise', { ...A, used: -5 }], ['/v1/fail', { ...A, kind: 'X' }], ['/nope', A]]) {
    const r = await post(path, body);
    assert.equal(r.status, 400, path);
    assert.equal((await r.json()).mode, 'OSM');
  }
  assert.equal((await post('/v1/take', '{')).status, 500);
  assert.equal((await fetch(`${base}/health`)).status, 200);
  const s = await (await fetch(`${base}/v1/state?project=fatanpur`)).json();
  assert.deepEqual([s.mode, s.usage[0].month, s.usage[0].mine], ['OSM', 90, 90]);
  server.close();
});
