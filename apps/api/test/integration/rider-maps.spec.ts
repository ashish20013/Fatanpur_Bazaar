import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { get, post, type TestApp, createTestApp, idemKey, toReadyForPickup } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCategory, createCustomer, createProduct, createServiceableAddress, createStaff, issueToken, setSetting } from '../helpers/fixtures';

type Maps = {
  pickups: { lat: string; lng: string; name: string }[];
  drop: { lat: string; lng: string; name: string | null } | null;
  approach: { lat: string; lng: string; status: string } | null;
  route: { kind: string; straightM: number; roadM: number | null; durationS: number | null; line: [number, number][] } | null;
};

/** Valhalla's precision-6 polyline encoder (test side) — the service must decode it back exactly. */
function enc6(pts: [number, number][]): string {
  let out = '';
  let pLat = 0;
  let pLng = 0;
  const one = (v: number): void => {
    let x = v < 0 ? ~(v << 1) : v << 1;
    while (x >= 0x20) {
      out += String.fromCharCode((0x20 | (x & 0x1f)) + 63);
      x >>= 5;
    }
    out += String.fromCharCode(x + 63);
  };
  for (const [lng, lat] of pts) {
    const la = Math.round(lat * 1e6);
    const ln = Math.round(lng * 1e6);
    one(la - pLat);
    one(ln - pLng);
    pLat = la;
    pLng = ln;
  }
  return out;
}

/** v2 P5b — rider's two maps (MASTER §11.6/§11.7/§11.8/§11.9). */
describe('rider maps + routing (P5b)', () => {
  let t: TestApp;
  let fake: http.Server;
  let fakeUrl = '';
  let fakeMode: 'ok' | 'down' = 'ok';
  // precision 6 is Valhalla's; the line is only for drawing — pins are always drawn from the exact DB strings
  const ROAD: [number, number][] = [[81.954, 25.742], [81.9545, 25.7415], [81.955123, 25.741234]];
  before(async () => {
    t = await createTestApp();
    fake = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        if (fakeMode === 'down' || req.url !== '/route' || !JSON.parse(body).locations) {
          res.writeHead(500).end('{}');
          return;
        }
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ trip: { summary: { length: 1.234, time: 240.4 }, legs: [{ shape: enc6(ROAD) }] } }));
      });
    });
    await new Promise<void>((r) => fake.listen(0, '127.0.0.1', r));
    fakeUrl = `http://127.0.0.1:${(fake.address() as AddressInfo).port}`;
  });
  after(async () => {
    await t.close();
    await new Promise((r) => fake.close(r));
  });
  beforeEach(async () => {
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
  });
  const setS = (k: string, v: string): Promise<void> => setSetting(t.db, () => t.cache.delPrefix(''), k, v);

  async function assigned(): Promise<{ riderTok: string; otherTok: string; custTok: string; aId: number; no: string }> {
    const admin = await createStaff(t.db, 'ADMIN', { globalAdmin: true });
    const rider = await createStaff(t.db, 'DELIVERY_BOY', { name: 'Sonu' });
    const other = await createStaff(t.db, 'DELIVERY_BOY', { name: 'Monu' });
    const cust = await createCustomer(t.db);
    const [adminTok, riderTok, otherTok, custTok] = await Promise.all([admin, rider, other, cust].map(async (u) => (await issueToken(t.app, u)).accessToken));
    const addressId = await createServiceableAddress(t.db, cust.id);
    // 7 decimals that a rounding step would lose
    await t.db('addresses').where({ id: addressId }).update({ latitude: '25.7412345', longitude: '81.9551234' });
    const cat = await createCategory(t.db, { vertical: 'GROCERY' });
    const p = await createProduct(t.db, cat.id, { price: '150.00', stockQty: 5 });
    const o = await post<{ orderNumber: string }>(t, '/orders', { token: custTok, idempotencyKey: idemKey(), body: { addressId, items: [{ productId: p.id, quantity: 1 }], paymentMethod: 'COD' } });
    assert.equal(o.status, 201, JSON.stringify(o.body));
    const no = o.body.data!.orderNumber;
    await toReadyForPickup(t, adminTok, no);
    assert.equal((await post(t, `/admin/orders/${no}/assign`, { token: adminTok, body: { riderId: rider.id } })).status, 201);
    const a = (await t.db('delivery_assignments').where({ rider_id: rider.id }).first('id')) as { id: number };
    return { riderTok, otherTok, custTok, aId: a.id, no };
  }

  test('MAP-01 exact pins from the DB, straight line labelled, only the owner rider', async () => {
    const { riderTok, otherTok, custTok, aId } = await assigned();
    const r = await get<Maps>(t, `/delivery/assignments/${aId}/maps`, { token: riderTok });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const m = r.body.data!;
    const snap = (await t.db('order_location_snapshots').first('pin_lat', 'pin_lng', 'pickup_lat', 'pickup_lng')) as Record<string, string>;
    assert.equal(m.drop?.lat, String(snap.pin_lat));
    assert.equal(m.drop?.lng, String(snap.pin_lng));
    assert.equal(m.drop?.lat, '25.7412345', 'no rounding anywhere');
    assert.equal(m.pickups[0]?.lat, String(snap.pickup_lat));
    assert.equal(m.route?.kind, 'STRAIGHT');
    assert.equal(m.route?.roadM, null);
    assert.equal(m.route?.durationS, null, 'no guessed time for a straight line');
    assert.ok(m.route!.straightM > 0);
    assert.equal((await get(t, `/delivery/assignments/${aId}/maps`, { token: otherTok })).status, 403);
    assert.equal((await get(t, `/delivery/assignments/${aId}/maps`, { token: custTok })).status, 403);
  });

  test('MAP-02 VALHALLA gives the road route; a dead service falls back to the straight line', async () => {
    const { riderTok, aId } = await assigned();
    await setS('routing_provider', 'VALHALLA');
    await setS('routing_url', fakeUrl);
    const r = await get<Maps>(t, `/delivery/assignments/${aId}/maps`, { token: riderTok });
    assert.equal(r.body.data!.route?.kind, 'ROAD');
    assert.equal(r.body.data!.route?.roadM, 1234);
    assert.equal(r.body.data!.route?.durationS, 240);
    assert.deepEqual(r.body.data!.route?.line, ROAD);
    fakeMode = 'down';
    t.cache.delPrefix('');
    const d = await get<Maps>(t, `/delivery/assignments/${aId}/maps`, { token: riderTok });
    fakeMode = 'ok';
    assert.equal(d.status, 200);
    assert.equal(d.body.data!.route?.kind, 'STRAIGHT');
  });

  test('MAP-03 approach point is a separate marker; route goes to it only once VERIFIED; closed delivery → 409', async () => {
    const { riderTok, aId, no } = await assigned();
    const order = (await t.db('orders').where({ order_number: no }).first('id', 'address_id')) as { id: number; address_id: number };
    const [apId] = await t.db('approach_points').insert({ owner_type: 'ADDRESS', owner_id: order.address_id, lat: '25.7420001', lng: '81.9549999', status: 'UNVERIFIED', source: 'ADMIN' });
    await t.db('order_location_snapshots').where({ order_id: order.id }).update({ approach_point_id: apId });
    let m = (await get<Maps>(t, `/delivery/assignments/${aId}/maps`, { token: riderTok })).body.data!;
    assert.equal(m.approach?.lat, '25.7420001');
    assert.equal(m.drop?.lat, '25.7412345', 'pin untouched by the approach point');
    assert.equal(m.route?.line[1]?.[1], 25.7412345, 'unverified point: route still ends at the pin');
    await t.db('approach_points').where({ id: apId }).update({ status: 'VERIFIED' });
    m = (await get<Maps>(t, `/delivery/assignments/${aId}/maps`, { token: riderTok })).body.data!;
    assert.equal(m.route?.line[1]?.[1], 25.7420001);
    await t.db('delivery_assignments').where({ id: aId }).update({ status: 'DELIVERED' });
    t.cache.delPrefix('');
    assert.equal((await get(t, `/delivery/assignments/${aId}/maps`, { token: riderTok })).status, 409);
  });

  test('MAP-04 the live road: rider → shop → customer; the customer sees only the way to his own door; nobody else', async () => {
    const { riderTok, otherTok, custTok, aId, no } = await assigned();
    await setS('routing_provider', 'VALHALLA');
    await setS('routing_url', fakeUrl);
    const live = (token: string, at?: object) => post<{ to: string; route: { by: string } } | null>(t, '/maps/live', { token, body: { kind: 'ORDER', no, ...(at ? { at } : {}) } });
    const here = { lat: 25.75, lng: 81.96 };
    assert.equal((await live(riderTok, here)).body.data, null, 'offered is not accepted yet');
    assert.equal((await post(t, `/delivery/assignments/${aId}/accept`, { token: riderTok })).status, 200);
    assert.deepEqual([(await live(riderTok, here)).body.data!.to, (await live(riderTok, here)).body.data!.route.by], ['PICKUP', 'OSM']);
    assert.equal((await live(custTok)).body.data, null);
    await t.db('delivery_assignments').where({ id: aId }).update({ status: 'PICKED_UP' });
    assert.equal((await live(custTok)).body.data, null, 'no position yet');
    await t.db('tracking_sessions').where({ assignment_id: aId }).del();
    await t.db('tracking_sessions').insert({ assignment_id: aId, rider_id: (await t.db('delivery_assignments').where({ id: aId }).first('rider_id')).rider_id, is_live: 1, last_lat: '25.7500001', last_lng: '81.9600001', last_ping_at: t.db.fn.now() });
    assert.equal((await live(custTok)).body.data!.to, 'DROP');
    assert.equal((await live(otherTok, here)).status, 404);
    await t.db('delivery_assignments').where({ id: aId }).update({ status: 'DELIVERED' });
    assert.deepEqual([(await live(custTok)).body.data, (await live(riderTok, here)).body.data], [null, null], 'over: nobody is followed');
    assert.equal((await live(otherTok, here)).status, 404);
  });
});
