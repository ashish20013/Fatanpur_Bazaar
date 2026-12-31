import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { SellerHome, SellerTask } from '@fb/shared-types';
import { get, post, type TestApp, createTestApp, idemKey } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { RingsService } from '../../src/modules/escalations/rings.service';
import { createCategory, createCustomer, createProduct, createServiceableAddress, createStaff, createVillage, issueToken, setSetting } from '../helpers/fixtures';
import { DeliveryService } from '../../src/modules/delivery/delivery.service';
import { SellerService } from '../../src/modules/seller/seller.service';
import { EscalationsService } from '../../src/modules/escalations/escalations.service';

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** v2 P7a — a shop packs its part before the rider pool sees the order (A41, A55). */
describe('shop packing (P7a)', () => {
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

  async function setup(): Promise<{ no: string; orderId: number; sellerTok: string; otherTok: string; riderTok: string; custTok: string; sellerId: number }> {
    const customer = await createCustomer(t.db);
    const custTok = (await issueToken(t.app, customer)).accessToken;
    const village = await createVillage(t.db, { isActive: true, distanceKm: 2 });
    const addressId = await createServiceableAddress(t.db, customer.id, { villageId: village.id });
    const cat = await createCategory(t.db);
    const p1 = await createProduct(t.db, cat.id, { price: '100.00', mrp: '100.00', stockQty: 10 });
    const p2 = await createProduct(t.db, cat.id, { price: '50.00', mrp: '50.00', stockQty: 10 });
    const res = await post<{ orderNumber: string }>(t, '/orders', { token: custTok, idempotencyKey: idemKey(), body: { addressId, items: [{ productId: p1.id, quantity: 2 }, { productId: p2.id, quantity: 1 }], paymentMethod: 'COD' } });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const no = res.body.data!.orderNumber;
    await wait(300); // the placement's own pool announce runs after commit
    const sellerUser = await createStaff(t.db, 'SELLER' as never, { name: 'Gupta ji' });
    const otherUser = await createStaff(t.db, 'SELLER' as never, { name: 'Verma ji' });
    const [sellerId] = await t.db('sellers').insert({ user_id: sellerUser.id, name: 'Gupta Kirana', slug: 'gupta-kirana-t', is_default: 0, commission_pct: 10, cod_enabled: 1, rating_avg: 0 });
    await t.db('sellers').insert({ user_id: otherUser.id, name: 'Verma Store', slug: 'verma-store-t', is_default: 0, commission_pct: 10, cod_enabled: 1, rating_avg: 0 });
    const orderId = Number((await t.db('orders').where({ order_number: no }).first('id')).id);
    await t.db('order_items').where({ order_id: orderId, product_id: p1.id }).update({ seller_id: sellerId, seller_name: 'Gupta Kirana' });
    const rider = await createStaff(t.db, 'DELIVERY_BOY', { isAvailable: true });
    return {
      no,
      orderId,
      sellerId: Number(sellerId),
      sellerTok: (await issueToken(t.app, sellerUser)).accessToken,
      otherTok: (await issueToken(t.app, otherUser)).accessToken,
      riderTok: (await issueToken(t.app, rider)).accessToken,
      custTok,
    };
  }

  test('C238: shop shut — the quote, the promise, the clock and the "shop is late" alarm all count from its opening', async () => {
    const now = new Date(Date.now() + 330 * 60000); // IST
    const hhmm = (add: number): string => new Date(now.getTime() + add * 60000).toISOString().slice(11, 16);
    await setSetting(t.db, () => t.cache.delPrefix(''), 'store_open_time', hhmm(120));
    await setSetting(t.db, () => t.cache.delPrefix(''), 'store_close_time', hhmm(180));
    const customer = await createCustomer(t.db);
    const token = (await issueToken(t.app, customer)).accessToken;
    const village = await createVillage(t.db, { isActive: true, distanceKm: 2 });
    const addressId = await createServiceableAddress(t.db, customer.id, { villageId: village.id });
    const p = await createProduct(t.db, (await createCategory(t.db)).id, { price: '100.00', mrp: '100.00', stockQty: 10 });
    const body = { addressId, items: [{ productId: p.id, quantity: 1 }], paymentMethod: 'COD' };
    const q = (await post<{ startsInMin: number; etaMinutes: number; warnings: string[] }>(t, '/orders/quote', { token, body })).body.data!;
    assert.ok(q.startsInMin >= 119 && q.startsInMin <= 120, `opens in two hours: ${q.startsInMin}`);
    const shut = q.warnings.find((w) => w.startsWith('CLOSED_NOW:'))!.slice(11);
    assert.notEqual(shut, hhmm(120), 'the goods do not arrive at the minute the shop opens');
    const no = (await post<{ orderNumber: string }>(t, '/orders', { token, idempotencyKey: idemKey(), body })).body.data!.orderNumber;
    const o = (await get<{ clockStartAt: string; promisedBy: string | null }>(t, `/orders/${no}`, { token })).body.data!;
    const startsIn = (Date.parse(o.clockStartAt) - Date.now()) / 60000;
    assert.ok(startsIn > 117 && startsIn < 121, `the countdown waits for the opening: ${startsIn}`);
    if (o.promisedBy) assert.equal(o.promisedBy.slice(11), shut, 'checkout and order page promise the same time');
    // its shop has not looked at it for an hour of the night: nobody is woken
    const [sellerId] = (await t.db('sellers').insert({ user_id: (await createStaff(t.db, 'SELLER' as never)).id, name: 'Raat', slug: 'raat-t', is_default: 0, commission_pct: 0, cod_enabled: 1, rating_avg: 0 })) as [number];
    const { id } = await t.db('orders').where({ order_number: no }).first('id');
    await t.db('order_seller_tasks').insert({ order_id: id, seller_id: sellerId, item_count: 1, gross: 100, created_at: t.db.raw('NOW() - INTERVAL 60 MINUTE') });
    const seller = t.app.get(SellerService);
    assert.equal(await seller.escalate(), 'escalated 0');
    await t.db('orders').where({ id }).update({ starts_at: t.db.raw('NOW() - INTERVAL 30 MINUTE') });
    assert.equal(await seller.escalate(), 'escalated 1', 'late once it is open');
  });

  test('SEL-01 shop part holds the order out of the pool; start → ready → pool; only that shop; no customer number', async () => {
    const s = await setup();
    await t.app.get(DeliveryService).announceToPool(s.no); // what a confirmed order does
    const task = await t.db('order_seller_tasks').where({ order_id: s.orderId }).first();
    assert.equal(task.status, 'NEW');
    assert.equal(Number(task.item_count), 1);
    assert.equal(Number(task.gross), 200, 'only this shop’s lines (2 × ₹100)');
    assert.ok(await t.db('notifications').where({ type: 'seller.new_order' }).first('id'), 'the shop is rung');

    let pool = await get<{ orderNumber: string }[]>(t, '/delivery/pool', { token: s.riderTok });
    assert.ok(!pool.body.data!.some((o) => o.orderNumber === s.no), 'not in the pool while the shop packs');
    const early = await post(t, `/delivery/claim/${s.no}`, { token: s.riderTok });
    assert.equal(early.status, 409, 'a rider cannot take it yet');

    const list = await get<SellerTask[]>(t, '/seller/orders', { token: s.sellerTok });
    assert.equal(list.status, 200, JSON.stringify(list.body));
    const mine = list.body.data!.find((x) => x.orderNumber === s.no)!;
    assert.equal(mine.items.length, 1, 'the shop sees only its own items');
    assert.ok(mine.acceptMinutesLeft! > 0);
    assert.ok(!/\b[6-9]\d{9}\b/.test(JSON.stringify(list.body)), 'no customer number');
    assert.ok(!JSON.stringify(list.body).includes('line1'), 'no customer address');
    assert.equal((await get<SellerTask[]>(t, '/seller/orders', { token: s.otherTok })).body.data!.length, 0, 'another shop sees nothing');
    assert.equal((await post(t, `/seller/orders/${s.no}/ready`, { token: s.otherTok })).status, 404, 'another shop cannot act');
    assert.equal((await get(t, '/seller/orders', { token: s.custTok })).status, 403, 'a customer is not a shop');

    assert.equal((await post(t, `/seller/orders/${s.no}/start`, { token: s.sellerTok })).status, 200);
    pool = await get<{ orderNumber: string }[]>(t, '/delivery/pool', { token: s.riderTok });
    assert.ok(!pool.body.data!.some((o) => o.orderNumber === s.no), 'packing ≠ ready');
    const r = await post<{ poolReady: boolean }>(t, `/seller/orders/${s.no}/ready`, { token: s.sellerTok });
    assert.equal(r.status, 200);
    assert.equal(r.body.data!.poolReady, true);
    await wait(300);
    pool = await get<{ orderNumber: string }[]>(t, '/delivery/pool', { token: s.riderTok });
    assert.ok(pool.body.data!.some((o) => o.orderNumber === s.no), 'ready → in the pool');
    assert.ok(await t.db('notifications').where({ type: 'pool.new' }).first('id'), 'riders are rung now');
    const home = await get<SellerHome>(t, '/seller/home', { token: s.sellerTok });
    assert.equal(home.body.data!.counts.readyToday, 1);
    assert.equal(home.body.data!.grossToday, '200.00');
    assert.equal((await post(t, `/delivery/claim/${s.no}`, { token: s.riderTok })).status, 200);
  });

  test('SEL-02 a shop that does not start in time → customer care is told once; a cancelled order cancels the task', async () => {
    const s = await setup();
    await t.app.get(DeliveryService).announceToPool(s.no);
    await t.db('order_seller_tasks').where({ order_id: s.orderId }).update({ created_at: t.db.raw('NOW() - INTERVAL 25 MINUTE') });
    await createStaff(t.db, 'ADMIN', { globalAdmin: true, name: 'Care' }); // customer care to tell
    const sellers = t.app.get(SellerService);
    assert.equal(await sellers.escalate(), 'escalated 1');
    assert.equal(await sellers.escalate(), 'escalated 0', 'once');
    assert.ok(await t.db('notifications').where({ type: 'seller.late' }).first('id'));
    const late = (await get<SellerTask[]>(t, '/seller/orders', { token: s.sellerTok })).body.data![0]!;
    assert.ok(late.acceptMinutesLeft! < 0, 'the shop sees it is late');
    const c = await post(t, `/orders/${s.no}/cancel`, { token: s.custTok, body: { reason: 'galti se' } });
    assert.ok([200, 201].includes(c.status), JSON.stringify(c.body));
    assert.equal((await t.db('order_seller_tasks').where({ order_id: s.orderId }).first()).status, 'CANCELLED');
    // v2 P9c (C155) — the escalation was recorded with its wait, and the sweep closes it as CANCELLED
    const esc = await t.db('escalations').where({ kind: 'SELLER_PACK', ref_label: s.no }).first();
    assert.ok(esc, 'recorded');
    assert.ok(Number(esc.wait_sec) >= 25 * 60 - 5, `waited ~25 min (${esc.wait_sec}s)`);
    assert.equal(await t.app.get(EscalationsService).sweep(), 'closed 1');
    const closed = await t.db('escalations').where({ id: esc.id }).first();
    assert.equal(closed.resolution, 'CANCELLED');
    assert.equal(closed.open_slot, null);
    assert.equal((await post(t, `/seller/orders/${s.no}/start`, { token: s.sellerTok })).status, 409);
    assert.equal((await get<SellerTask[]>(t, '/seller/orders', { token: s.sellerTok })).body.data!.length, 0, 'gone from the open list');
    assert.equal((await get<SellerTask[]>(t, '/seller/orders?scope=done', { token: s.sellerTok })).body.data![0]!.status, 'CANCELLED');
  });

  test('SEL-02b escalated shop starts packing → record resolved STARTED; chart data + list for ops', async () => {
    const s = await setup();
    await t.app.get(DeliveryService).announceToPool(s.no);
    await t.db('order_seller_tasks').where({ order_id: s.orderId }).update({ created_at: t.db.raw('NOW() - INTERVAL 30 MINUTE') });
    const admin = await createStaff(t.db, 'ADMIN', { globalAdmin: true, name: 'Care' });
    await t.app.get(SellerService).escalate();
    assert.equal((await post(t, `/seller/orders/${s.no}/start`, { token: s.sellerTok })).status, 200);
    const esc = await t.db('escalations').where({ kind: 'SELLER_PACK', ref_label: s.no }).first();
    assert.equal(esc.resolution, 'STARTED');
    assert.ok(esc.resolve_sec !== null);
    const { accessToken } = await issueToken(t.app, admin);
    const st = await get<{ series: { date: string; counts: Record<string, number> }[]; kinds: { kind: string; count: number; open: number }[] }>(t, '/admin/escalations/stats?days=7', { token: accessToken });
    assert.equal(st.status, 200);
    assert.equal(st.body.data!.series.length, 7);
    assert.equal(st.body.data!.series[6]!.counts.SELLER_PACK, 1, 'today');
    const sp = st.body.data!.kinds.find((k) => k.kind === 'SELLER_PACK')!;
    assert.equal(sp.count, 1);
    assert.equal(sp.open, 0);
    const list = await get<{ refLabel: string; resolution: string }[]>(t, '/admin/escalations', { token: accessToken });
    assert.equal(list.body.data![0]!.refLabel, s.no);
    assert.equal((await get(t, '/admin/escalations', { token: s.sellerTok })).status, 403);
  });

  test('SEL-03 an order with only default-shop items is not held', async () => {
    const customer = await createCustomer(t.db);
    const tok = (await issueToken(t.app, customer)).accessToken;
    const village = await createVillage(t.db, { isActive: true, distanceKm: 2 });
    const addressId = await createServiceableAddress(t.db, customer.id, { villageId: village.id });
    const p = await createProduct(t.db, (await createCategory(t.db)).id, { price: '80.00', mrp: '80.00', stockQty: 5 });
    const res = await post<{ orderNumber: string }>(t, '/orders', { token: tok, idempotencyKey: idemKey(), body: { addressId, items: [{ productId: p.id, quantity: 1 }], paymentMethod: 'COD' } });
    await wait(300);
    const rider = await createStaff(t.db, 'DELIVERY_BOY', { isAvailable: true });
    const pool = await get<{ orderNumber: string }[]>(t, '/delivery/pool', { token: (await issueToken(t.app, rider)).accessToken });
    assert.ok(pool.body.data!.some((o) => o.orderNumber === res.body.data!.orderNumber));
    assert.equal(await t.db('order_seller_tasks').count({ n: '*' }).first().then((r) => Number((r as { n: number }).n)), 0);
  });

  test('RINGS C299: the number of rings is the panel’s, spread over the minutes; one kind may have its own; two clocks ring once', async () => {
    const rings = t.app.get(RingsService);
    const turns = async (group: 'seller' | 'worker', id: number, wait: number, at: number[]): Promise<(number | null)[]> => {
      const out: (number | null)[] = [];
      for (const sec of at) out.push(await rings.next(group, 'TEST', id, new Date(Date.now() - sec * 1000), wait));
      return out;
    };
    // four rings in 20 minutes: at 0 (the caller's own), 5, 10 and 15
    assert.equal(await rings.gapSec('seller', 1200), 300);
    assert.deepEqual(await turns('seller', 1, 1200, [200]), [null]);
    assert.deepEqual(await turns('seller', 2, 1200, [310]), [2]);
    assert.deepEqual(await turns('seller', 3, 1200, [1190]), [4]);
    await setSetting(t.db, () => undefined, 'ring_times', '2');
    await setSetting(t.db, () => undefined, 'ring_times_worker', '3');
    await t.cache.delPrefix('');
    assert.deepEqual([await rings.gapSec('seller', 1200), await rings.gapSec('worker', 1200)], [600, 400]);
    assert.deepEqual(await turns('seller', 4, 1200, [310]), [null]);
    const since = new Date(Date.now() - 650_000);
    const both = await Promise.all([rings.next('seller', 'TEST', 5, since, 1200), rings.next('seller', 'TEST', 5, since, 1200)]);
    assert.deepEqual(both.filter(Boolean), [2]);
  });
});
