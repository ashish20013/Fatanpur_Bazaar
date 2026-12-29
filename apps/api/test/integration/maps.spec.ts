import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import type { LiveRoute, MapAdminStatus, MapOpen, RideQuote, RideView } from '@fb/shared-types';
import { get, post, put, type TestApp, createTestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { MapsWatch } from '../../src/modules/maps/maps.module';
import { STORE_CENTER, createCustomer, createStaff, createVillage, issueToken, setSetting } from '../helpers/fixtures';

/**
 * C253 — Google first, our own setup second, never both. The counter is the real one (infra/shared/georoute/switch.mjs)
 * with a tiny free share; Google is a stand-in that answers as Google does.
 */
describe('maps: Google first, OSM second (C253)', () => {
  let t: TestApp;
  let counter: http.Server;
  let counterUrl = '';
  let google: http.Server;
  let sw: { free: Record<string, number>; db: { exec(s: string): void } };
  let say: number | 'none' = 200;
  let asked: { headers: http.IncomingHttpHeaders; body: Record<string, unknown> }[] = [];
  const LINE: [number, number][] = [[81.954, 25.742], [81.96, 25.77], [81.954, 25.792]];
  const G = { 'x-map': 'google' };

  before(async () => {
    google = http.createServer((req, res) => {
      let text = '';
      req.on('data', (c) => (text += c));
      req.on('end', () => {
        asked.push({ headers: req.headers, body: JSON.parse(text) });
        res.writeHead(say === 'none' ? 200 : say, { 'content-type': 'application/json' });
        res.end(say === 'none' ? '{}' : say === 200 ? JSON.stringify({ routes: [{ distanceMeters: 7001, duration: '612s', polyline: { geoJsonLinestring: { type: 'LineString', coordinates: LINE } } }] }) : '{"error":{}}');
      });
    });
    google.listen(0, '127.0.0.1');
    await once(google, 'listening');
    process.env.GOOGLE_ROUTES_URL = `http://127.0.0.1:${(google.address() as AddressInfo).port}`;
    // a plain import() would be turned into require() by the compiler
    const load = new Function('p', 'return import(p)') as (p: string) => Promise<{ Switch: new (db: string, o: unknown) => typeof sw; serve(s: typeof sw, port: number, host: string): http.Server }>;
    const m = await load(new URL(`file://${process.cwd()}/../../infra/shared/georoute/switch.mjs`).href);
    // the 1st of a month, so nothing is counted as "used before we began"
    sw = new m.Switch(':memory:', { free: { web_map: 10, routes: 10 }, now: () => Date.parse('2027-01-01T12:00:00Z') });
    counter = m.serve(sw, 0, '127.0.0.1');
    await once(counter, 'listening');
    counterUrl = `http://127.0.0.1:${(counter.address() as AddressInfo).port}`;
    t = await createTestApp();
  });
  after(async () => {
    delete process.env.GOOGLE_ROUTES_URL;
    await t.close();
    counter.close();
    google.close();
  });
  const set = (k: string, v: string): Promise<void> => setSetting(t.db, () => t.cache.delPrefix(''), k, v);
  let owner = '';
  beforeEach(async () => {
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
    sw.db.exec('DELETE FROM used; DELETE FROM stops; DELETE FROM prefs');
    say = 200;
    asked = [];
    owner = (await issueToken(t.app, await createStaff(t.db, 'ADMIN', { globalAdmin: true }))).accessToken;
    // the owner types everything into the panel; the server's key goes through the real save, so it is stored sealed
    const saved = await put(t, '/admin/settings', { token: owner, body: { confirm: true, changes: { google_maps_web_key: 'W'.repeat(39), google_maps_android_key: 'A'.repeat(39), google_maps_server_key: 'S'.repeat(39), map_switch_url: counterUrl } } });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    await post(t, '/admin/maps/resume', { token: owner });
  });
  const status = async (): Promise<MapAdminStatus> => (await get<MapAdminStatus>(t, '/admin/maps', { token: owner })).body.data!;
  const mode = async (): Promise<string> => (await get<{ mode: string }>(t, '/maps/state')).body.data!.mode;
  const open = async (): Promise<MapOpen> => (await post<MapOpen>(t, '/maps/open')).body.data!;

  async function trip(): Promise<{ cus: string; rider: string; other: string; body: Record<string, unknown>; riderId: number }> {
    await set('feature_rides_enabled', '1');
    await set('ride_bike_enabled', '1');
    const v = await createVillage(t.db);
    const c = await createCustomer(t.db);
    await t.db('wallets').where({ user_id: c.id }).update({ balance: '1000.00' });
    const r = await createStaff(t.db, 'DELIVERY_BOY');
    const [cus, rider, other] = await Promise.all([c, r, await createCustomer(t.db)].map(async (u) => (await issueToken(t.app, u)).accessToken));
    return { cus: cus!, rider: rider!, other: other!, riderId: r.id, body: { kind: 'BIKE', pickup: { lat: STORE_CENTER.lat, lng: STORE_CENTER.lng, label: 'मेरा घर, फतनपुर', villageId: v.id }, drop: { lat: STORE_CENTER.lat + 0.05, lng: STORE_CENTER.lng, label: 'रानीगंज बाज़ार' } } };
  }

  test('GM-01 Google only with every key, AUTO and an answering counter; each doubt means OSM and gives no key away', async () => {
    assert.deepEqual(await open(), { mode: 'GOOGLE', key: 'W'.repeat(39) });
    const s = await status();
    assert.deepEqual([s.mode, s.reason, s.switchOk, s.usage[0]!.month, s.usage[0]!.mine, s.usage[0]!.monthLimit], ['GOOGLE', null, true, 1, 1, 9]);
    for (const [k, v, why] of [['map_mode', 'OSM', 'OFF'], ['google_maps_android_key', '', 'KEYS'], ['google_maps_server_key', '', 'KEYS'], ['map_switch_url', 'http://127.0.0.1:9', 'SWITCH']] as const) {
      const old = (await t.db('settings').where({ key: k }).first('value')) as { value: string };
      await set(k, v);
      assert.equal((await status()).reason, why, k);
      assert.deepEqual(await open(), { mode: 'OSM' }, k);
      await set(k, old.value);
    }
    assert.equal((await status()).usage[0]!.month, 1, 'a refused map is not counted');
  });

  test('GM-02 at 90 % everything moves at once: picture, road, every screen; nothing asks Google afterwards', async () => {
    for (let i = 0; i < 9; i++) assert.equal((await open()).mode, 'GOOGLE', `map ${i}`);
    assert.deepEqual(await open(), { mode: 'OSM' });
    assert.equal(await mode(), 'OSM');
    const s = await status();
    assert.deepEqual([s.reason, s.usage[0]!.month, Boolean(s.until)], ['MONTH', 9, true]);
    const x = await trip();
    assert.equal((await post<RideQuote>(t, '/rides/quote', { body: x.body, headers: G })).body.data!.distanceKind, 'STRAIGHT');
    assert.equal(asked.length, 0, 'the road rests too, though only the maps were used up');
  });

  test('GM-03 the road is Google\'s only for a screen that shows Google\'s map; basic data only, exact points', async () => {
    const x = await trip();
    const own = (await post<RideQuote>(t, '/rides/quote', { body: x.body })).body.data!;
    assert.deepEqual([own.distanceKind, asked.length], ['STRAIGHT', 0]);
    const q = (await post<RideQuote>(t, '/rides/quote', { body: x.body, headers: G })).body.data!;
    assert.deepEqual([q.distanceKind, q.distanceM], ['ROAD', 7001]);
    assert.equal(asked[0]!.headers['x-goog-fieldmask'], 'routes.distanceMeters,routes.duration,routes.polyline.geoJsonLinestring');
    assert.equal(asked[0]!.headers['x-goog-api-key'], 'S'.repeat(39));
    assert.deepEqual([asked[0]!.body.travelMode, asked[0]!.body.routingPreference], ['DRIVE', 'TRAFFIC_UNAWARE']);
    assert.deepEqual(asked[0]!.body.origin, { location: { latLng: { latitude: STORE_CENTER.lat, longitude: STORE_CENTER.lng } } });
    say = 'none';
    assert.equal((await post<RideQuote>(t, '/rides/quote', { body: x.body, headers: G })).body.data!.distanceKind, 'STRAIGHT', 'no road is invented');
    assert.equal(await mode(), 'GOOGLE', 'no road between two points is no fault');
  });

  test('GM-04 one question for the whole booking: the fare stays though the map changed, and Google\'s distance is not kept', async () => {
    const x = await trip();
    const q = (await post<RideQuote>(t, '/rides/quote', { body: x.body, headers: G })).body.data!;
    await post(t, '/rides/quote', { body: { ...x.body, routeToken: q.routeToken }, headers: G });
    assert.equal(asked.length, 1);
    await set('map_mode', 'OSM');
    const book = { ...x.body, payMethod: 'WALLET', quotedFare: q.fare, routeToken: q.routeToken };
    // another trip, or a changed note, does not get this distance
    const far = { ...book, drop: { ...(x.body.drop as object), lat: STORE_CENTER.lat + 0.09 } };
    assert.equal((await post(t, '/rides', { token: x.cus, body: far })).status, 409);
    assert.equal((await post(t, '/rides', { token: x.cus, body: { ...book, routeToken: `${q.routeToken}x` } })).status, 409);
    const v = (await post<RideView>(t, '/rides', { token: x.cus, body: book })).body.data!;
    assert.equal(v.fare, q.fare);
    const row = (await t.db('rides').where({ ride_number: v.rideNumber }).first()) as Record<string, unknown>;
    assert.deepEqual([row.distance_kind, row.distance_m], ['STRAIGHT', Math.round(q.straightM * 1.3)]);
    assert.ok(!JSON.stringify(row).includes('7001'));
  });

  test('GM-05 the live road: rider to the pickup, then to the drop, for the two of them only', async () => {
    const x = await trip();
    const q = (await post<RideQuote>(t, '/rides/quote', { body: x.body })).body.data!;
    const no = (await post<RideView>(t, '/rides', { token: x.cus, body: { ...x.body, payMethod: 'WALLET', quotedFare: q.fare } })).body.data!.rideNumber;
    const live = (token: string, at?: { lat: number; lng: number }): ReturnType<typeof post<LiveRoute | null>> => post<LiveRoute | null>(t, '/maps/live', { token, headers: G, body: { kind: 'RIDE', no, ...(at ? { at } : {}) } });
    assert.equal((await live(x.cus)).body.data, null, 'nobody is coming yet');
    await t.db('rides').where({ ride_number: no }).update({ rider_id: x.riderId, status: 'ACCEPTED', last_lat: '25.7512345', last_lng: '81.9612345', last_at: t.db.fn.now() });
    const a = (await live(x.cus)).body.data!;
    assert.deepEqual([a.to, a.route.kind, a.route.by, a.route.durationS], ['PICKUP', 'ROAD', 'GOOGLE', 612]);
    assert.deepEqual(asked.at(-1)!.body.origin, { location: { latLng: { latitude: 25.7512345, longitude: 81.9612345 } } });
    await live(x.cus, { lat: 26, lng: 82 });
    assert.deepEqual(asked.at(-1)!.body.origin, { location: { latLng: { latitude: 25.7512345, longitude: 81.9612345 } } }, 'only the rider may say where the rider is');
    await live(x.rider, { lat: 25.76, lng: 81.96 });
    assert.deepEqual(asked.at(-1)!.body.origin, { location: { latLng: { latitude: 25.76, longitude: 81.96 } } });
    assert.equal((await live(x.other)).status, 404);
    await t.db('rides').where({ ride_number: no }).update({ status: 'STARTED' });
    assert.equal((await live(x.cus)).body.data!.to, 'DROP');
    await t.db('rides').where({ ride_number: no }).update({ last_at: new Date(Date.now() - 600_000) });
    assert.equal((await live(x.cus)).body.data, null, 'an old position is not a live one');
    await t.db('rides').where({ ride_number: no }).update({ status: 'COMPLETED' });
    assert.equal((await live(x.rider, { lat: 25.76, lng: 81.96 })).body.data, null);
  });

  test('GM-06 Google refuses: key → OSM for a while and the owner is told once; quota → OSM; a hiccup is asked again', async () => {
    const x = await trip();
    const quote = async (): Promise<string> => (await post<RideQuote>(t, '/rides/quote', { body: x.body, headers: G })).body.data!.distanceKind;
    for (const [code, why, tries] of [[403, 'GOOGLE_DENIED', 1], [429, 'GOOGLE_QUOTA', 1], [503, 'GOOGLE_DOWN', 2]] as const) {
      sw.db.exec('DELETE FROM stops; DELETE FROM used');
      await post(t, '/admin/maps/resume', { token: owner });
      say = code;
      asked = [];
      assert.equal(await quote(), 'STRAIGHT', why);
      assert.equal(asked.length, tries, why);
      assert.equal((await status()).reason, why);
      assert.equal(await quote(), 'STRAIGHT');
      assert.equal(asked.length, tries, 'not asked again while it rests');
    }
    const w = t.app.get(MapsWatch);
    await w.watch();
    await w.watch();
    assert.equal((await t.db('notifications').where({ type: 'maps.alert' })).length, 1);
  });

  test('GM-07 a stranger cannot switch the map off; only the owner has the controls', async () => {
    await post(t, '/maps/fail', { body: { what: 'KEY' } });
    await post(t, '/maps/fail', { body: { what: 'KEY' } });
    assert.equal(await mode(), 'GOOGLE');
    assert.equal((await t.db('notifications').where({ type: 'maps.alert' })).length, 1);
    const cus = (await issueToken(t.app, await createCustomer(t.db))).accessToken;
    for (const p of ['test', 'resume', 'raise']) assert.equal((await post(t, `/admin/maps/${p}`, { token: cus, body: { sku: 'routes', used: 5 } })).status, 403, p);
    assert.equal((await get(t, '/admin/maps', { token: cus })).status, 403);
    assert.deepEqual((await post<{ ok: boolean; m: number }>(t, '/admin/maps/test', { token: owner })).body.data, { ok: true, m: 7001, why: null });
    assert.equal((await post<MapAdminStatus>(t, '/admin/maps/raise', { token: owner, body: { sku: 'routes', used: 9 } })).body.data!.reason, 'MONTH');
    const text = JSON.stringify([(await get(t, '/admin/settings', { token: owner })).body, (await get(t, '/content/settings')).body, await status()]);
    assert.ok(!text.includes('S'.repeat(39)), 'the server key never comes back');
  });

  test('GM-08 80 % of the share: the owner hears about it before anything changes', async () => {
    for (let i = 0; i < 8; i++) await open();
    await t.app.get(MapsWatch).watch();
    await t.app.get(MapsWatch).watch();
    const n = (await t.db('notifications').where({ type: 'maps.alert' })) as { title: string }[];
    assert.deepEqual([n.length, await mode()], [1, 'GOOGLE']);
    assert.match(n[0]!.title, /80%/);
  });
});
