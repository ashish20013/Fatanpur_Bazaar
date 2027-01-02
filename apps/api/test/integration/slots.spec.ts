import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { QuoteResponse } from '@fb/shared-types';
import { get, patch, post, type TestApp, createTestApp, idemKey } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCategory, createCustomer, createProduct, createStaff, createVillage, issueToken } from '../helpers/fixtures';

/** v2 P5a — delivery slots (A38) + category slot sets (A54, building material 8 h / 24 h). */
describe('delivery slots (P5a)', () => {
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

  async function setup(villageEta = 45) {
    const cust = await createCustomer(t.db);
    const token = (await issueToken(t.app, cust)).accessToken;
    const v = await createVillage(t.db, { etaMinutes: villageEta, deliveryFee: '20.00', distanceKm: 2 });
    await t.db('villages').where({ id: v.id }).update({ rule_eta_minutes: villageEta }); // A30 village rule
    const [addressId] = await t.db('addresses').insert({ user_id: cust.id, village_id: v.id, receiver_name: 'R', phone: '919000000001', line1: 'Ward 4', latitude: 25.742, longitude: 81.954, is_default: 1 });
    const grocery = await createCategory(t.db, { vertical: 'GROCERY' });
    const building = await createCategory(t.db, { vertical: 'GROCERY' });
    const atta = await createProduct(t.db, grocery.id, { price: '200.00', stockQty: 50 });
    const cement = await createProduct(t.db, building.id, { price: '400.00', stockQty: 50 });
    const admin = (await issueToken(t.app, await createStaff(t.db, 'ADMIN', { globalAdmin: true }))).accessToken;
    return { token, addressId: addressId as number, atta, cement, building, admin };
  }
  const quote = (s: Awaited<ReturnType<typeof setup>>, items: { productId: number; quantity: number }[], slotId?: number) =>
    post<QuoteResponse>(t, '/orders/quote', { token: s.token, body: { addressId: s.addressId, items, paymentMethod: 'COD', ...(slotId ? { slotId } : {}) } });

  test('SLOT-01 default set: 30–60 picked, every slot that can be kept is offered, area fee stays', async () => {
    const s = await setup(45);
    const q = await quote(s, [{ productId: s.atta.id, quantity: 1 }]);
    assert.equal(q.status, 200, JSON.stringify(q.body));
    const sl = q.body.data!.slots!;
    assert.deepEqual(sl.options.map((o) => o.labelHi), ['30–60 मिनट', '2 घंटे में', '4 घंटे में', '6 घंटे में']);
    assert.equal(sl.options.find((o) => o.id === sl.selectedId)!.labelHi, '30–60 मिनट');
    assert.equal(q.body.data!.deliveryFee, '20.00');
  });

  test('SLOT-02 a village 90 min away never sees "30–60 मिनट"; asking for it is refused', async () => {
    const s = await setup(90);
    const q = await quote(s, [{ productId: s.atta.id, quantity: 1 }]);
    const sl = q.body.data!.slots!;
    assert.deepEqual(sl.options.map((o) => o.labelHi), ['2 घंटे में', '4 घंटे में', '6 घंटे में']);
    assert.equal(sl.options.find((o) => o.id === sl.selectedId)!.labelHi, '2 घंटे में');
    const fast = (await t.db('delivery_slots').where({ label_hi: '30–60 मिनट' }).first('id')).id;
    assert.equal((await quote(s, [{ productId: s.atta.id, quantity: 1 }], fast)).status, 422);
  });

  test('SLOT-03 building material: 8 h / 24 h only (whole cart), 24 h = ₹0 delivery, order keeps the promise', async () => {
    const s = await setup(45);
    const set = await get<{ sets: { id: number; code: string }[] }>(t, '/admin/slots', { token: s.admin });
    const bm = set.body.data!.sets.find((x) => x.code === 'building')!;
    assert.equal((await patch(t, `/admin/categories/${s.building.id}/slot-set`, { token: s.admin, body: { slotSetId: bm.id } })).status, 200);
    const q = await quote(s, [{ productId: s.atta.id, quantity: 1 }, { productId: s.cement.id, quantity: 1 }]);
    const sl = q.body.data!.slots!;
    assert.deepEqual(sl.options.map((o) => o.labelHi), ['8 घंटे में', '24 घंटे में']);
    assert.equal(q.body.data!.deliveryFee, '20.00', '8 h = normal delivery charge');
    const slow = sl.options.find((o) => o.labelHi === '24 घंटे में')!;
    const q2 = await quote(s, [{ productId: s.cement.id, quantity: 1 }], slow.id);
    assert.equal(q2.body.data!.deliveryFee, '0.00', '24 h slot: its own charge (₹0)');
    const o = await post<{ orderNumber: string }>(t, '/orders', { token: s.token, idempotencyKey: idemKey(), body: { addressId: s.addressId, items: [{ productId: s.cement.id, quantity: 1 }], paymentMethod: 'COD', slotId: slow.id } });
    assert.equal(o.status, 201, JSON.stringify(o.body));
    const row = await t.db('orders').where({ order_number: o.body.data!.orderNumber }).first('slot_id', 'slot_label', 'delivery_fee', t.db.raw('TIMESTAMPDIFF(MINUTE, NOW(), promised_by) AS mins'));
    assert.deepEqual([row.slot_id, row.slot_label, row.delivery_fee], [slow.id, '24 घंटे में', '0.00']);
    assert.ok(Number(row.mins) >= 1435 && Number(row.mins) <= 1440, String(row.mins));
    const d = await get<{ slotLabel: string; promisedBy: string }>(t, `/orders/${o.body.data!.orderNumber}`, { token: s.token });
    assert.equal(d.body.data!.slotLabel, '24 घंटे में');
    assert.match(d.body.data!.promisedBy, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  });

  test('SLOT-04 admin: add/edit/switch off, min>max refused, "needs admin" slot flags the order, audit, customer 403', async () => {
    const s = await setup(45);
    const sets = (await get<{ sets: { id: number; code: string; slots: { id: number; labelHi: string }[] }[] }>(t, '/admin/slots', { token: s.admin })).body.data!.sets;
    const std = sets.find((x) => x.code === 'standard')!;
    const bad = await post(t, '/admin/slots', { token: s.admin, body: { slotSetId: std.id, labelHi: 'शाम 6–8', labelEn: 'Evening', minMinutes: 300, maxMinutes: 120, fee: null, isDefault: false, isActive: true, requiresAdmin: true, sortOrder: 9 } });
    assert.equal(bad.status, 422);
    const add = await post<{ id: number }>(t, '/admin/slots', { token: s.admin, body: { slotSetId: std.id, labelHi: 'शाम 6–8', labelEn: 'Evening', minMinutes: 120, maxMinutes: 600, fee: '30.00', isDefault: false, isActive: true, requiresAdmin: true, sortOrder: 9 } });
    assert.equal(add.status, 201, JSON.stringify(add.body));
    const o = await post<{ orderNumber: string }>(t, '/orders', { token: s.token, idempotencyKey: idemKey(), body: { addressId: s.addressId, items: [{ productId: s.atta.id, quantity: 1 }], paymentMethod: 'COD', slotId: add.body.data!.id } });
    assert.equal(o.status, 201, JSON.stringify(o.body));
    const row = await t.db('orders').where({ order_number: o.body.data!.orderNumber }).first('slot_needs_admin', 'delivery_fee');
    assert.deepEqual([Number(row.slot_needs_admin), row.delivery_fee], [1, '30.00']);
    assert.equal(Number((await t.db('notifications').where({ type: 'order.slot' }).count({ n: '*' }))[0].n) >= 1, true);
    const twoH = std.slots.find((x) => x.labelHi === '2 घंटे में')!;
    assert.equal((await patch(t, `/admin/slots/${twoH.id}`, { token: s.admin, body: { isActive: false } })).status, 200);
    const q = await quote(s, [{ productId: s.atta.id, quantity: 1 }]);
    assert.ok(!q.body.data!.slots!.options.some((x) => x.labelHi === '2 घंटे में'), 'switched-off slot gone');
    assert.equal(Number((await t.db('audit_logs').whereIn('action', ['slot.create', 'slot.update']).count({ n: '*' }))[0].n), 2);
    assert.equal((await get(t, '/admin/slots', { token: s.token })).status, 403);
  });
});
