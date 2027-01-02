import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { get, idemKey, patch, post, put, type TestApp, createTestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { STORE_CENTER, createCategory, createCustomer, createProduct, createStaff, createVillage, issueToken, uniquePhone } from '../helpers/fixtures';

interface Fix {
  usable: boolean;
  fixId?: number;
  reason?: string;
  accuracyM?: number | null;
}
interface Addr {
  id: number;
  lat: number | null;
  lng: number | null;
  pinSource: string | null;
  pinConfirmedAt: string | null;
  mapsUrl: string | null;
}

/** v2 P2.5b — A52 location system (MASTER §11.15), end to end through the API and the DB. */
describe('location system (A52 / §11)', () => {
  let t: TestApp;
  before(async () => {
    t = await createTestApp();
  });
  after(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
    await t.db('location_fixes').delete();
    await t.db('approach_points').delete();
    await t.db('order_location_snapshots').delete();
  });

  async function customer() {
    const c = await createCustomer(t.db, { phoneVerified: true });
    const { accessToken } = await issueToken(t.app, c);
    const village = await createVillage(t.db, { isActive: true, distanceKm: 1 });
    return { c, token: accessToken, village };
  }
  const fix = (token: string, b: Record<string, unknown>) =>
    post<Fix>(t, '/location/fixes', { token, body: { platform: 'WEB', capturedAt: Date.now() - 2000, ...b } });
  const address = (token: string, villageId: number, extra: Record<string, unknown>) =>
    post<Addr>(t, '/users/me/addresses', {
      token,
      body: { receiverName: 'Ram', phone: uniquePhone(), line1: 'Ward 4, near temple', villageId, guardianName: 'Shyam', ...extra },
    });

  test('LOC-01 DEVICE_FIX: good reading kept; >500 m, stale, future, outside India and swapped never kept', async () => {
    const s = await customer();
    const good = (await fix(s.token, { lat: 25.7421234, lng: 81.9541234, accuracyM: 18 })).body.data as Fix;
    assert.equal(good.usable, true);
    const row = await t.db('location_fixes').where({ id: good.fixId }).first();
    assert.equal(String(row.lat), '25.7421234', 'stored exactly, no rounding');
    assert.equal(row.accuracy_m, 18);
    assert.deepEqual((await fix(s.token, { lat: 25.742, lng: 81.954, accuracyM: 800 })).body.data, { usable: false, reason: 'TOO_INACCURATE', accuracyM: 800 });
    assert.equal(((await fix(s.token, { lat: 25.742, lng: 81.954, accuracyM: 10, capturedAt: Date.now() - 600_000 })).body.data as Fix).reason, 'STALE');
    assert.equal(((await fix(s.token, { lat: 25.742, lng: 81.954, accuracyM: 10, capturedAt: Date.now() + 600_000 })).body.data as Fix).reason, 'INVALID');
    assert.equal(((await fix(s.token, { lat: 27.717, lng: 85.324, accuracyM: 10 })).body.data as Fix).reason, 'OUTSIDE_INDIA');
    assert.equal(((await fix(s.token, { lat: 81.954, lng: 25.742, accuracyM: 10 })).body.data as Fix).reason, 'INVALID');
    const [{ n }] = (await t.db('location_fixes').count({ n: '*' })) as { n: number }[];
    assert.equal(Number(n), 1, 'only the usable reading is stored');
    assert.equal((await post(t, '/location/fixes', { body: { lat: 25.742, lng: 81.954, accuracyM: 5, capturedAt: Date.now(), platform: 'WEB' } })).status, 401);
  });

  test('LOC-02 pin source is decided by the server: unmoved GPS → GPS_CONFIRMED, moved → MAP_PIN (no accuracy), exact persistence', async () => {
    const s = await customer();
    const f = (await fix(s.token, { lat: 25.7421234, lng: 81.9541234, accuracyM: 18 })).body.data as Fix;
    const a1 = await address(s.token, s.village.id, { pin: { lat: 25.7421234, lng: 81.9541234, deviceFixId: f.fixId } });
    assert.equal(a1.status, 201, JSON.stringify(a1.body));
    const v1 = a1.body.data as Addr;
    assert.equal(v1.pinSource, 'GPS_CONFIRMED');
    assert.ok(v1.pinConfirmedAt);
    let row = await t.db('addresses').where({ id: v1.id }).first();
    assert.equal(row.gps_accuracy_m, 18);
    assert.equal(row.device_fix_id, f.fixId);
    // the API carries exactly the DB value (7 dp), the map link too
    assert.equal(String(row.latitude), '25.7421234');
    assert.equal(String(v1.lat), String(row.latitude));
    assert.equal(v1.mapsUrl, 'https://www.google.com/maps/search/?api=1&query=25.7421234,81.9541234');
    // editing other fields re-sends the same pin → keeps GPS_CONFIRMED and its accuracy
    const edit = await put<Addr>(t, `/users/me/addresses/${v1.id}`, { token: s.token, body: { receiverName: 'Ram Lal', phone: uniquePhone(), line1: 'Ward 5', villageId: s.village.id, guardianName: 'Shyam', pin: { lat: 25.7421234, lng: 81.9541234 } } });
    assert.equal((edit.body.data as Addr).pinSource, 'GPS_CONFIRMED');
    assert.equal((await t.db('addresses').where({ id: v1.id }).first()).gps_accuracy_m, 18);
    // dragged 30 m away from the GPS suggestion → a hand-placed pin, never "accurate to 18 m"
    const a2 = (await address(s.token, s.village.id, { pin: { lat: 25.7423999, lng: 81.9543001, deviceFixId: f.fixId } })).body.data as Addr;
    assert.equal(a2.pinSource, 'MAP_PIN');
    row = await t.db('addresses').where({ id: a2.id }).first();
    assert.equal(row.gps_accuracy_m, null);
    assert.equal(String(row.longitude), '81.9543001');
    // someone else's reading is never linked
    const other = await customer();
    const theirs = (await fix(other.token, { lat: 25.7421, lng: 81.9541, accuracyM: 9 })).body.data as Fix;
    const a3 = (await address(s.token, s.village.id, { pin: { lat: 25.7421, lng: 81.9541, deviceFixId: theirs.fixId } })).body.data as Addr;
    assert.equal(a3.pinSource, 'MAP_PIN');
    assert.equal((await t.db('addresses').where({ id: a3.id }).first()).device_fix_id, null);
  });

  test('LOC-02b C247 checkout moves only the spot: the rest of the address stays, nobody else’s address moves', async () => {
    const [s, other] = [await customer(), await customer()];
    const a = (await address(s.token, s.village.id, { pin: { lat: 25.7421234, lng: 81.9541234 }, directions: 'मंदिर के पीछे वाली गली', deliveryNote: 'घंटी बजाएँ' })).body.data as Addr;
    const before = await t.db('addresses as a').join('address_extras as x', 'x.address_id', 'a.id').where('a.id', a.id).first('a.receiver_name', 'a.phone', 'a.line1', 'a.village_id', 'a.is_default', 'x.directions', 'x.delivery_note', 'x.guardian_name');
    const move = (token: string, pin: unknown) => put<Addr>(t, `/users/me/addresses/${a.id}/pin`, { token, body: pin });
    const r = await move(s.token, { lat: 25.7424321, lng: 81.9547654 });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const row = await t.db('addresses').where({ id: a.id }).first();
    assert.deepEqual([String(row.latitude), String(row.longitude), row.pin_source], ['25.7424321', '81.9547654', 'MAP_PIN']);
    assert.deepEqual(await t.db('addresses as a').join('address_extras as x', 'x.address_id', 'a.id').where('a.id', a.id).first('a.receiver_name', 'a.phone', 'a.line1', 'a.village_id', 'a.is_default', 'x.directions', 'x.delivery_note', 'x.guardian_name'), before);
    assert.equal((await move(other.token, { lat: 25.7424321, lng: 81.9547654 })).status, 404);
    assert.equal((await move(s.token, { lat: 81.95, lng: 25.74 })).status, 400, 'swapped');
  });

  test('LOC-03 server validation: outside India / swapped / not finite rejected with the field', async () => {
    const s = await customer();
    for (const pin of [{ lat: 27.717, lng: 85.324 }, { lat: 81.954, lng: 25.742 }, { lat: 51.5, lng: -0.12 }]) {
      const r = await address(s.token, s.village.id, { pin });
      assert.equal(r.status, 400, JSON.stringify(pin));
      assert.equal((r.body as { error?: { field?: string } }).error?.field, 'pin');
    }
    // India but outside every zone, active village chosen → saved (village-first, A8) — never silently moved
    const far = (await address(s.token, s.village.id, { pin: { lat: 25.9, lng: 82.2 } })).body.data as Addr;
    assert.equal(String((await t.db('addresses').where({ id: far.id }).first()).latitude), '25.9000000');
  });

  test('LOC-04 older app builds keep working (C69): LEGACY, a hand pin never gets an accuracy (C70)', async () => {
    const s = await customer();
    const g = (await address(s.token, s.village.id, { lat: 25.7425, lng: 81.9545, accuracyM: 30, locationMethod: 'GPS' })).body.data as Addr;
    assert.equal(g.pinSource, 'LEGACY');
    assert.equal((await t.db('addresses').where({ id: g.id }).first()).gps_accuracy_m, 30);
    const m = (await address(s.token, s.village.id, { lat: 25.7426, lng: 81.9546, locationMethod: 'MAP_PIN' })).body.data as Addr;
    assert.equal(m.pinSource, 'LEGACY');
    assert.equal((await t.db('addresses').where({ id: m.id }).first()).gps_accuracy_m, null, 'was 0 before P2.5b');
    const weak = (await address(s.token, s.village.id, { lat: 25.7426, lng: 81.9546, accuracyM: 900, locationMethod: 'GPS', directions: 'मंदिर के पीछे वाली गली में तीसरा घर' })).body.data as Addr;
    assert.equal(weak.lat, null, '>500 m GPS is ignored entirely');
  });

  test('LOC-05 order: "deliver here" false blocks; snapshot written once and never follows an address edit', async () => {
    const s = await customer();
    const cat = await createCategory(t.db);
    const p = await createProduct(t.db, cat.id, { price: '100.00', mrp: '100.00', stockQty: 20 });
    const a = (await address(s.token, s.village.id, { pin: { lat: 25.7421234, lng: 81.9541234 } })).body.data as Addr;
    const order = (confirm: boolean | undefined) =>
      post<{ orderNumber: string; orderId?: number; id?: number }>(t, '/orders', {
        token: s.token,
        idempotencyKey: idemKey(),
        body: { addressId: a.id, items: [{ productId: p.id, quantity: 1 }], paymentMethod: 'COD', ...(confirm === undefined ? {} : { locationConfirmed: confirm }) },
      });
    const no = await order(false);
    assert.equal(no.status, 422);
    const ok = await order(true);
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    const o = await t.db('orders').where({ customer_id: s.c.id }).orderBy('id', 'desc').first('id');
    let snap = await t.db('order_location_snapshots').where({ order_id: o.id }).first();
    assert.equal(snap.confirmed_for_order, 1);
    assert.equal(String(snap.pin_lat), '25.7421234');
    assert.equal(snap.pin_source, 'MAP_PIN');
    assert.equal(String(snap.pickup_lat), String((await t.db('settings').where({ key: 'center_lat' }).first()).value));
    // the customer moves their saved pin → the placed order keeps its own
    const moved = await put(t, `/users/me/addresses/${a.id}`, {
      token: s.token,
      body: { receiverName: 'Ram', phone: uniquePhone(), line1: 'Ward 4', villageId: s.village.id, guardianName: 'Shyam', pin: { lat: 25.75, lng: 81.96 } },
    });
    assert.equal(moved.status, 200, JSON.stringify(moved.body));
    assert.equal(String((await t.db('addresses').where({ id: a.id }).first()).latitude), '25.7500000');
    snap = await t.db('order_location_snapshots').where({ order_id: o.id }).first();
    assert.equal(String(snap.pin_lat), '25.7421234', 'snapshot unchanged');
    const shipped = await t.db('orders').where({ id: o.id }).first('ship_lat');
    assert.equal(String(shipped.ship_lat), '25.7421234');
    // an older app that sends nothing still orders; recorded as not confirmed
    const legacy = await order(undefined);
    assert.equal(legacy.status, 201);
    const o2 = await t.db('orders').where({ customer_id: s.c.id }).orderBy('id', 'desc').first('id');
    assert.equal((await t.db('order_location_snapshots').where({ order_id: o2.id }).first()).confirmed_for_order, 0);
  });

  test('LOC-06 zone save: open ring rejected with where; MultiPolygon with a hole stored as sent', async () => {
    const owner = await createStaff(t.db, 'ADMIN', { globalAdmin: true });
    const { accessToken } = await issueToken(t.app, owner);
    const zone = await t.db('service_zones').first('id');
    const sq = (dx: number, size: number) => {
      const [x, y] = [STORE_CENTER.lng + dx, STORE_CENTER.lat];
      return [[x - size, y - size], [x + size, y - size], [x + size, y + size], [x - size, y + size], [x - size, y - size]];
    };
    const base = { name: 'Main', mode: 'POLYGON', centerLat: STORE_CENTER.lat, centerLng: STORE_CENTER.lng, deliveryFee: '0.00', minOrder: '0.00', etaMinutes: 45, priority: 1, confirm: true };
    const open = await put(t, `/admin/service-area/zones/${zone.id}`, { token: accessToken, body: { ...base, polygon: { type: 'Polygon', coordinates: [sq(0, 0.05).slice(0, -1)] } } });
    assert.equal(open.status, 422);
    assert.equal((open.body as { error?: { data?: { code?: string; where?: { ring?: number } } } }).error?.data?.code, 'OPEN_RING');
    const hole = sq(0.02, 0.005).reverse();
    const geometry = { type: 'MultiPolygon', coordinates: [[sq(0, 0.05), hole], [sq(0.2, 0.02)]] };
    const okR = await put(t, `/admin/service-area/zones/${zone.id}`, { token: accessToken, body: { ...base, polygon: geometry } });
    assert.equal(okR.status, 200, JSON.stringify(okR.body));
    const raw = (await t.db('service_zones').where({ id: zone.id }).first('polygon_geojson')).polygon_geojson as unknown;
    const saved = typeof raw === 'string' ? JSON.parse(raw) : raw;
    assert.deepEqual(saved, geometry, 'never re-ordered, closed or simplified');
  });

  test('LOC-07 store pickup pin: admin confirms on the map, audited, distances recomputed; outside zones refused; customer 403', async () => {
    const owner = await createStaff(t.db, 'ADMIN', { globalAdmin: true });
    const { accessToken } = await issueToken(t.app, owner);
    const v = await createVillage(t.db, { isActive: true, lat: 25.76, lng: 81.96, distanceKm: 99 });
    const r = await put(t, '/admin/store-location', { token: accessToken, body: { lat: 25.7419876, lng: 81.9538765 } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const st = (await get<{ lat: string; source: string; confirmedBy: number }>(t, '/admin/store-location', { token: accessToken })).body.data as { lat: string; source: string; confirmedBy: number };
    assert.equal(st.lat, '25.7419876');
    assert.equal(st.source, 'STORE_CONFIRMED');
    assert.equal(st.confirmedBy, owner.id);
    assert.ok(Number((await t.db('villages').where({ id: v.id }).first('distance_km')).distance_km) < 5);
    assert.ok(await t.db('audit_logs').where({ action: 'location.store_pin' }).first('id'));
    assert.equal((await put(t, '/admin/store-location', { token: accessToken, body: { lat: 26.5, lng: 80.3 } })).status, 422, 'Kanpur: outside every zone');
    const c = await customer();
    assert.equal((await put(t, '/admin/store-location', { token: c.token, body: { lat: 25.742, lng: 81.954 } })).status, 403);
  });

  test('LOC-08 approach point ≠ pin: added UNVERIFIED, verified by admin, linked in the snapshot, pin untouched', async () => {
    const owner = await createStaff(t.db, 'ADMIN', { globalAdmin: true });
    const admin = (await issueToken(t.app, owner)).accessToken;
    const s = await customer();
    const a = (await address(s.token, s.village.id, { pin: { lat: 25.7421234, lng: 81.9541234 } })).body.data as Addr;
    const add = await post<{ id: number }>(t, '/admin/approach-points', { token: admin, body: { ownerType: 'ADDRESS', ownerId: a.id, lat: 25.7418, lng: 81.9539, note: 'पक्की सड़क का मोड़' } });
    assert.equal(add.status, 201, JSON.stringify(add.body));
    const id = (add.body.data as { id: number }).id;
    assert.equal((await t.db('approach_points').where({ id }).first()).status, 'UNVERIFIED');
    assert.equal((await patch(t, `/admin/approach-points/${id}`, { token: admin, body: { status: 'VERIFIED' } })).status, 200);
    const cat = await createCategory(t.db);
    const p = await createProduct(t.db, cat.id, { price: '50.00', mrp: '50.00', stockQty: 5 });
    const placed = await post(t, '/orders', { token: s.token, idempotencyKey: idemKey(), body: { addressId: a.id, items: [{ productId: p.id, quantity: 1 }], paymentMethod: 'COD', locationConfirmed: true } });
    assert.equal(placed.status, 201);
    const o = await t.db('orders').where({ customer_id: s.c.id }).first('id');
    const snap = await t.db('order_location_snapshots').where({ order_id: o.id }).first();
    assert.equal(snap.approach_point_id, id);
    assert.equal(String(snap.pin_lat), '25.7421234', 'approach point never overwrites the pin');
    assert.equal(String((await t.db('addresses').where({ id: a.id }).first()).latitude), '25.7421234');
    const list = (await get<unknown[]>(t, '/admin/approach-points?status=VERIFIED', { token: admin })).body.data as { id: number; pinLat: string }[];
    assert.equal(list[0].id, id);
    assert.equal(String(list[0].pinLat), '25.7421234');
    const c2 = await customer();
    assert.equal((await post(t, '/admin/approach-points', { token: c2.token, body: { ownerType: 'ADDRESS', ownerId: a.id, lat: 25.74, lng: 81.95 } })).status, 403);
  });

  test('LOC-09 pin review lists unconfirmed (LEGACY) pins for the admin', async () => {
    const owner = await createStaff(t.db, 'ADMIN', { globalAdmin: true });
    const admin = (await issueToken(t.app, owner)).accessToken;
    const s = await customer();
    const legacy = (await address(s.token, s.village.id, { lat: 25.7425, lng: 81.9545, accuracyM: 30, locationMethod: 'GPS' })).body.data as Addr;
    const confirmed = (await address(s.token, s.village.id, { pin: { lat: 25.7421, lng: 81.9541 } })).body.data as Addr;
    const r = (await get<{ id: number }[]>(t, '/admin/locations/review', { token: admin })).body.data as { id: number }[];
    const ids = r.map((x) => x.id);
    assert.ok(ids.includes(legacy.id));
    assert.ok(!ids.includes(confirmed.id));
  });

  test('LOC-21 a new account takes its name from the first address; a name it has stays', async () => {
    const s = await customer();
    const nameOf = async (): Promise<string | null> => (await t.db('users').where({ id: s.c.id }).first('name')).name;
    const add = (receiverName: string): Promise<Awaited<ReturnType<typeof post<Addr>>>> => post<Addr>(t, '/users/me/addresses', { token: s.token, body: { receiverName, phone: uniquePhone(), villageId: s.village.id, guardianName: 'रामलाल', pin: { lat: 25.7421234, lng: 81.9541234 } } });
    await t.db('users').where({ id: s.c.id }).update({ name: null });
    assert.equal((await add('सीता देवी')).status, 201);
    assert.equal(await nameOf(), 'सीता देवी');
    assert.equal((await add('मोहन')).status, 201);
    assert.equal(await nameOf(), 'सीता देवी');
  });

  test('LOC-20 the house line is no longer asked (C188): the guardian names the house, an old typed line and landmark stay', async () => {
    const s = await customer();
    const body = { receiverName: 'Ram', phone: uniquePhone(), villageId: s.village.id, guardianName: 'रामलाल', pin: { lat: 25.7421234, lng: 81.9541234 } };
    const a = await post<Addr>(t, '/users/me/addresses', { token: s.token, body });
    assert.equal(a.status, 201, JSON.stringify(a.body));
    const row = async (id: number) => t.db('addresses').where({ id }).first('line1', 'landmark');
    assert.equal((await row(a.body.data!.id)).line1, 'रामलाल का घर');
    await put(t, `/users/me/addresses/${a.body.data!.id}`, { token: s.token, body: { ...body, guardianName: 'श्याम' } });
    assert.equal((await row(a.body.data!.id)).line1, 'श्याम का घर', 'follows the name');
    const old = await address(s.token, s.village.id, { landmark: 'मंदिर', pin: { lat: 25.7421234, lng: 81.9541234 } });
    await put(t, `/users/me/addresses/${old.body.data!.id}`, { token: s.token, body });
    assert.deepEqual({ ...(await row(old.body.data!.id)) }, { line1: 'Ward 4, near temple', landmark: 'मंदिर' });
  });

  test('LOC-21 a Google Maps link gives its point; any other link, a link that leads elsewhere, and a place outside India are refused', async () => {
    const s = await customer();
    const link = (url: string) => post<{ lat: number; lng: number }>(t, '/location/google-link', { token: s.token, body: { url } });
    assert.deepEqual((await link('https://www.google.com/maps/place/X/@25.7,81.9,17z/data=!3d25.7421234!4d81.9541234')).body.data, { lat: 25.7421234, lng: 81.9541234 });
    assert.equal((await post(t, '/location/google-link', { body: { url: 'x' } })).status, 401);
    const real = globalThis.fetch;
    const asked: string[] = [];
    const to: Record<string, string> = {
      'https://maps.app.goo.gl/good': 'https://maps.app.goo.gl/next',
      'https://maps.app.goo.gl/next': 'https://www.google.com/maps?q=25.7421234,81.9541234',
      'https://maps.app.goo.gl/evil': 'https://evil.in/maps?q=25.7,81.9',
      'https://maps.app.goo.gl/inside': 'http://127.0.0.1:3100/v1/health',
      'https://maps.app.goo.gl/loop': 'https://maps.app.goo.gl/loop',
    };
    globalThis.fetch = (async (u: string | URL | Request, o?: RequestInit) => {
      const h = String(u);
      if (h.startsWith(`http://127.0.0.1:`) && !asked.length) return real(u, o);
      if (!h.startsWith('https://maps.app.goo.gl/')) return real(u, o);
      asked.push(h);
      assert.equal(o?.redirect, 'manual');
      return new Response(null, { status: 302, headers: { location: to[h] ?? '' } });
    }) as typeof fetch;
    try {
      const good = await link('मेरा घर https://maps.app.goo.gl/good');
      assert.deepEqual(good.body.data, { lat: 25.7421234, lng: 81.9541234 }, JSON.stringify(good.body));
      assert.deepEqual(asked, ['https://maps.app.goo.gl/good', 'https://maps.app.goo.gl/next']);
      for (const bad of ['evil', 'inside', 'loop']) assert.equal((await link(`https://maps.app.goo.gl/${bad}`)).status, 422, bad);
      assert.equal(asked.filter((x) => x.endsWith('/loop')).length, 4, 'four hops at most');
      for (const bad of ['https://mappls.com/x', 'https://evil.in/maps?q=25.7,81.9', 'http://127.0.0.1/maps', 'https://www.google.com/maps/place/Raniganj']) assert.equal((await link(bad)).status, 422, bad);
      assert.equal((await link('https://www.google.com/maps?q=51.5,-0.12')).status, 400, 'outside India');
      assert.ok(asked.every((x) => x.startsWith('https://maps.app.goo.gl/')), 'nothing else was ever asked');
    } finally {
      globalThis.fetch = real;
    }
  });
});
