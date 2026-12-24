import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { RideQuote, RideView, RiderRideView } from '@fb/shared-types';
import { get, post, put, type TestApp, createTestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { RidesService } from '../../src/modules/rides/rides.service';
import { STORE_CENTER, createCustomer, createStaff, createVillage, grantPermission, issueToken, setSetting } from '../helpers/fixtures';

/** v2 P10b (C161, C163, A69) — quote, book (paid first), first rider wins, OTP start, finish, cancel / refund, escalation. */
describe('rides (P10b)', () => {
  let t: TestApp;
  before(async () => {
    t = await createTestApp();
  });
  after(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
  });
  const set = (k: string, v: string): Promise<void> => setSetting(t.db, () => t.cache.delPrefix(''), k, v);
  const on = async (): Promise<void> => {
    await set('feature_rides_enabled', '1');
    await set('ride_bike_enabled', '1');
  };
  let seq = 0;
  const bal = async (id: number): Promise<string> => String((await t.db('wallets').where({ user_id: id }).first('balance')).balance);

  /** a rider with an approved bike and accepted, in-date papers */
  async function readyRider(): Promise<{ id: number; token: string }> {
    const r = await createStaff(t.db, 'DELIVERY_BOY');
    const [vid] = await t.db('ride_vehicles').insert({ rider_id: r.id, kind: 'BIKE', reg_no: `UP72AB${String(1000 + (++seq))}`, model: 'Splendor', seats: 1, status: 'APPROVED' });
    for (const kind of ['RC', 'INSURANCE', 'LICENCE']) await t.db('ride_vehicle_docs').insert({ vehicle_id: vid, rider_id: r.id, kind, expires_on: kind === 'RC' ? null : '2030-01-01', file_path: 'x', file_mime: 'image/jpeg', file_size: 1, status: 'ACCEPTED' });
    return { id: r.id, token: (await issueToken(t.app, r)).accessToken };
  }
  async function setup(): Promise<{ v: number; cus: { id: number; token: string }; body: Record<string, unknown> }> {
    await on();
    const v = await createVillage(t.db);
    const c = await createCustomer(t.db);
    await t.db('wallets').where({ user_id: c.id }).update({ balance: '1000.00' });
    const body = { kind: 'BIKE', pickup: { lat: STORE_CENTER.lat, lng: STORE_CENTER.lng, label: 'मेरा घर, फतनपुर', villageId: v.id }, drop: { lat: STORE_CENTER.lat + 0.05, lng: STORE_CENTER.lng, label: 'रानीगंज बाज़ार' } };
    return { v: v.id, cus: { id: c.id, token: (await issueToken(t.app, c)).accessToken }, body };
  }

  test('RD-01 quote: flag / type off → refused; fare = max(min, km × rate) rounded up to ₹1, km from straight × 1.3; max km', async () => {
    const s = await setup();
    await set('ride_bike_enabled', '0');
    assert.equal((await post(t, '/rides/quote', { body: s.body })).status, 422, 'bike off');
    await set('ride_bike_enabled', '1');
    await set('feature_rides_enabled', '0');
    assert.equal((await post(t, '/rides/quote', { body: s.body })).status, 404, 'rides off');
    await set('feature_rides_enabled', '1');
    const q = (await post<RideQuote>(t, '/rides/quote', { body: s.body })).body.data!;
    assert.equal(q.distanceKind, 'STRAIGHT');
    assert.equal(q.distanceM, Math.round(q.straightM * 1.3), 'straight × detour factor, exact metres');
    const expect = Math.max(2000, Math.ceil((q.distanceM * 800) / 1000 / 100) * 100);
    assert.equal(q.fare, (expect / 100).toFixed(2));
    assert.equal(q.ridersOnline, 0);
    await set('ride_max_km', '3');
    assert.equal((await post(t, '/rides/quote', { body: s.body })).status, 422, 'longer than max km');
    await set('ride_max_km', '40');
    const far = { ...s.body, pickup: { lat: 26.85, lng: 80.95, label: 'Lucknow' } };
    assert.equal((await post(t, '/rides/quote', { body: far })).status, 422, 'pickup outside our area');
    const opts = (await get<{ on: boolean; kinds: { kind: string }[] }>(t, '/rides/options')).body.data!;
    assert.deepEqual(opts.kinds.map((k) => k.kind), ['BIKE']);
  });

  test('RD-02 book: no rider → 409; changed fare → 409; wallet paid → searching; one rider wins; OTP; finish → share to rider', async () => {
    const s = await setup();
    const q = (await post<RideQuote>(t, '/rides/quote', { body: s.body })).body.data!;
    const book = { ...s.body, payMethod: 'WALLET', quotedFare: q.fare };
    assert.equal((await post(t, '/rides', { token: s.cus.token, body: book })).status, 409, 'nobody on duty');
    const a = await readyRider();
    const b = await readyRider();
    assert.equal((await post(t, '/rides', { token: s.cus.token, body: { ...book, quotedFare: '1.00' } })).status, 409, 'fare changed');
    const r = await post<RideView>(t, '/rides', { token: s.cus.token, body: book });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const ride = r.body.data!;
    assert.equal(ride.status, 'SEARCHING');
    assert.match(ride.otp!, /^\d{4}$/);
    assert.equal(await bal(s.cus.id), (1000 - Number(q.fare)).toFixed(2));
    assert.equal((await post(t, '/rides', { token: s.cus.token, body: book })).status, 409, 'one ride at a time');
    // someone else cannot see it
    const other = (await issueToken(t.app, await createCustomer(t.db))).accessToken;
    assert.equal((await get(t, `/rides/${ride.rideNumber}`, { token: other })).status, 404);
    // both riders see the offer; both press "take" at once — exactly one wins
    const board = (await get<{ offers: RiderRideView[] }>(t, '/rider/rides', { token: a.token })).body.data!;
    assert.equal(board.offers[0]!.rideNumber, ride.rideNumber);
    assert.equal(board.offers[0]!.customerName, undefined, 'no customer details before taking it');
    const [x, y] = await Promise.all([post(t, `/rider/rides/${ride.rideNumber}/accept`, { token: a.token }), post(t, `/rider/rides/${ride.rideNumber}/accept`, { token: b.token })]);
    assert.deepEqual([x.status, y.status].sort(), [200, 409]);
    const win = x.status === 200 ? a : b;
    const lose = x.status === 200 ? b : a;
    assert.equal((await post(t, `/rider/rides/${ride.rideNumber}/arrived`, { token: lose.token })).status, 404, 'not his ride');
    const seen = (await get<RideView>(t, `/rides/${ride.rideNumber}`, { token: s.cus.token })).body.data!;
    assert.equal(seen.status, 'ACCEPTED');
    assert.match(seen.rider!.vehicleNo, /^UP72AB\d{4}$/);
    assert.equal(seen.cancelFeeNow, '0.00');
    assert.equal((await post(t, `/rider/rides/${ride.rideNumber}/arrived`, { token: win.token })).status, 200);
    assert.equal((await post(t, `/rider/rides/${ride.rideNumber}/start`, { token: win.token, body: { otp: ride.otp === '0000' ? '1111' : '0000' } })).status, 422, 'wrong code');
    assert.equal((await post(t, `/rider/rides/${ride.rideNumber}/complete`, { token: win.token })).status, 409, 'not started yet');
    assert.equal((await post(t, `/rider/rides/${ride.rideNumber}/start`, { token: win.token, body: { otp: ride.otp } })).status, 200);
    assert.equal((await post(t, `/rides/${ride.rideNumber}/cancel`, { token: s.cus.token, body: {} })).status, 409, 'started → customer cannot cancel');
    assert.equal((await post(t, `/rider/rides/${ride.rideNumber}/complete`, { token: win.token })).status, 200);
    assert.equal(await bal(win.id), q.fare, 'commission 0 → the whole fare');
    const done = (await get<RideView>(t, `/rides/${ride.rideNumber}`, { token: s.cus.token })).body.data!;
    assert.equal(done.status, 'COMPLETED');
    assert.equal(done.otp, undefined, 'code hidden after start');
  });

  test('RD-03 cancel: searching → full refund; after a rider took it → fee to the rider, rest back; rider give-back searches again', async () => {
    const s = await setup();
    const a = await readyRider();
    const q = (await post<RideQuote>(t, '/rides/quote', { body: s.body })).body.data!;
    const book = { ...s.body, payMethod: 'WALLET', quotedFare: q.fare };
    let r = (await post<RideView>(t, '/rides', { token: s.cus.token, body: book })).body.data!;
    assert.equal((await post(t, `/rides/${r.rideNumber}/cancel`, { token: s.cus.token, body: {} })).status, 200);
    assert.equal(await bal(s.cus.id), '1000.00', 'full refund');

    await set('ride_cancel_fee', '10.00');
    await set('ride_commission_pct', '10');
    r = (await post<RideView>(t, '/rides', { token: s.cus.token, body: book })).body.data!;
    assert.equal((await post(t, `/rider/rides/${r.rideNumber}/accept`, { token: a.token })).status, 200);
    // the rider gives it back: it searches again, the customer keeps his ride
    assert.equal((await post(t, `/rider/rides/${r.rideNumber}/give-back`, { token: a.token, body: { reason: 'टायर पंक्चर' } })).status, 200);
    assert.equal((await get<RideView>(t, `/rides/${r.rideNumber}`, { token: s.cus.token })).body.data!.status, 'SEARCHING');
    assert.equal((await post(t, `/rider/rides/${r.rideNumber}/accept`, { token: a.token })).status, 200);
    const v = (await get<RideView>(t, `/rides/${r.rideNumber}`, { token: s.cus.token })).body.data!;
    assert.equal(v.cancelFeeNow, '10.00');
    assert.equal((await post(t, `/rides/${r.rideNumber}/cancel`, { token: s.cus.token, body: { reason: 'प्लान बदला' } })).status, 200);
    assert.equal(await bal(s.cus.id), (1000 - 10).toFixed(2), 'fare back minus the fee');
    assert.equal(await bal(a.id), '10.00', 'the fee goes to the rider who came');
    const row = await t.db('rides').where({ ride_number: r.rideNumber }).first('commission_pct', 'rider_share', 'fare');
    assert.equal(String(row.commission_pct), '10.00');
    assert.equal(Number(row.rider_share), Number(row.fare) - Math.floor((Number(row.fare) * 100 * 1000 + 5000) / 10000) / 100, 'share = fare − 10 %');
  });

  test('RD-04 nobody takes it in N minutes → escalation (admin only, once); admin assigns a ready rider or cancels with a full refund', async () => {
    const s = await setup();
    const a = await readyRider();
    await t.db('staff_profiles').where({ user_id: a.id }).update({ is_available: 1 });
    const q = (await post<RideQuote>(t, '/rides/quote', { body: s.body })).body.data!;
    const book = { ...s.body, payMethod: 'WALLET', quotedFare: q.fare };
    const r = (await post<RideView>(t, '/rides', { token: s.cus.token, body: book })).body.data!;
    await t.db('rides').where({ ride_number: r.rideNumber }).update({ searching_since: t.db.raw('NOW() - INTERVAL 10 MINUTE') });
    const svc = t.app.get(RidesService);
    assert.ok((await svc.sweep()) >= 1);
    assert.equal(await svc.sweep(), 0, 'escalated once only');
    const esc = await t.db('escalations').where({ kind: 'RIDE', ref_label: r.rideNumber }).first('open_slot');
    assert.equal(Number(esc.open_slot), 1, 'escalation open');
    assert.equal((await get<RideView>(t, `/rides/${r.rideNumber}`, { token: s.cus.token })).body.data!.status, 'SEARCHING', 'not cancelled automatically');
    const owner = await createStaff(t.db, 'ADMIN', { globalAdmin: true });
    const adm = await createStaff(t.db, 'ADMIN', { globalAdmin: false });
    await grantPermission(t.db, adm.id, 'rides.verify', true, owner.id);
    const at = (await issueToken(t.app, adm)).accessToken;
    const list = (await get<{ id: number; riderId: number }[]>(t, `/admin/rides/${r.rideNumber}/riders`, { token: at })).body.data!;
    assert.deepEqual(list.map((x) => x.riderId), [a.id]);
    assert.equal((await post(t, `/admin/rides/${r.rideNumber}/assign`, { token: at, body: { riderId: a.id } })).status, 200);
    assert.equal(Number((await t.db('escalations').where({ kind: 'RIDE', ref_label: r.rideNumber }).first('open_slot')).open_slot ?? 0), 0, 'escalation closed');
    assert.equal((await post(t, `/admin/rides/${r.rideNumber}/cancel`, { token: at, body: { reason: 'ग्राहक ने फ़ोन पर मना किया' } })).status, 200);
    assert.equal(await bal(s.cus.id), '1000.00', 'admin cancel → full refund');
    assert.equal((await get(t, '/admin/rides', { token: (await issueToken(t.app, await createStaff(t.db, 'ADMIN', { globalAdmin: false }))).accessToken })).status, 403, 'needs rides.verify');
    void put;
  });
});
