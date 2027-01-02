import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { TrackingSnapshot } from '@fb/shared-types';
import { get, post, type TestApp, createTestApp, idemKey } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { DeliveryService } from '../../src/modules/delivery/delivery.service';
import { EscalationsService } from '../../src/modules/escalations/escalations.service';
import { AlertsService } from '../../src/modules/alerts/alerts.service';
import { createCategory, createCustomer, createProduct, createServiceableAddress, createStaff, createVillage, issueToken } from '../helpers/fixtures';

/**
 * Broadcast model (Option A). An order drops into a shared pool the moment it is confirmed; any
 * on-duty rider takes it himself, no admin step. These tests pin the parts that matter: the pool
 * contents, the race when two riders tap together, and the guards (duty, order already taken).
 */
interface PlaceResult {
  orderNumber: string;
  status: string;
}
interface PoolRow {
  orderNumber: string;
  itemCount: number;
  collectAmount: string;
  paymentMethod: string;
}

describe('delivery pool (broadcast + self-claim)', () => {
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

  async function confirmedCodOrder(): Promise<{ orderNumber: string }> {
    const customer = await createCustomer(t.db);
    const { accessToken } = await issueToken(t.app, customer);
    const village = await createVillage(t.db, { isActive: true, distanceKm: 2 });
    const addressId = await createServiceableAddress(t.db, customer.id, { villageId: village.id });
    const cat = await createCategory(t.db);
    const p = await createProduct(t.db, cat.id, { price: '100.00', mrp: '100.00', stockQty: 10 });
    const res = await post<PlaceResult>(t, '/orders', { token: accessToken, idempotencyKey: idemKey(), body: { addressId, items: [{ productId: p.id, quantity: 2 }], paymentMethod: 'COD' } });
    assert.equal(res.status, 201, JSON.stringify(res.body.error));
    assert.equal(res.body.data?.status, 'CONFIRMED');
    return { orderNumber: res.body.data!.orderNumber };
  }

  test('POOL: a confirmed COD order appears in the pool, then a rider claims it', async () => {
    const { orderNumber } = await confirmedCodOrder();
    const rider = await createStaff(t.db, 'DELIVERY_BOY', { isAvailable: true });
    const { accessToken } = await issueToken(t.app, rider);

    const pool = await get<PoolRow[]>(t, '/delivery/pool', { token: accessToken });
    assert.equal(pool.status, 200);
    const row = pool.body.data?.find((o) => o.orderNumber === orderNumber);
    assert.ok(row, 'order should be in the pool');
    assert.equal(row?.itemCount, 1);
    assert.equal(row?.collectAmount, '200.00'); // 2 × ₹100, COD
    assert.equal(row?.paymentMethod, 'COD');

    const claim = await post(t, `/delivery/claim/${orderNumber}`, { token: accessToken });
    assert.equal(claim.status, 200, JSON.stringify(claim.body.error));

    const order = await t.db('orders').where({ order_number: orderNumber }).first('status');
    assert.equal(order.status, 'ASSIGNED');
    const a = await t.db('delivery_assignments').where({ order_id: (await t.db('orders').where({ order_number: orderNumber }).first('id')).id });
    assert.equal(a.length, 1);
    assert.equal(a[0].status, 'ACCEPTED');
    assert.equal(a[0].rider_id, rider.id);
    assert.ok(/^\d{4}$/.test(a[0].delivery_otp), 'self-claim issues the 4-digit delivery code');

    // claimed → gone from the pool
    const after2 = await get<PoolRow[]>(t, '/delivery/pool', { token: accessToken });
    assert.ok(!after2.body.data?.some((o) => o.orderNumber === orderNumber), 'claimed order leaves the pool');
  });

  test('POOL: two riders claim the same order together → exactly one wins (race-safe)', async () => {
    const { orderNumber } = await confirmedCodOrder();
    const r1 = await createStaff(t.db, 'DELIVERY_BOY', { isAvailable: true });
    const r2 = await createStaff(t.db, 'DELIVERY_BOY', { isAvailable: true });
    const [t1, t2] = await Promise.all([issueToken(t.app, r1), issueToken(t.app, r2)]);

    const [a, b] = await Promise.all([
      post(t, `/delivery/claim/${orderNumber}`, { token: t1.accessToken }),
      post(t, `/delivery/claim/${orderNumber}`, { token: t2.accessToken }),
    ]);
    const wins = [a, b].filter((r) => r.status === 200).length;
    const conflicts = [a, b].filter((r) => r.status === 409).length;
    assert.equal(wins, 1, 'exactly one claim succeeds');
    assert.equal(conflicts, 1, 'the loser gets a clean 409');

    const active = await t.db('delivery_assignments')
      .join('orders', 'orders.id', 'delivery_assignments.order_id')
      .where('orders.order_number', orderNumber)
      .whereIn('delivery_assignments.status', ['OFFERED', 'ACCEPTED', 'PICKED_UP']);
    assert.equal(active.length, 1, 'only one active assignment ever exists');
  });

  test('POOL: an order escalated to the admin is recorded (C155) and closed as CLAIMED when a rider takes it', async () => {
    const { orderNumber } = await confirmedCodOrder();
    await createStaff(t.db, 'ADMIN', { globalAdmin: true, name: 'Ops' });
    const alerts = t.app.get(AlertsService);
    await alerts.escalate(orderNumber, 'NO_RIDER');
    await alerts.escalate(orderNumber, 'NO_RIDER'); // same wait → still one row
    const rows = await t.db('escalations').where({ kind: 'ORDER_RIDER', ref_label: orderNumber });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].cause, 'NO_RIDER');
    assert.equal(rows[0].open_slot, 1);
    const rider = await createStaff(t.db, 'DELIVERY_BOY', { isAvailable: true });
    const { accessToken } = await issueToken(t.app, rider);
    assert.equal((await post(t, `/delivery/claim/${orderNumber}`, { token: accessToken })).status, 200);
    let closed = await t.db('escalations').where({ id: rows[0].id }).first();
    for (let i = 0; i < 20 && closed.open_slot !== null; i++) {
      await new Promise((r) => setTimeout(r, 50));
      closed = await t.db('escalations').where({ id: rows[0].id }).first();
    }
    assert.equal(closed.resolution, 'CLAIMED');
    assert.equal(closed.open_slot, null);
  });

  test('POOL: the 5-minute sweep leaves a waiting order open and closes one that has a rider', async () => {
    const { orderNumber } = await confirmedCodOrder();
    await createStaff(t.db, 'ADMIN', { globalAdmin: true, name: 'Ops' });
    await t.app.get(AlertsService).escalate(orderNumber, 'NO_RIDER');
    assert.ok(await t.db('escalations').where({ kind: 'ORDER_RIDER', ref_label: orderNumber, open_slot: 1 }).first('id'));
    const sweep = () => t.app.get(EscalationsService).sweep();
    assert.equal(await sweep(), 'closed 0');

    const order = await t.db('orders').where({ order_number: orderNumber }).first('id');
    const rider = await createStaff(t.db, 'DELIVERY_BOY', { isAvailable: true });
    await t.db('delivery_assignments').insert({ order_id: order.id, rider_id: rider.id, job_type: 'DELIVERY', status: 'ACCEPTED', offered_at: new Date(), accepted_at: new Date() });
    assert.equal(await sweep(), 'closed 1');
    const row = await t.db('escalations').where({ kind: 'ORDER_RIDER', ref_id: order.id }).first('resolution', 'open_slot');
    assert.deepEqual([row.resolution, row.open_slot], ['ASSIGNED', null]);
  });

  test('POOL: an order nobody took stops ringing after the panel hours, and stays quiet once someone is arranging it', async () => {
    const admin = await createStaff(t.db, 'ADMIN', { globalAdmin: true, name: 'Ops' });
    const alerts = t.app.get(AlertsService);
    await createStaff(t.db, 'DELIVERY_BOY', { isAvailable: true }); // with nobody on duty the order also escalates by itself, at the same moment
    const forgotten = await confirmedCodOrder();
    assert.equal(await alerts.escalate(forgotten.orderNumber, 'TIMEOUT'), false, 'its rings are not over yet');
    const poolSince = (min: number) => t.db('orders').where({ order_number: forgotten.orderNumber }).update({ pool_since: t.db.raw('NOW() - INTERVAL ? MINUTE', [min]) });
    await poolSince(5);
    assert.equal(await alerts.escalate(forgotten.orderNumber, 'TIMEOUT'), true, 'nobody took it: the admin');
    await t.db('notifications').where('type', 'alert.order_unassigned').del();
    await t.db('orders').where({ order_number: forgotten.orderNumber }).update({ placed_at: t.db.raw('NOW() - INTERVAL 7 HOUR'), confirmed_at: t.db.raw('NOW() - INTERVAL 7 HOUR'), ready_at: null });
    assert.equal(await alerts.escalate(forgotten.orderNumber, 'TIMEOUT'), false, 'seven hours old: no more ringing');
    assert.ok((await alerts.unassigned()).some((o) => o.orderNumber === forgotten.orderNumber), 'it is still on the board');

    await t.db('orders').where({ order_number: forgotten.orderNumber }).update({ ready_at: t.db.fn.now(), pool_since: t.db.raw('NOW() - INTERVAL 5 MINUTE') });
    assert.equal(await alerts.escalate(forgotten.orderNumber, 'TIMEOUT'), true, 'packed just now: the wait starts at packing');

    const claimed = await confirmedCodOrder();
    const { accessToken } = await issueToken(t.app, admin);
    assert.equal((await post(t, `/admin/alerts/unassigned/${claimed.orderNumber}/arrange`, { token: accessToken })).status < 300, true);
    assert.equal(await alerts.escalate(claimed.orderNumber, 'TIMEOUT'), false, 'someone said they are on it');
  });

  test('POOL: an off-duty rider cannot claim', async () => {
    const { orderNumber } = await confirmedCodOrder();
    const rider = await createStaff(t.db, 'DELIVERY_BOY', { isAvailable: false });
    const { accessToken } = await issueToken(t.app, rider);
    const claim = await post(t, `/delivery/claim/${orderNumber}`, { token: accessToken });
    assert.notEqual(claim.status, 200);
    const order = await t.db('orders').where({ order_number: orderNumber }).first('status');
    assert.equal(order.status, 'CONFIRMED', 'order stays in the pool');
  });

  test('POOL: a claimed order cannot be claimed again (409 no-longer-available)', async () => {
    const { orderNumber } = await confirmedCodOrder();
    const r1 = await createStaff(t.db, 'DELIVERY_BOY', { isAvailable: true });
    const r2 = await createStaff(t.db, 'DELIVERY_BOY', { isAvailable: true });
    const t1 = await issueToken(t.app, r1);
    const t2 = await issueToken(t.app, r2);
    const first = await post(t, `/delivery/claim/${orderNumber}`, { token: t1.accessToken });
    assert.equal(first.status, 200);
    const second = await post(t, `/delivery/claim/${orderNumber}`, { token: t2.accessToken });
    assert.equal(second.status, 409);
  });

  test('POOL: admin manual assign still works and takes the order out of the pool', async () => {
    const { orderNumber } = await confirmedCodOrder();
    const admin = await createStaff(t.db, 'ADMIN', { globalAdmin: true });
    const rider = await createStaff(t.db, 'DELIVERY_BOY', { isAvailable: true });
    const adminTok = await issueToken(t.app, admin);
    const riderTok = await issueToken(t.app, rider);

    const assign = await post(t, `/admin/orders/${orderNumber}/assign`, { token: adminTok.accessToken, body: { riderId: rider.id } });
    assert.equal(assign.status, 201, JSON.stringify(assign.body.error));
    const order = await t.db('orders').where({ order_number: orderNumber }).first('status');
    assert.equal(order.status, 'ASSIGNED');

    const pool = await get<PoolRow[]>(t, '/delivery/pool', { token: riderTok.accessToken });
    assert.ok(!pool.body.data?.some((o) => o.orderNumber === orderNumber), 'assigned order is not claimable');
    const claim = await post(t, `/delivery/claim/${orderNumber}`, { token: riderTok.accessToken });
    assert.equal(claim.status, 409);
  });

  test('POOL C244: ours first; not taken in time → it opens to ride-only riders and rings them; given back → ours again', async () => {
    const delivery = t.app.get(DeliveryService);
    const ours = await createStaff(t.db, 'DELIVERY_BOY', { isAvailable: true });
    const out = await createStaff(t.db, 'DELIVERY_BOY', { isAvailable: true });
    await t.db('staff_profiles').where({ user_id: out.id }).update({ ride_only: 1 });
    // the order comes after its riders: placement rings them by itself, whenever it gets to it
    const { orderNumber } = await confirmedCodOrder();
    const tok = (await issueToken(t.app, out)).accessToken;
    const oursTok = (await issueToken(t.app, ours)).accessToken;
    await delivery.announceToPool(orderNumber); // placement does this a moment after its answer
    const row = () => t.db('orders').where({ order_number: orderNumber }).first();
    const rung = async (id: number): Promise<number> => Number((await t.db('notifications').where({ user_id: id, type: 'pool.new' }).count({ n: '*' }))[0]!.n);
    const seen = async (token: string): Promise<boolean> => (await get<PoolRow[]>(t, '/delivery/pool', { token })).body.data!.some((o) => o.orderNumber === orderNumber);
    assert.deepEqual([await seen(oursTok), await seen(tok)], [true, false]);
    assert.equal((await post(t, `/delivery/claim/${orderNumber}`, { token: tok })).status, 409, 'not his turn yet');
    assert.equal(await delivery.callOutside(), 0, 'just came');
    assert.deepEqual([await rung(ours.id) > 0, await rung(out.id)], [true, 0]);
    await t.db('orders').where({ order_number: orderNumber }).update({ pool_since: t.db.raw('NOW() - INTERVAL 5 MINUTE') });
    assert.equal(await delivery.callOutside(), 1);
    assert.equal(await delivery.callOutside(), 0, 'opened once');
    assert.equal(await rung(out.id), 1, 'his phone rings');
    assert.deepEqual([await seen(oursTok), await seen(tok)], [true, true], 'ours may still take it');
    const claim = await post<{ assignmentId: number }>(t, `/delivery/claim/${orderNumber}`, { token: tok });
    assert.equal(claim.status, 200, JSON.stringify(claim.body));
    assert.equal((await post(t, `/delivery/assignments/${claim.body.data!.assignmentId}/reject`, { token: tok, body: { reason: 'गाड़ी ख़राब' } })).status, 200);
    assert.equal((await row()).outside_at, null);
    assert.equal(await seen(tok), false, 'ours are asked first again');
    // nobody of ours on duty: the others are asked at once
    await t.db('staff_profiles').where({ user_id: ours.id }).update({ is_available: 0 });
    assert.equal(await delivery.callOutside(), 1);
    // a shut shop's order waits for its opening
    const later = await confirmedCodOrder();
    await delivery.announceToPool(later.orderNumber);
    await t.db('orders').where({ order_number: later.orderNumber }).update({ starts_at: t.db.raw('NOW() + INTERVAL 5 HOUR') });
    assert.equal(await delivery.callOutside(), 0);
  });

  test('POOL C299: four rings a minute apart, then the admin; all of ours busy → the outside riders at once', async () => {
    const delivery = t.app.get(DeliveryService);
    const alerts = t.app.get(AlertsService);
    await createStaff(t.db, 'ADMIN', { globalAdmin: true });
    const [a, b, out] = [await createStaff(t.db, 'DELIVERY_BOY', { isAvailable: true }), await createStaff(t.db, 'DELIVERY_BOY', { isAvailable: true }), await createStaff(t.db, 'DELIVERY_BOY', { isAvailable: true })];
    await t.db('staff_profiles').where({ user_id: out.id }).update({ ride_only: 1 });
    const { orderNumber } = await confirmedCodOrder();
    await delivery.announceToPool(orderNumber);
    const n = async (id: number, type: string): Promise<number> => Number((await t.db('notifications').where({ user_id: id, type }).count({ n: '*' }))[0]!.n);
    const waited = async (sec: number): Promise<void> => {
      await t.db('orders').where({ order_number: orderNumber }).update({ pool_since: t.db.raw('NOW() - INTERVAL ? SECOND', [sec]) });
      await t.db('request_rings').update({ since: t.db.raw('(SELECT pool_since FROM orders WHERE order_number = ?)', [orderNumber]) });
      await Promise.all([delivery.ringPool(), delivery.ringPool()]);
      await alerts.sweep();
    };
    const esc = async (): Promise<boolean> => Boolean(await t.db('escalations').where({ kind: 'ORDER_RIDER', ref_label: orderNumber }).first('id'));
    const rings: number[] = [];
    for (const s of [30, 70, 130, 190]) {
      await waited(s);
      rings.push(await n(a.id, 'alert.incoming_order'));
      assert.equal(await esc(), false, `${s} s`);
    }
    assert.deepEqual(rings, [1, 2, 3, 4]);
    await waited(245);
    assert.equal(await esc(), true, 'the fifth turn is the admin’s');
    assert.equal(await n(a.id, 'alert.incoming_order'), 4);
    // a second order: both of ours say no
    const second = (await confirmedCodOrder()).orderNumber;
    await delivery.announceToPool(second);
    const before = await n(out.id, 'pool.new');
    const say = async (u: { id: number }) => post<{ escalated: boolean }>(t, `/delivery/decline/${second}`, { token: (await issueToken(t.app, u as never)).accessToken, body: { reason: 'व्यस्त' } });
    assert.equal((await say(out)).status, 404, 'an outside rider cannot refuse what he was not asked');
    assert.equal((await say(a)).status, 200);
    assert.equal(await n(out.id, 'pool.new'), before);
    assert.equal((await say(b)).body.data!.escalated, false);
    assert.equal(await n(out.id, 'pool.new'), before + 1, 'his phone rings now, not after two minutes');
    assert.equal((await say(out)).body.data!.escalated, true, 'nobody at all: the admin');
    // a finished order takes no more answers
    const late = await t.db('delivery_assignments').where({ status: 'REJECTED' }).count({ n: '*' });
    await t.db('orders').where({ order_number: second }).update({ status: 'DELIVERED' });
    const c = await createStaff(t.db, 'DELIVERY_BOY', { isAvailable: true });
    assert.equal((await say(c)).status, 409);
    assert.deepEqual(await t.db('delivery_assignments').where({ status: 'REJECTED' }).count({ n: '*' }), late);
  });

  test('POOL C246: two orders in one bag — one position from the phone, both customers see it, exactly', async () => {
    const [x, y] = [await confirmedCodOrder(), await confirmedCodOrder()];
    const rider = await createStaff(t.db, 'DELIVERY_BOY', { isAvailable: true });
    const token = (await issueToken(t.app, rider)).accessToken;
    const send = (lat: number, lng: number) => post<{ active: number }>(t, '/rider/position', { token, body: { lat, lng, accuracy: 9, ts: Date.now() } });
    assert.equal((await send(25.7421234, 81.9543217)).body.data!.active, 0);
    for (const o of [x, y]) assert.equal((await post(t, `/delivery/claim/${o.orderNumber}`, { token })).status, 200);
    assert.equal((await get<{ active: number }>(t, '/rider/position', { token })).body.data!.active, 2);
    assert.equal((await send(25.7421234, 81.9543217)).body.data!.active, 2);
    for (const o of [x, y]) {
      const owner = await t.db('orders').where({ order_number: o.orderNumber }).first('customer_id');
      const c = (await issueToken(t.app, await t.db('users').where({ id: owner.customer_id }).first())).accessToken;
      const s = (await get<TrackingSnapshot>(t, `/orders/${o.orderNumber}/track`, { token: c })).body.data!;
      assert.deepEqual([s.lat, s.lng, s.isLive], [25.7421234, 81.9543217, true]);
    }
    const c = await createCustomer(t.db);
    assert.equal((await post(t, '/rider/position', { token: (await issueToken(t.app, c)).accessToken, body: { lat: 25.7, lng: 81.9, ts: Date.now() } })).status, 403);
  });
});
