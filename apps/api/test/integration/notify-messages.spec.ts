import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { post, type TestApp, createTestApp, idemKey, toReadyForPickup } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCategory, createCustomer, createProduct, createServiceableAddress, createStaff, issueToken } from '../helpers/fixtures';

/** v2 P5c — order messages say when (IST) and who (names, never a phone number). */
describe('order notifications: time + names (P5c)', () => {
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
  const CLOCK = /\d{2}\/\d{2} \d{2}:\d{2}/;
  const body = async (userId: number, type: string): Promise<string> => String((await t.db('notifications').where({ user_id: userId, type }).orderBy('id', 'desc').first('body'))?.body ?? '');

  test('NOTE-01 placed → customer + admin; assigned → rider (customer name, shop) + customer (rider name); picked up → rider name', async () => {
    const admin = await createStaff(t.db, 'ADMIN', { globalAdmin: true });
    const rider = await createStaff(t.db, 'DELIVERY_BOY', { name: 'Sonu' });
    const cust = await createCustomer(t.db);
    const [adminTok, riderTok, custTok] = await Promise.all([admin, rider, cust].map(async (u) => (await issueToken(t.app, u)).accessToken));
    const addressId = await createServiceableAddress(t.db, cust.id);
    const cat = await createCategory(t.db, { vertical: 'GROCERY' });
    const p = await createProduct(t.db, cat.id, { price: '150.00', stockQty: 5 });
    const o = await post<{ orderNumber: string }>(t, '/orders', { token: custTok, idempotencyKey: idemKey(), body: { addressId, items: [{ productId: p.id, quantity: 1 }], paymentMethod: 'COD' } });
    assert.equal(o.status, 201, JSON.stringify(o.body));
    const no = o.body.data!.orderNumber;
    const placedC = await body(cust.id, 'order.placed');
    assert.match(placedC, CLOCK);
    assert.match(placedC, /30–60 मिनट/, 'slot named');
    const placedA = await body(admin.id, 'order.placed');
    assert.match(placedA, /Test Receiver/);
    assert.match(placedA, CLOCK);
    await toReadyForPickup(t, adminTok, no);
    assert.equal((await post(t, `/admin/orders/${no}/assign`, { token: adminTok, body: { riderId: rider.id } })).status, 201);
    const toRider = await body(rider.id, 'delivery.assigned');
    assert.match(toRider, /Test Receiver/);
    assert.match(toRider, /दुकान: (Fatanpur Bazaar|फतनपुर बाज़ार)/);
    assert.match(toRider, CLOCK);
    const toCust = await body(cust.id, 'delivery.assigned');
    assert.match(toCust, /^Sonu आपका ऑर्डर लाएंगे/);
    const a = await t.db('delivery_assignments').where({ rider_id: rider.id }).first('id');
    assert.equal((await post(t, `/delivery/assignments/${a.id}/accept`, { token: riderTok })).status < 300, true);
    assert.equal((await post(t, `/delivery/assignments/${a.id}/pickup`, { token: riderTok })).status < 300, true);
    const picked = await body(cust.id, 'order.picked_up');
    assert.match(picked, /^Sonu आपका सामान लेकर निकल गए हैं। · \d{2}\/\d{2} \d{2}:\d{2}$/);
    const all = (await t.db('notifications').pluck('body')).join(' ');
    assert.ok(!/\b(91)?\d{10}\b/.test(all), 'no phone number in any message');
  });
});
