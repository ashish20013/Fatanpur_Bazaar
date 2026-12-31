import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { RideQuote, RideVehicleKind, RideView, RiderRideView } from '@fb/shared-types';
import { get, post, put, type TestApp, createTestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { CallService } from '../../src/modules/chat/call.service';
import { PresenceService } from '../../src/modules/chat/presence.service';
import { PaymentsService } from '../../src/modules/payments/payments.service';
import { NotificationService } from '../../src/modules/notifications/notification.service';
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
  async function readyRider(vk: RideVehicleKind = 'BIKE', rideOnly = false): Promise<{ id: number; token: string }> {
    const r = await createStaff(t.db, 'DELIVERY_BOY');
    const [vid] = await t.db('ride_vehicles').insert({ rider_id: r.id, kind: vk, reg_no: `UP72AB${String(1000 + (++seq))}`, model: 'Test', seats: vk === 'BIKE' ? 1 : 3, status: 'APPROVED' });
    if (rideOnly) await t.db('staff_profiles').where({ user_id: r.id }).update({ ride_only: 1 });
    for (const kind of ['RC', 'INSURANCE', 'LICENCE', 'PAN', 'AADHAAR', 'PERMIT']) await t.db('ride_vehicle_docs').insert({ vehicle_id: vid, rider_id: r.id, kind, expires_on: ['RC', 'PAN', 'AADHAAR'].includes(kind) ? null : '2030-01-01', file_path: 'x', file_mime: 'image/jpeg', file_size: 1, status: 'ACCEPTED' });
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

  test('RD-02 book: changed fare → 409; wallet paid → searching; one rider wins; OTP; finish → share to rider', async () => {
    const s = await setup();
    const q = (await post<RideQuote>(t, '/rides/quote', { body: s.body })).body.data!;
    const book = { ...s.body, payMethod: 'WALLET', quotedFare: q.fare };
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
    await t.db('rides').where({ ride_number: r.rideNumber }).update({ ring_step: 5, next_ring_at: t.db.raw('NOW() - INTERVAL 1 MINUTE') });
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
  /** books a paid ride and has rider `a` take it */
  async function taken(): Promise<{ s: Awaited<ReturnType<typeof setup>>; a: { id: number; token: string }; ride: RideView }> {
    const s = await setup();
    const a = await readyRider();
    const q = (await post<RideQuote>(t, '/rides/quote', { body: s.body })).body.data!;
    const ride = (await post<RideView>(t, '/rides', { token: s.cus.token, body: { ...s.body, payMethod: 'WALLET', quotedFare: q.fare } })).body.data!;
    assert.equal((await post(t, `/rider/rides/${ride.rideNumber}/accept`, { token: a.token })).status, 200);
    return { s, a, ride };
  }

  test('RD-05 live position: only the rider of a ride that is on; India only; exact value to the customer; stops after the ride', async () => {
    const { s, a, ride } = await taken();
    const loc = (tok: string, lat: number, lng: number, ts = Date.now()) => post<{ accepted: boolean; reason?: string }>(t, `/rider/rides/${ride.rideNumber}/location`, { token: tok, body: { lat, lng, accuracy: 12, ts } });
    const other = await readyRider();
    assert.equal((await loc(other.token, 25.75, 81.95)).status, 404, 'not his ride');
    assert.equal((await loc(a.token, 51.5, -0.12)).body.data!.accepted, false, 'outside India dropped');
    assert.equal((await loc(a.token, 25.7512345, 81.9512345)).body.data!.accepted, true);
    const v = (await get<RideView>(t, `/rides/${ride.rideNumber}`, { token: s.cus.token })).body.data!;
    assert.equal(v.riderAt!.lat, '25.7512345', 'exact, never rounded');
    assert.equal(v.riderAt!.stale, false);
    assert.equal((await loc(a.token, 25.7513, 81.9513)).body.data!.reason, 'THROTTLED', 'one point per 10 s');
    assert.ok(await t.db('ride_locations').where({ rider_id: a.id }).first('id'), 'breadcrumb kept');
    assert.equal((await post(t, `/rider/rides/${ride.rideNumber}/start`, { token: a.token, body: { otp: ride.otp } })).status, 200);
    assert.equal((await post(t, `/rider/rides/${ride.rideNumber}/complete`, { token: a.token })).status, 200);
    assert.equal((await loc(a.token, 25.76, 81.96, Date.now() + 1)).body.data!.reason, 'NOT_ACTIVE', 'no tracking after the ride');
    assert.equal((await get<RideView>(t, `/rides/${ride.rideNumber}`, { token: s.cus.token })).body.data!.riderAt, null, 'customer sees no position after the ride');
  });

  test('RD-06 chat only between this customer and this rider, only while the ride is on', async () => {
    await set('feature_support_chat_enabled', '1');
    const { s, a, ride } = await taken();
    const stranger = (await issueToken(t.app, await createCustomer(t.db))).accessToken;
    assert.equal((await post(t, `/chats/ride/${ride.rideNumber}`, { token: stranger })).status, 404);
    const c1 = await post<{ id: number; kind: string }>(t, `/chats/ride/${ride.rideNumber}`, { token: s.cus.token });
    assert.equal(c1.status, 200, JSON.stringify(c1.body));
    assert.equal(c1.body.data!.kind, 'RIDE');
    const c2 = await post<{ id: number }>(t, `/chats/ride/${ride.rideNumber}`, { token: a.token });
    assert.equal(c2.body.data!.id, c1.body.data!.id, 'the same conversation from both sides');
    assert.equal((await get(t, `/chats/${c1.body.data!.id}`, { token: stranger })).status, 404, 'stranger cannot read');
    assert.equal((await post(t, `/rides/${ride.rideNumber}/cancel`, { token: s.cus.token, body: {} })).status, 200);
    const after = (await get<{ canSend: boolean; blocked: string | null }>(t, `/chats/${c1.body.data!.id}`, { token: s.cus.token })).body.data!;
    assert.equal(after.canSend, false);
    assert.equal(after.blocked, 'ORDER_OVER', 'closed once the ride is over');
    assert.equal((await post(t, `/chats/ride/${ride.rideNumber}`, { token: a.token })).status, 404, 'no new chat after the ride');
  });

  test('RD-07 SOS: customer or rider of the ride → alert + list for customer care; stranger 404; handled once', async () => {
    const { s, a, ride } = await taken();
    const stranger = (await issueToken(t.app, await createCustomer(t.db))).accessToken;
    assert.equal((await post(t, `/rides/${ride.rideNumber}/sos`, { token: stranger, body: {} })).status, 404);
    assert.equal((await post(t, `/rides/${ride.rideNumber}/sos`, { token: s.cus.token, body: { note: 'राइडर रास्ता बदल रहा है', lat: 25.75, lng: 81.95 } })).status, 200);
    assert.equal((await post(t, `/rides/${ride.rideNumber}/sos`, { token: a.token, body: {} })).status, 200, 'the rider can raise one too');
    const owner = await createStaff(t.db, 'ADMIN', { globalAdmin: true });
    const care = await createStaff(t.db, 'ADMIN', { globalAdmin: false });
    await grantPermission(t.db, care.id, 'support.manage', true, owner.id);
    const ct = (await issueToken(t.app, care)).accessToken;
    const nobody = (await issueToken(t.app, await createStaff(t.db, 'ADMIN', { globalAdmin: false }))).accessToken;
    assert.equal((await get(t, '/admin/ride-sos', { token: nobody })).status, 403);
    const list = (await get<{ id: number; role: string; note: string | null; point: { lat: string } | null }[]>(t, '/admin/ride-sos', { token: ct })).body.data!;
    assert.equal(list.length, 2);
    const mine = list.find((x) => x.role === 'CUSTOMER')!;
    assert.equal(mine.point!.lat, '25.7500000');
    assert.equal((await post(t, `/admin/ride-sos/${mine.id}/handle`, { token: ct, body: { note: 'ग्राहक से बात की, सब ठीक' } })).status, 200);
    assert.equal((await post(t, `/admin/ride-sos/${mine.id}/handle`, { token: ct, body: { note: 'दोबारा' } })).status, 409);
    assert.equal(((await get<unknown[]>(t, '/admin/ride-sos', { token: ct })).body.data!).length, 1, 'only open ones');
    assert.ok(await t.db('audit_logs').where({ action: 'ride.sos' }).first('id'));
  });
  // ── tester's pass (24 Dec): double taps, races, second payment, switch turned off mid-ride ──
  test('RD-08 double tap on "book" → one ride, money taken once', async () => {
    const s = await setup();
    await readyRider();
    const q = (await post<RideQuote>(t, '/rides/quote', { body: s.body })).body.data!;
    const b = { ...s.body, payMethod: 'WALLET', quotedFare: q.fare };
    const rs = await Promise.all([1, 2, 3, 4].map(() => post(t, '/rides', { token: s.cus.token, body: b })));
    assert.deepEqual(rs.map((r) => r.status).sort(), [201, 409, 409, 409]);
    assert.equal(await bal(s.cus.id), (1000 - Number(q.fare)).toFixed(2), 'debited once');
  });

  test('RD-09 one rider taking two rides at the same moment gets only one', async () => {
    const s = await setup();
    const a = await readyRider();
    const c2 = await createCustomer(t.db);
    await t.db('wallets').where({ user_id: c2.id }).update({ balance: '1000.00' });
    const tok2 = (await issueToken(t.app, c2)).accessToken;
    const q = (await post<RideQuote>(t, '/rides/quote', { body: s.body })).body.data!;
    const b = { ...s.body, payMethod: 'WALLET', quotedFare: q.fare };
    const r1 = (await post<RideView>(t, '/rides', { token: s.cus.token, body: b })).body.data!;
    const r2 = (await post<RideView>(t, '/rides', { token: tok2, body: b })).body.data!;
    const rs = await Promise.all([r1, r2].map((r) => post(t, `/rider/rides/${r.rideNumber}/accept`, { token: a.token })));
    assert.deepEqual(rs.map((r) => r.status).sort(), [200, 409]);
    const q2 = (await post<RideQuote>(t, '/rides/quote', { body: s.body })).body.data!;
    assert.equal(q2.ridersOnline, 0, 'a busy rider is not counted as available');
  });

  test('RD-10 a rider cannot take the ride he booked himself', async () => {
    const s = await setup();
    const a = await readyRider();
    await t.db('wallets').where({ user_id: a.id }).update({ balance: '1000.00' });
    const q = (await post<RideQuote>(t, '/rides/quote', { body: s.body })).body.data!;
    const b = { ...s.body, payMethod: 'WALLET', quotedFare: q.fare };
    const r = (await post<RideView>(t, '/rides', { token: a.token, body: b })).body.data!;
    assert.equal(Number((await t.db('notifications').where({ user_id: a.id, type: 'ride.offer' }).count({ n: '*' }))[0]!.n), 0, 'his own phone does not ring');
    assert.equal((await post(t, `/rider/rides/${r.rideNumber}/accept`, { token: a.token })).status, 409);
  });

  test('RD-11 a second online payment for a paid ride goes back whole and does not touch the ride\'s own money', async () => {
    const { s, ride } = await taken();
    const svc = t.app.get(RidesService) as unknown as { captured: (no: string, id: string, amt: number) => Promise<void> };
    const before = Number(await bal(s.cus.id));
    await svc.captured(ride.rideNumber, 'pay_dup_1', Math.round(Number(ride.fare) * 100));
    await svc.captured(ride.rideNumber, 'pay_dup_1', Math.round(Number(ride.fare) * 100));
    assert.equal(Number(await bal(s.cus.id)), before + Number(ride.fare), 'extra payment returned once');
    assert.equal((await post(t, `/rides/${ride.rideNumber}/cancel`, { token: s.cus.token, body: {} })).status, 200);
    assert.equal(Number(await bal(s.cus.id)), before + 2 * Number(ride.fare), 'cancelling still returns the original fare');
  });

  test('RD-12 rides switched off in the middle: a running ride can still be seen, started and finished', async () => {
    const { s, a, ride } = await taken();
    await set('feature_rides_enabled', '0');
    assert.equal((await get(t, `/rides/${ride.rideNumber}`, { token: s.cus.token })).status, 200);
    assert.equal((await get(t, '/rider/rides', { token: a.token })).status, 200);
    assert.equal((await post(t, `/rider/rides/${ride.rideNumber}/start`, { token: a.token, body: { otp: ride.otp } })).status, 200);
    assert.equal((await post(t, `/rides/${ride.rideNumber}/sos`, { token: s.cus.token, body: {} })).status, 200, 'SOS works whatever the switch says');
    assert.equal((await post(t, `/rider/rides/${ride.rideNumber}/complete`, { token: a.token })).status, 200);
    assert.equal(await bal(a.id), ride.fare);
    assert.equal((await post(t, '/rides/quote', { body: s.body })).status, 404, 'no new rides');
  });

  test('RD-13 a village id does not make a far-away pickup bookable', async () => {
    const s = await setup();
    const far = { ...s.body, pickup: { lat: 26.85, lng: 80.95, label: 'Lucknow', villageId: s.v }, drop: { lat: 26.88, lng: 80.95, label: 'Lucknow 2' } };
    assert.equal((await post(t, '/rides/quote', { body: far })).status, 422);
  });

  test('RD-14 turns (C191): delivery riders twice, 2 min apart → outside riders twice, 1 min apart → the admin once', async () => {
    const s = await setup();
    const a = await readyRider();
    const only = await readyRider('BIKE', true);
    const boss = await createStaff(t.db, 'ADMIN', { globalAdmin: true });
    const q = (await post<RideQuote>(t, '/rides/quote', { body: s.body })).body.data!;
    const r = (await post<RideView>(t, '/rides', { token: s.cus.token, body: { ...s.body, payMethod: 'WALLET', quotedFare: q.fare } })).body.data!;
    const svc = t.app.get(RidesService);
    const n = async (id: number, type: string): Promise<number> => Number((await t.db('notifications').where({ user_id: id, type }).count({ n: '*' }))[0]!.n);
    const bells = async (): Promise<number[]> => [await n(a.id, 'ride.offer'), await n(only.id, 'ride.offer'), await n(boss.id, 'ride.escalated')];
    const gap = async (): Promise<number> => Number((await t.db('rides').where({ ride_number: r.rideNumber }).first(t.db.raw('TIMESTAMPDIFF(SECOND, NOW(), next_ring_at) as s'))).s);
    const offers = async (token: string): Promise<number> => (await get<{ offers: unknown[] }>(t, '/rider/rides', { token })).body.data!.offers.length;
    const later = async (): Promise<void> => {
      await t.db('rides').where({ ride_number: r.rideNumber }).update({ next_ring_at: t.db.raw('NOW() - INTERVAL 1 SECOND') });
      await Promise.all([svc.sweep(), svc.sweep()]); // two clocks at once ring once
    };
    assert.deepEqual(await bells(), [1, 0, 0]);
    assert.ok((await gap()) > 100, 'two minutes');
    assert.deepEqual([await offers(a.token), await offers(only.token)], [1, 0], 'not his turn yet');
    await svc.sweep();
    assert.deepEqual(await bells(), [1, 0, 0], 'nothing before the time');
    const seen: number[][] = [];
    for (let i = 0; i < 6; i++) {
      await later();
      seen.push(await bells());
    }
    assert.deepEqual(seen, [[2, 0, 0], [2, 1, 0], [2, 2, 0], [2, 2, 1], [2, 2, 1], [2, 2, 1]]);
    assert.deepEqual([await offers(a.token), await offers(only.token)], [1, 1], 'still open to whoever is free');
  });

  test('RD-24 "I am busy" (C299): his phone is left alone; when all of ours are busy the outside riders ring at once, then the admin', async () => {
    const s = await setup();
    const [a, b, only] = [await readyRider(), await readyRider(), await readyRider('BIKE', true)];
    const boss = await createStaff(t.db, 'ADMIN', { globalAdmin: true });
    const stranger = (await issueToken(t.app, await createStaff(t.db, 'DELIVERY_BOY'))).accessToken;
    const q = (await post<RideQuote>(t, '/rides/quote', { body: s.body })).body.data!;
    const r = (await post<RideView>(t, '/rides', { token: s.cus.token, body: { ...s.body, payMethod: 'WALLET', quotedFare: q.fare } })).body.data!;
    const n = async (id: number, type = 'ride.offer'): Promise<number> => Number((await t.db('notifications').where({ user_id: id, type }).count({ n: '*' }))[0]!.n);
    const no = (token: string) => post(t, `/rider/rides/${r.rideNumber}/decline`, { token });
    const offers = async (token: string): Promise<number> => (await get<{ offers: unknown[] }>(t, '/rider/rides', { token })).body.data!.offers.length;
    assert.equal((await no(stranger)).status, 404, 'a rider without a ride vehicle has nothing to decline');
    assert.equal((await no(s.cus.token)).status, 403);
    assert.equal((await no(a.token)).status, 200);
    assert.deepEqual([await offers(a.token), await offers(b.token), await n(only.id)], [0, 1, 0], 'the other one of ours still has his turn');
    assert.equal((await no(b.token)).status, 200);
    assert.deepEqual([await n(a.id), await n(b.id), await n(only.id)], [1, 1, 1], 'nobody of ours is left: the outside rider rings now');
    assert.equal((await no(only.token)).status, 200);
    assert.equal(await n(boss.id, 'ride.escalated'), 1, 'everybody is busy: the admin');
    // whoever becomes free may still take it
    assert.equal((await post(t, `/rider/rides/${r.rideNumber}/accept`, { token: a.token })).status, 200);
    // he gives it back: the others are asked again, he is not
    await new Promise((f) => setTimeout(f, 1100)); // a new search is told apart by its second
    assert.equal((await post(t, `/rider/rides/${r.rideNumber}/give-back`, { token: a.token, body: { reason: 'गाड़ी ख़राब' } })).status, 200);
    assert.deepEqual([await n(a.id), await n(b.id), await n(only.id)], [1, 2, 1]);
  });

  test('RD-25 a ride for a day and hour (C300): same fare, same turns, blocks nobody until shortly before, reminder, late alert', async () => {
    const s = await setup();
    const a = await readyRider();
    const boss = await createStaff(t.db, 'ADMIN', { globalAdmin: true });
    const q = (await post<RideQuote>(t, '/rides/quote', { body: s.body })).body.data!;
    const at = (min: number): string => new Date(Date.now() + min * 60_000).toISOString();
    const book = (startsAt?: string) => post<RideView>(t, '/rides', { token: s.cus.token, body: { ...s.body, payMethod: 'WALLET', quotedFare: q.fare, ...(startsAt ? { startsAt } : {}) } });
    for (const bad of [at(5), at(8 * 1440)]) assert.equal((await book(bad)).status, 422);
    assert.equal((await book('कल')).status, 400);
    const r = await book(at(300));
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const no = r.body.data!.rideNumber;
    assert.ok(r.body.data!.startsAt);
    assert.equal((await book(at(320))).status, 409, 'he cannot ride twice at the same hour');
    assert.equal((await book(at(500))).status, 201, 'another hour is fine');
    assert.equal((await post(t, `/rider/rides/${no}/accept`, { token: a.token })).status, 200);
    type Board = { offers: RiderRideView[]; active: RiderRideView | null; upcoming: RiderRideView[] };
    let board = (await get<Board>(t, '/rider/rides', { token: a.token })).body.data!;
    assert.deepEqual([board.active, board.upcoming.map((x) => x.rideNumber), board.offers.length], [null, [no], 1]);
    assert.equal((await post(t, `/rider/rides/${no}/arrived`, { token: a.token })).status, 409, 'hours too early');
    assert.equal((await post<{ active: number }>(t, '/rider/position', { token: a.token, body: { lat: STORE_CENTER.lat, lng: STORE_CENTER.lng, accuracy: 9, ts: Date.now() } })).body.data!.active, 0, 'nobody watches him before the hour');
    // a ride for now is still his to take
    const now = await book();
    assert.equal(now.status, 201, JSON.stringify(now.body));
    assert.equal((await post(t, `/rider/rides/${now.body.data!.rideNumber}/accept`, { token: a.token })).status, 200);
    await t.db('rides').where({ ride_number: now.body.data!.rideNumber }).update({ status: 'COMPLETED' });
    // the hour comes
    const svc = t.app.get(RidesService);
    const n = async (id: number, type: string): Promise<number> => Number((await t.db('notifications').where({ user_id: id, type }).count({ n: '*' }))[0]!.n);
    await t.db('rides').where({ ride_number: no }).update({ starts_at: t.db.raw('NOW() + INTERVAL 20 MINUTE') });
    await Promise.all([svc.sweep(), svc.sweep()]);
    assert.deepEqual([await n(a.id, 'ride.soon'), await n(s.cus.id, 'ride.soon'), await n(boss.id, 'ride.late')], [1, 1, 0]);
    board = (await get<Board>(t, '/rider/rides', { token: a.token })).body.data!;
    assert.equal(board.active?.rideNumber, no);
    await t.db('rides').where({ ride_number: no }).update({ starts_at: t.db.raw('NOW() - INTERVAL 11 MINUTE') });
    await svc.sweep();
    await svc.sweep();
    assert.equal(await n(boss.id, 'ride.late'), 1);
    assert.equal((await post(t, `/rider/rides/${no}/arrived`, { token: a.token })).status, 200);
  });

  test('RD-26 a ride for tomorrow booked at night does not go by silently: it rings when the night is over', async () => {
    const s = await setup();
    const a = await readyRider();
    const q = (await post<RideQuote>(t, '/rides/quote', { body: s.body })).body.data!;
    const hhmm = (min: number): string => new Date(Date.now() + 330 * 60_000 + min * 60_000).toISOString().slice(11, 16);
    await set('quiet_hours_enabled', '1');
    await set('quiet_hours_from', hhmm(-60));
    await set('quiet_hours_till', hhmm(120));
    const r = (await post<RideView>(t, '/rides', { token: s.cus.token, body: { ...s.body, payMethod: 'WALLET', quotedFare: q.fare, startsAt: new Date(Date.now() + 600 * 60_000).toISOString() } })).body.data!;
    const row = await t.db('rides').where({ ride_number: r.rideNumber }).first('ring_step', 'escalated_at', t.db.raw('TIMESTAMPDIFF(MINUTE, NOW(), next_ring_at) AS m'));
    await set('quiet_hours_enabled', '0');
    await set('quiet_hours_from', '23:00');
    await set('quiet_hours_till', '04:00');
    assert.deepEqual([row.ring_step, row.escalated_at], [0, null]);
    assert.ok(row.m >= 117 && row.m <= 120, String(row.m));
    assert.equal(await t.db('notifications').where({ user_id: a.id, type: 'ride.offer' }).first('id'), undefined);
  });

  test('RD-18 nobody on duty: the booking is taken and goes to the admin at once; he can call a rider who is off duty', async () => {
    const s = await setup();
    const a = await readyRider();
    await t.db('staff_profiles').where({ user_id: a.id }).update({ is_available: 0 });
    const boss = (await issueToken(t.app, await createStaff(t.db, 'ADMIN', { globalAdmin: true }))).accessToken;
    const q = (await post<RideQuote>(t, '/rides/quote', { body: s.body })).body.data!;
    const r = await post<RideView>(t, '/rides', { token: s.cus.token, body: { ...s.body, payMethod: 'WALLET', quotedFare: q.fare } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const no = r.body.data!.rideNumber;
    assert.ok((await t.db('rides').where({ ride_number: no }).first('escalated_at')).escalated_at);
    assert.deepEqual((await get<{ riderId: number; onDuty: boolean }[]>(t, `/admin/rides/${no}/riders`, { token: boss })).body.data!.map((x) => [x.riderId, x.onDuty]), [[a.id, false]]);
    assert.equal((await post(t, `/admin/rides/${no}/assign`, { token: boss, body: { riderId: a.id } })).status, 200);
  });

  test('RD-19 a ride-only rider gets no deliveries; the admin changes it', async () => {
    const only = await readyRider('SCOOTY', true);
    const boss = (await issueToken(t.app, await createStaff(t.db, 'ADMIN', { globalAdmin: true }))).accessToken;
    await t.app.get(NotificationService).sendToOnDutyRiders({ type: 'pool.new', title: 'x', body: 'x', channels: ['IN_APP'] });
    const got = async (): Promise<number> => Number((await t.db('notifications').where({ user_id: only.id, type: 'pool.new' }).count({ n: '*' }))[0]!.n);
    assert.equal(await got(), 0);
    assert.equal((await post(t, `/admin/ride-vehicles/riders/${only.id}/work`, { token: only.token, body: { rideOnly: false } })).status, 403);
    assert.equal((await post(t, `/admin/ride-vehicles/riders/${only.id}/work`, { token: boss, body: { rideOnly: false } })).status, 200);
    await t.app.get(NotificationService).sendToOnDutyRiders({ type: 'pool.new', title: 'x', body: 'x', channels: ['IN_APP'] });
    assert.equal(await got(), 1);
  });

  test('RD-15 online: nothing rings before the money is in · full → searching · extra → wallet once · short → all back · hold expires', async () => {
    const s = await setup();
    const a = await readyRider();
    const q = (await post<RideQuote>(t, '/rides/quote', { body: s.body })).body.data!;
    const b = { ...s.body, payMethod: 'ONLINE', quotedFare: q.fare };
    const fare = Math.round(Number(q.fare) * 100);
    assert.equal((await post(t, '/rides', { token: s.cus.token, body: b })).status, 422, 'gateway off');
    const pay = t.app.get(PaymentsService);
    const real = pay.gatewayReady.bind(pay);
    pay.gatewayReady = async () => ({ ready: true, mode: 'TEST' }) as never;
    try {
      const svc = t.app.get(RidesService) as unknown as { captured: (no: string, id: string, amt: number) => Promise<void> };
      const offers = async (): Promise<number> => (await get<{ offers: unknown[] }>(t, '/rider/rides', { token: a.token })).body.data!.offers.length;
      const r1 = (await post<RideView>(t, '/rides', { token: s.cus.token, body: b })).body.data!;
      assert.equal(r1.status, 'PENDING_PAYMENT');
      assert.equal(await offers(), 0);
      for (let k = 0; k < 2; k++) await svc.captured(r1.rideNumber, 'cf_r1', fare + 500);
      assert.equal(await offers(), 1);
      assert.equal(await bal(s.cus.id), '1005.00', 'the extra ₹5 once');
      assert.equal((await post(t, `/rides/${r1.rideNumber}/cancel`, { token: s.cus.token, body: {} })).status, 200);
      assert.equal(await bal(s.cus.id), (1005 + Number(q.fare)).toFixed(2), 'cancel returns the fare, not the extra a second time');

      const r2 = (await post<RideView>(t, '/rides', { token: s.cus.token, body: b })).body.data!;
      const before = Number(await bal(s.cus.id));
      await svc.captured(r2.rideNumber, 'cf_r2', 100);
      assert.equal(Number(await bal(s.cus.id)), before + 1);
      assert.equal(await offers(), 0, 'a short payment never starts a ride');

      const r3 = (await post<RideView>(t, '/rides', { token: s.cus.token, body: b })).body.data!;
      await t.db('rides').where({ ride_number: r3.rideNumber }).update({ created_at: t.db.raw('NOW() - INTERVAL 2 HOUR') });
      await t.app.get(RidesService).sweep();
      assert.equal((await t.db('rides').where({ ride_number: r3.rideNumber }).first('status')).status, 'EXPIRED');
      await svc.captured(r3.rideNumber, 'cf_r3', fare);
      assert.equal(Number(await bal(s.cus.id)), before + 1 + Number(q.fare), 'money after expiry goes back');
    } finally {
      pay.gatewayReady = real;
    }
  });

  test('RD-16 call: customer ↔ his rider while the ride is on; a stranger never; nobody after it is over', async () => {
    await set('feature_support_chat_enabled', '1');
    await set('feature_voice_call_enabled', '1');
    const { s, a, ride } = await taken();
    const presence = t.app.get(PresenceService);
    const calls = t.app.get(CallService);
    const stranger = (await issueToken(t.app, await createCustomer(t.db))).accessToken;
    try {
      const c = (await post<{ id: number }>(t, `/chats/ride/${ride.rideNumber}`, { token: s.cus.token })).body.data!;
      assert.equal((await post(t, `/chats/${c.id}/call`, { token: s.cus.token })).status, 409, 'rider not online');
      presence.ping(a.id, true);
      presence.ping(s.cus.id, true);
      assert.equal((await post(t, `/chats/${c.id}/call`, { token: stranger })).status, 404);
      const x = await post<{ callId: string }>(t, `/chats/${c.id}/call`, { token: s.cus.token });
      assert.equal(x.status, 200, JSON.stringify(x.body));
      assert.equal((await post(t, `/calls/${x.body.data!.callId}/answer`, { token: stranger })).status, 404);
      assert.equal((await post(t, `/calls/${x.body.data!.callId}/answer`, { token: a.token })).status, 200);
      assert.equal((await post(t, `/calls/${x.body.data!.callId}/end`, { token: a.token, body: {} })).status, 200);
      const y = await post<{ callId: string }>(t, `/chats/${c.id}/call`, { token: a.token });
      assert.equal(y.status, 200, 'the rider can ring the customer too');
      await post(t, `/calls/${y.body.data!.callId}/end`, { token: a.token, body: {} });
      await post(t, `/rides/${ride.rideNumber}/cancel`, { token: s.cus.token, body: {} });
      assert.equal((await post(t, `/chats/${c.id}/call`, { token: s.cus.token })).status, 422, 'over');
    } finally {
      calls.reset();
      presence.reset();
    }
  });

  test('RD-17 every other vehicle: own switch and rate; a bike rider never sees them; papers past their date stop the rides', async () => {
    const s = await setup();
    const bike = await readyRider();
    for (const kind of ['AUTO', 'TAXI', 'SCOOTY', 'ERICKSHAW', 'BOLERO'] as const) {
      const body = { ...s.body, kind };
      await set(`ride_${kind.toLowerCase()}_enabled`, '0');
      assert.equal((await post(t, '/rides/quote', { body })).status, 422, `${kind} off`);
      await set(`ride_${kind.toLowerCase()}_enabled`, '1');
      assert.equal((await post(t, '/rides/quote', { body })).status, 422, 'switched on but no rate yet → still off');
      await set(`ride_rate_${kind.toLowerCase()}_per_km`, '12');
      const d = await readyRider(kind);
      const q = (await post<RideQuote>(t, '/rides/quote', { body })).body.data!;
      assert.equal(q.ridersOnline, 1);
      const r = (await post<RideView>(t, '/rides', { token: s.cus.token, body: { ...body, payMethod: 'WALLET', quotedFare: q.fare } })).body.data!;
      assert.equal((await get<{ offers: unknown[] }>(t, '/rider/rides', { token: bike.token })).body.data!.offers.length, 0);
      assert.equal((await post(t, `/rider/rides/${r.rideNumber}/accept`, { token: bike.token })).status >= 400, true);
      await t.db('ride_vehicle_docs').where({ rider_id: d.id, kind: 'INSURANCE' }).update({ expires_on: '2020-01-01' });
      assert.equal((await post(t, `/rider/rides/${r.rideNumber}/accept`, { token: d.token })).status, 422, 'insurance expired');
      await t.db('ride_vehicle_docs').where({ rider_id: d.id, kind: 'INSURANCE' }).update({ expires_on: '2030-01-01' });
      assert.equal((await post(t, `/rider/rides/${r.rideNumber}/accept`, { token: d.token })).status, 200);
      await post(t, `/rides/${r.rideNumber}/cancel`, { token: s.cus.token, body: {} });
    }
  });
});
