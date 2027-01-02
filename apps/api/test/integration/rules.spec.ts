import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { istNow, fromMinute } from '@fb/shared-types';
import { del, get, patch, post, type TestApp, createTestApp, idemKey } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCategory, createCustomer, createProduct, createServiceableAddress, createStaff, createVillage, grantPermission, issueToken } from '../helpers/fixtures';

interface Quote {
  itemsTotal: string;
  deliveryFee: string;
  grandTotal: string;
  etaMinutes: number;
  cod?: { allowed: boolean; reasonHi?: string; until?: string };
  closedItems?: { productId: number; opensAt: string }[];
}

/** v2 P2.5a — A30 area rules, A31 COD rules, A53 item rules, end to end through quote and POST /orders. */
describe('area + payment + item rules (A30 / A31 / A53)', () => {
  let t: TestApp;
  before(async () => {
    t = await createTestApp();
  });
  after(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
    await t.db('cod_blackout_windows').delete();
    await t.db('localities').delete();
  });

  async function setup(price = '100.00') {
    const customer = await createCustomer(t.db, { phoneVerified: true });
    const { accessToken } = await issueToken(t.app, customer);
    const village = await createVillage(t.db, { isActive: true, distanceKm: 2 });
    const addressId = await createServiceableAddress(t.db, customer.id, { villageId: village.id });
    const cat = await createCategory(t.db);
    const p = await createProduct(t.db, cat.id, { price, mrp: price, stockQty: 50 });
    const owner = await createStaff(t.db, 'ADMIN', {});
    const admin = await issueToken(t.app, owner);
    return { customer, token: accessToken, village, addressId, cat, p, owner, adminToken: admin.accessToken };
  }
  const quote = (token: string, addressId: number, productId: number, paymentMethod = 'COD', quantity = 1) =>
    post<Quote>(t, '/orders/quote', { token, body: { addressId, items: [{ productId, quantity }], paymentMethod } });
  const bust = (): void => t.cache.delPrefix('');

  test('RULE-01 A30: village rule beats settings; ilaka beats village; NULL = from above; 0 = free', async () => {
    const s = await setup();
    await t.db('villages').where({ id: s.village.id }).update({ rule_delivery_fee: '15.00', rule_eta_minutes: 120 });
    bust();
    let q = (await quote(s.token, s.addressId, s.p.id)).body.data as Quote;
    assert.equal(q.deliveryFee, '15.00');
    assert.equal(q.etaMinutes, 120);
    const [lid] = await t.db('localities').insert({ village_id: s.village.id, name: 'Purab Tola', rule_delivery_fee: '0.00', rule_eta_minutes: null });
    await t.db('addresses').where({ id: s.addressId }).update({ locality_id: lid });
    bust();
    q = (await quote(s.token, s.addressId, s.p.id)).body.data as Quote;
    assert.equal(q.deliveryFee, '0.00', 'ilaka fee 0 = free');
    assert.equal(q.etaMinutes, 120, 'ilaka eta NULL → village');
  });

  test('RULE-02 A30: min order from the village rule → quote and POST /orders refuse below it', async () => {
    const s = await setup('100.00');
    await t.db('villages').where({ id: s.village.id }).update({ rule_min_order: '250.00' });
    bust();
    const q = await quote(s.token, s.addressId, s.p.id);
    assert.equal(q.status, 422);
    assert.equal(q.body.error?.code, 'MIN_ORDER_NOT_MET');
    const o = await post(t, '/orders', { token: s.token, idempotencyKey: idemKey(), body: { addressId: s.addressId, items: [{ productId: s.p.id, quantity: 1 }], paymentMethod: 'COD' } });
    assert.equal(o.status, 422);
    assert.equal((await quote(s.token, s.addressId, s.p.id, 'COD', 3)).status, 200, '₹300 ≥ ₹250');
  });

  test('RULE-03 A31: a COD-off window covering now → quote says why and until when; COD order refused; online fine', async () => {
    const s = await setup();
    const now = istNow();
    await t.db('cod_blackout_windows').insert({ start_time: `${fromMinute((now.minute + 1440 - 30) % 1440)}:00`, end_time: `${fromMinute((now.minute + 60) % 1440)}:00`, days_mask: 127 });
    bust();
    const q = (await quote(s.token, s.addressId, s.p.id, 'UPI')).body.data as Quote;
    assert.equal(q.cod?.allowed, false);
    assert.equal(q.cod?.until, fromMinute((now.minute + 60) % 1440));
    assert.match(q.cod?.reasonHi ?? '', /बजे से फिर चालू/);
    const c = await quote(s.token, s.addressId, s.p.id, 'COD');
    assert.equal(c.status, 422);
    assert.match(c.body.error?.message ?? '', /कैश ऑन डिलीवरी बंद/);
  });

  test('RULE-04 A31 / A53: category COD off → COD refused with that item named; area COD off → area reason', async () => {
    const s = await setup();
    await t.db('categories').where({ id: s.cat.id }).update({ cod_enabled: 0 });
    bust();
    let q = (await quote(s.token, s.addressId, s.p.id, 'UPI')).body.data as Quote;
    assert.equal(q.cod?.allowed, false);
    assert.match(q.cod?.reasonHi ?? '', /कैश ऑन डिलीवरी नहीं/);
    // the product's own setting wins over its category
    await t.db('products').where({ id: s.p.id }).update({ cod_enabled: 1 });
    bust();
    q = (await quote(s.token, s.addressId, s.p.id, 'UPI')).body.data as Quote;
    assert.equal(q.cod?.allowed, true);
    await t.db('villages').where({ id: s.village.id }).update({ rule_cod_enabled: 0 });
    bust();
    q = (await quote(s.token, s.addressId, s.p.id, 'UPI')).body.data as Quote;
    assert.equal(q.cod?.allowed, false);
    assert.match(q.cod?.reasonHi ?? '', /इलाके/);
  });

  test('RULE-05 A53: category closed now → closedItems with opensAt; item eta longer than area → shown', async () => {
    const s = await setup();
    const now = istNow();
    const open = fromMinute((now.minute + 120) % 1440);
    const close = fromMinute((now.minute + 240) % 1440);
    await t.db('categories').where({ id: s.cat.id }).update({ open_time: `${open}:00`, close_time: `${close}:00`, eta_minutes: 480 });
    bust();
    const q = (await quote(s.token, s.addressId, s.p.id)).body.data as Quote;
    assert.deepEqual(q.closedItems, [{ productId: s.p.id, opensAt: open }]);
    assert.equal(q.etaMinutes, 480);
  });

  test('RULE-06 admin: village rules, ilake and COD windows — permissions and audit', async () => {
    const s = await setup();
    // villages.manage holder edits rules + ilake
    const r1 = await patch(t, `/admin/villages/${s.village.id}`, { token: s.adminToken, body: { ruleMinOrder: '99.00', ruleCodEnabled: false } });
    assert.equal(r1.status, 200, JSON.stringify(r1.body));
    const row = await t.db('villages').where({ id: s.village.id }).first('rule_min_order', 'rule_cod_enabled');
    assert.equal(String(row.rule_min_order), '99.00');
    assert.equal(Number(row.rule_cod_enabled), 0);
    const add = await post<{ id: number }>(t, `/admin/villages/${s.village.id}/localities`, { token: s.adminToken, body: { name: 'Pachhim Tola', ruleEtaMinutes: 60 } });
    assert.equal(add.status, 201, JSON.stringify(add.body));
    const list = await get<{ name: string; ruleEtaMinutes: number }[]>(t, `/admin/villages/${s.village.id}/localities`, { token: s.adminToken });
    assert.equal(list.body.data?.[0]?.ruleEtaMinutes, 60);
    // COD windows: settings.manage (ADMIN); supervisor without it → 403
    const w = await post<{ id: number }>(t, '/admin/cod-windows', { token: s.adminToken, body: { start: '22:00', end: '02:00', labelHi: 'रात' } });
    assert.equal(w.status, 201, JSON.stringify(w.body));
    assert.equal((await post(t, '/admin/cod-windows', { token: s.adminToken, body: { start: '10:00', end: '10:00' } })).status, 400);
    const sup = await createStaff(t.db, 'SUPERVISOR', {});
    const st = await issueToken(t.app, sup);
    assert.equal((await post(t, '/admin/cod-windows', { token: st.accessToken, body: { start: '20:00', end: '22:00' } })).status, 403);
    const cust = await issueToken(t.app, s.customer);
    assert.equal((await patch(t, `/admin/villages/${s.village.id}`, { token: cust.accessToken, body: { ruleMinOrder: '1.00' } })).status, 403);
    assert.equal((await del(t, `/admin/cod-windows/${w.body.data?.id}`, { token: s.adminToken })).status, 200);
    const actions = (await t.db('audit_logs').whereIn('action', ['locality.create', 'cod_window.create', 'cod_window.delete']).pluck('action')) as string[];
    assert.deepEqual(actions.sort(), ['cod_window.create', 'cod_window.delete', 'locality.create']);
    // category rules endpoint: half a pair refused
    assert.equal((await patch(t, `/admin/categories/${s.cat.id}/rules`, { token: s.adminToken, body: { openTime: '08:00' } })).status, 400);
    assert.equal((await patch(t, `/admin/categories/${s.cat.id}/rules`, { token: s.adminToken, body: { openTime: '08:00', closeTime: '20:00', codEnabled: false } })).status, 200);
    // a supervisor with categories.manage could; without it → 403
    assert.equal((await patch(t, `/admin/categories/${s.cat.id}/rules`, { token: st.accessToken, body: { codEnabled: true } })).status, 403);
    await grantPermission(t.db, sup.id, 'categories.manage', true, s.owner.id);
    bust();
    assert.equal((await patch(t, `/admin/categories/${s.cat.id}/rules`, { token: st.accessToken, body: { codEnabled: true } })).status, 200);
  });

  test('RULE-07 picker shows the same rule values the quote uses (minOrder + eta)', async () => {
    const s = await setup();
    await t.db('villages').where({ id: s.village.id }).update({ rule_min_order: '150.00', rule_eta_minutes: 45 });
    bust();
    const r = await get<{ villages: { id: number; minOrder?: string; etaMinutes: number }[] }>(t, '/service-area/villages');
    const v = r.body.data?.villages.find((x) => x.id === s.village.id);
    assert.equal(v?.minOrder, '150.00');
    assert.equal(v?.etaMinutes, 45);
  });
});
