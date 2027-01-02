import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { PlanChangeQuote, PlanView, SubscriptionView } from '@fb/shared-types';
import { get, patch, post, type TestApp, createTestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCategory, createCustomer, createProduct, createServiceableAddress, createStaff, issueToken, setSetting } from '../helpers/fixtures';
import { PlanChangesService } from '../../src/modules/plans/plan-changes.service';
import { PlansService } from '../../src/modules/plans/plans.service';

/** v2 P5d — weekly / monthly plans (owner 18 Dec, C122–C126). */
describe('plans (P5d)', () => {
  let t: TestApp;
  let svc: PlansService;
  before(async () => {
    t = await createTestApp();
    svc = t.app.get(PlansService);
  });
  after(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
  });
  const setS = (k: string, v: string): Promise<void> => setSetting(t.db, () => t.cache.delPrefix(''), k, v);
  const ist = (ymd: string, hm: string): Date => new Date(`${ymd}T${hm}:00+05:30`);
  const addDays = (ymd: string, n: number): string => {
    const d = new Date(`${ymd}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };

  async function setup(): Promise<{ adminTok: string; custTok: string; otherTok: string; custId: number; addressId: number; planId: number; p1: number }> {
    const admin = await createStaff(t.db, 'ADMIN', { globalAdmin: true });
    const cust = await createCustomer(t.db);
    const other = await createCustomer(t.db);
    const [adminTok, custTok, otherTok] = await Promise.all([admin, cust, other].map(async (u) => (await issueToken(t.app, u)).accessToken));
    const addressId = await createServiceableAddress(t.db, cust.id);
    const cat = await createCategory(t.db, { vertical: 'VEGETABLES' });
    const p1 = await createProduct(t.db, cat.id, { price: '30.00', stockQty: 100 });
    const p2 = await createProduct(t.db, cat.id, { price: '20.00', stockQty: 100 });
    const r = await post<{ id: number }>(t, '/admin/plans', {
      token: adminTok,
      body: { nameHi: 'सब्ज़ी साप्ताहिक', nameEn: 'Veg weekly', period: 'WEEKLY', days: 7, isActive: true, items: [{ productId: p1.id, quantity: 2 }, { productId: p2.id, quantity: 1 }] },
    });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    return { adminTok, custTok, otherTok, custId: cust.id, addressId, planId: r.body.data!.id, p1: p1.id };
  }

  test('PLAN-01 flag off → 404; on → plan with every-N-days options priced from the items', async () => {
    await setup();
    assert.equal((await get(t, '/plans')).status, 404);
    await setS('feature_plans_enabled', '1');
    const r = await get<PlanView[]>(t, '/plans');
    assert.equal(r.status, 200);
    const p = r.body.data![0]!;
    assert.equal(p.perDelivery, '80.00');
    assert.deepEqual(p.options.map((o) => [o.everyDays, o.deliveries, o.total]), [[1, 7, '560.00'], [2, 4, '320.00'], [3, 3, '240.00']]);
  });

  test('PLAN-02 subscribe → pay → deliveries every 2nd day as free, prepaid orders; never twice a day', async () => {
    const { custTok, addressId, planId } = await setup();
    await setS('feature_plans_enabled', '1');
    assert.equal((await post(t, `/plans/${planId}/subscribe`, { token: custTok, body: { addressId, slot: 'MORNING', everyDays: 5 } })).status, 422, 'only offered gaps');
    const s = await post<SubscriptionView>(t, `/plans/${planId}/subscribe`, { token: custTok, body: { addressId, slot: 'MORNING', everyDays: 2 } });
    assert.equal(s.status, 201, JSON.stringify(s.body));
    const sub = s.body.data!;
    assert.equal(sub.status, 'PENDING_PAYMENT');
    assert.equal(sub.deliveriesTotal, 4);
    assert.equal(sub.amountTotal, '320.00');
    // the signed webhook path (gateway → payments → plan)
    await (svc as unknown as { captured: (n: string, id: string, p: number) => Promise<void> }).captured(sub.subNumber, 'cf_test_1', 32000);
    // C165 — a second, different payment for the same plan comes back whole to the wallet, once
    for (let k = 0; k < 2; k++) await (svc as unknown as { captured: (n: string, id: string, p: number) => Promise<void> }).captured(sub.subNumber, 'cf_test_1b', 32000);
    assert.equal((await t.db('external_payments_seen').where({ ref: sub.subNumber })).length, 2);
    assert.equal((await t.db('wallet_transactions').where({ reference_id: sub.subNumber })).length, 1);
    let v = (await get<SubscriptionView>(t, `/users/me/plans/${sub.subNumber}`, { token: custTok })).body.data!;
    assert.equal(v.status, 'ACTIVE');
    const first = v.nextDate!;
    assert.equal(await svc.runDue(ist(first, '05:00')), 0, 'morning orders wait for their time');
    assert.equal(await svc.runDue(ist(first, '06:30')), 1);
    assert.equal(await svc.runDue(ist(first, '07:30')), 0, 'never twice for one day');
    const o = await t.db('orders').where({ subscription_id: t.db('subscriptions').where({ sub_number: sub.subNumber }).select('id') }).first();
    assert.equal(o.payment_method, 'PLAN');
    assert.equal(o.payment_status, 'PAID');
    assert.equal(o.status, 'CONFIRMED');
    assert.equal(String(o.delivery_fee), '0.00', 'plan delivery is free');
    assert.equal(String(o.grand_total), '80.00');
    v = (await get<SubscriptionView>(t, `/users/me/plans/${sub.subNumber}`, { token: custTok })).body.data!;
    assert.equal(v.deliveriesDone, 1);
    assert.equal(v.nextDate, addDays(first, 2), 'every 2nd day');
    assert.equal(v.amountUsed, '80.00');
    assert.equal(v.deliveries?.length, 1);
  });

  test('PLAN-03 cancel any time → nothing more is made; the rest is in the wallet at once', async () => {
    const { custTok, otherTok, adminTok, addressId, planId, custId } = await setup();
    await setS('feature_plans_enabled', '1');
    const sub = (await post<SubscriptionView>(t, `/plans/${planId}/subscribe`, { token: custTok, body: { addressId, slot: 'EVENING', everyDays: 1 } })).body.data!;
    await (svc as unknown as { captured: (n: string, id: string, p: number) => Promise<void> }).captured(sub.subNumber, 'cf_test_2', 56000);
    const first = (await get<SubscriptionView>(t, `/users/me/plans/${sub.subNumber}`, { token: custTok })).body.data!.nextDate!;
    assert.equal(await svc.runDue(ist(first, '16:00')), 1);
    assert.equal((await post(t, `/users/me/plans/${sub.subNumber}/cancel`, { token: otherTok, body: { reason: 'nahi chahiye' } })).status, 404, "another customer's plan");
    const c = await post<SubscriptionView>(t, `/users/me/plans/${sub.subNumber}/cancel`, { token: custTok, body: { reason: 'ghar ja rahe hain' } });
    assert.equal(c.status, 200, JSON.stringify(c.body));
    assert.equal(c.body.data!.status, 'CANCELLED');
    assert.equal(c.body.data!.refundDue, '480.00');
    assert.equal(c.body.data!.refundStatus, 'DONE', 'C180 — the rest is in the wallet at once');
    assert.equal(await svc.runDue(ist(addDays(first, 1), '16:00')), 0, 'next day: no order');
    assert.equal(String((await t.db('wallets').where({ user_id: custId }).first('balance')).balance), '480.00');
    assert.equal((await get<SubscriptionView[]>(t, '/admin/subscriptions?refund=1', { token: adminTok })).body.data!.length, 0);
    // a plan still waiting in the old refund queue is paid once, by hand
    await t.db('subscriptions').where({ sub_number: sub.subNumber }).update({ refund_status: 'PENDING', refund_method: null });
    assert.equal((await post(t, `/admin/subscriptions/${sub.subNumber}/refund`, { token: adminTok, body: { method: 'MANUAL' } })).status, 400, 'manual needs a reference');
    assert.equal((await post(t, `/admin/subscriptions/${sub.subNumber}/refund`, { token: adminTok, body: { method: 'MANUAL', reference: 'UTR12345678' } })).status, 200);
    assert.equal((await post(t, `/admin/subscriptions/${sub.subNumber}/refund`, { token: adminTok, body: { method: 'WALLET' } })).status, 409, 'refund only once');
  });

  test('PLAN-04 a plan order cancelled by the shop gives its money back to the plan; admin edits the plan', async () => {
    const { custTok, adminTok, addressId, planId, p1 } = await setup();
    await setS('feature_plans_enabled', '1');
    const sub = (await post<SubscriptionView>(t, `/plans/${planId}/subscribe`, { token: custTok, body: { addressId, slot: 'MORNING', everyDays: 3 } })).body.data!;
    await (svc as unknown as { captured: (n: string, id: string, p: number) => Promise<void> }).captured(sub.subNumber, 'cf_test_3', 24000);
    const first = (await get<SubscriptionView>(t, `/users/me/plans/${sub.subNumber}`, { token: custTok })).body.data!.nextDate!;
    await svc.runDue(ist(first, '06:30'));
    const o = await t.db('orders').whereNotNull('subscription_id').first('order_number');
    const x = await patch(t, `/admin/orders/${o.order_number}/status`, { token: adminTok, body: { status: 'CANCELLED', note: 'saaman kharab' } });
    assert.equal(x.status, 200, JSON.stringify(x.body));
    const v = (await get<SubscriptionView>(t, `/users/me/plans/${sub.subNumber}`, { token: custTok })).body.data!;
    assert.equal(v.amountUsed, '0.00');
    const w = await t.db('wallets').whereIn('user_id', t.db('subscriptions').where({ sub_number: sub.subNumber }).select('user_id')).first('balance');
    assert.ok(!w || String(w.balance) === '0.00', 'no second refund to the wallet');
    const e = await patch(t, `/admin/plans/${planId}`, { token: adminTok, body: { nameHi: 'सब्ज़ी साप्ताहिक', period: 'WEEKLY', days: 7, isActive: false, items: [{ productId: p1, quantity: 1 }] } });
    assert.equal(e.status, 200, JSON.stringify(e.body));
    assert.equal(((await get<PlanView[]>(t, '/plans')).body.data ?? []).length, 0, 'inactive plan hidden');
    assert.equal(v.items.length, 2, 'bought plan keeps its own items and price');
  });

  // ── C180 — the customer changes his plan ──
  type Priv = { captured: (n: string, id: string, p: number) => Promise<void> };
  const wal = async (uid: number): Promise<string> => String((await t.db('wallets').where({ user_id: uid }).first('balance'))?.balance ?? '0.00');
  /** a running plan with one delivery made: 7 × ₹80, used 80 */
  async function running(): Promise<Awaited<ReturnType<typeof setup>> & { no: string; first: string; p2: number; p3: number }> {
    const x = await setup();
    await setS('feature_plans_enabled', '1');
    const cat = await createCategory(t.db, { vertical: 'FRUITS' });
    const p3 = (await createProduct(t.db, cat.id, { price: '50.00', stockQty: 100 })).id;
    const sub = (await post<SubscriptionView>(t, `/plans/${x.planId}/subscribe`, { token: x.custTok, body: { addressId: x.addressId, slot: 'MORNING', everyDays: 1 } })).body.data!;
    await (svc as unknown as Priv).captured(sub.subNumber, `cf_${sub.subNumber}`, 56000);
    const v = (await get<SubscriptionView>(t, `/users/me/plans/${sub.subNumber}`, { token: x.custTok })).body.data!;
    assert.equal(await svc.runDue(ist(v.nextDate!, '06:30')), 1);
    return { ...x, no: sub.subNumber, first: v.nextDate!, p2: v.items.find((i) => i.productId !== x.p1)!.productId, p3 };
  }

  test('PLAN-05 his own list at purchase: priced by the server; medicine, licence goods and strangers refused', async () => {
    const { custTok, addressId, planId, p1 } = await setup();
    await setS('feature_plans_enabled', '1');
    const cat = await createCategory(t.db, { vertical: 'GROCERY' });
    const extra = await createProduct(t.db, cat.id, { price: '45.50', stockQty: 5 });
    const rx = await createProduct(t.db, cat.id, { price: '10.00', stockQty: 5 });
    await t.db('products').where({ id: rx.id }).update({ prescription_required: 1 });
    const buy = (items: unknown): Promise<{ status: number; body: { data?: SubscriptionView } }> => post<SubscriptionView>(t, `/plans/${planId}/subscribe`, { token: custTok, body: { addressId, slot: 'MORNING', everyDays: 1, items } }) as never;
    assert.equal((await buy([{ productId: rx.id, quantity: 1 }])).status, 422, 'medicine');
    assert.equal((await buy([{ productId: 999999, quantity: 1 }])).status, 422);
    assert.equal((await buy([])).status, 400, 'an empty plan');
    assert.equal((await buy([{ productId: p1, quantity: 1 }, { productId: p1, quantity: 2 }])).status, 400, 'twice the same');
    assert.equal((await buy([{ productId: p1, quantity: 1, unitPrice: '1.00' }])).status, 400, 'no price from the phone');
    const r = await buy([{ productId: p1, quantity: 1 }, { productId: extra.id, quantity: 2 }]);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.data!.perDelivery, '121.00');
    assert.equal(r.body.data!.amountTotal, '847.00');
    const g = await get<{ productId: number }[]>(t, `/plans/goods?q=${encodeURIComponent('%')}`);
    assert.equal(g.status, 200);
    assert.equal((await get<{ productId: number }[]>(t, '/plans/goods')).body.data!.some((x) => x.productId === rx.id), false, 'medicine never offered');
  });

  test('PLAN-06 less while running → next delivery follows, old price kept, the rest reaches the wallet at the end', async () => {
    const { custTok, otherTok, custId, no, first, p1, p2 } = await running();
    await t.db('products').where({ id: p1 }).update({ price: '99.00' }); // dearer meanwhile
    const items = [{ productId: p1, quantity: 1 }];
    assert.equal((await post(t, `/users/me/plans/${no}/items/quote`, { token: otherTok, body: { items } })).status, 404);
    assert.equal((await post(t, `/users/me/plans/${no}/items`, { token: otherTok, body: { items, settle: 'NONE', extra: '0.00' } })).status, 404);
    const q = (await post<PlanChangeQuote>(t, `/users/me/plans/${no}/items/quote`, { token: custTok, body: { items } })).body.data!;
    assert.deepEqual([q.perDelivery, q.remaining, q.balance, q.extra, q.leftAtEnd], ['30.00', 6, '480.00', '0.00', '300.00']);
    const c = await post<{ subscription: SubscriptionView; payChange: null }>(t, `/users/me/plans/${no}/items`, { token: custTok, body: { items, settle: 'NONE', extra: '0.00' } });
    assert.equal(c.status, 200, JSON.stringify(c.body));
    assert.deepEqual(c.body.data!.subscription.items.map((i) => [i.productId, i.quantity, i.unitPrice]), [[p1, 1, '30.00']]);
    const orders0 = await t.db('order_items').where({ product_id: p2 });
    assert.equal(orders0.length, 1, 'the delivery already made is untouched');
    for (let d = 1; d <= 6; d++) assert.equal(await svc.runDue(ist(addDays(first, d), '06:30')), 1, `day ${d}`);
    const v = (await get<SubscriptionView>(t, `/users/me/plans/${no}`, { token: custTok })).body.data!;
    assert.deepEqual([v.status, v.deliveriesDone, v.amountUsed, v.refundDue, v.refundStatus], ['COMPLETED', 7, '260.00', '300.00', 'DONE']);
    assert.equal(await wal(custId), '300.00', 'paid 560 = used 260 + back 300');
    assert.equal((await post(t, `/users/me/plans/${no}/items/quote`, { token: custTok, body: { items } })).status, 409, 'a finished plan cannot change');
    // a delivery that fails after the end comes back to the wallet too
    const o = await t.db('orders').whereNotNull('subscription_id').orderBy('id', 'desc').first('order_number');
    await svc['state'].changeStatus(o.order_number, 'CANCELLED', { id: null, role: 'SYSTEM', isGlobalAdmin: false } as never, { note: 'x' }).catch(() => undefined);
    const st = await t.db('orders').where({ order_number: o.order_number }).first('status');
    if (st.status === 'CANCELLED') assert.equal(await wal(custId), '330.00');
  });

  test('PLAN-07 more while running: wallet pays, or fewer deliveries; never below zero, never a stale sum', async () => {
    const { custTok, custId, no, first, p1, p2, p3 } = await running();
    const items = [{ productId: p1, quantity: 2 }, { productId: p2, quantity: 1 }, { productId: p3, quantity: 1 }]; // 80 + 50
    const go = (b: unknown): Promise<{ status: number; body: { data?: { subscription: SubscriptionView; payChange: string | null } } }> => post(t, `/users/me/plans/${no}/items`, { token: custTok, body: b }) as never;
    const q = (await post<PlanChangeQuote>(t, `/users/me/plans/${no}/items/quote`, { token: custTok, body: { items } })).body.data!;
    assert.deepEqual([q.perDelivery, q.extra, q.fewer], ['130.00', '300.00', 3]);
    assert.equal((await go({ items, settle: 'NONE', extra: '300.00' })).status, 422, 'must say how to pay');
    assert.equal((await go({ items, settle: 'WALLET', extra: '1.00' })).status, 409, 'a sum from an old screen');
    assert.ok((await go({ items, settle: 'WALLET', extra: '300.00' })).status >= 400, 'empty wallet');
    assert.equal((await t.db('subscriptions').where({ sub_number: no }).first('per_delivery_amount')).per_delivery_amount, '80.00', 'nothing half done');
    await t.db.raw('INSERT INTO wallets (user_id, balance) VALUES (?, 350) ON DUPLICATE KEY UPDATE balance = 350', [custId]);
    const r = await go({ items, settle: 'WALLET', extra: '300.00' });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(await wal(custId), '50.00');
    assert.deepEqual([r.body.data!.subscription.deliveriesTotal, r.body.data!.subscription.balance], [7, '780.00']);
    // now even more, but let the money run shorter: 780 / 260 = 3
    const big = items.map((i) => ({ ...i, quantity: i.quantity * 2 }));
    const f = await go({ items: big, settle: 'FEWER', extra: '780.00' });
    assert.equal(f.status, 200, JSON.stringify(f.body));
    assert.equal(f.body.data!.subscription.deliveriesTotal, 4);
    for (let d = 1; d <= 3; d++) assert.equal(await svc.runDue(ist(addDays(first, d), '06:30')), 1);
    const s = await t.db('subscriptions').where({ sub_number: no }).first();
    assert.equal(s.status, 'COMPLETED');
    assert.equal(String(s.amount_paid), String(s.amount_used), 'every rupee went out as goods');
    assert.equal(await wal(custId), '50.00');
  });

  test('PLAN-08 online: nothing changes until the gateway says so; late or short money goes to the wallet, once', async () => {
    const { custTok, custId, no, p1, p2, p3 } = await running();
    const ch = t.app.get(PlanChangesService) as unknown as Priv;
    const items = [{ productId: p1, quantity: 2 }, { productId: p2, quantity: 1 }, { productId: p3, quantity: 1 }];
    const ask = async (): Promise<string> => (await post<{ payChange: string }>(t, `/users/me/plans/${no}/items`, { token: custTok, body: { items, settle: 'ONLINE', extra: '300.00' } })).body.data!.payChange;
    const a = await ask();
    const b = await ask();
    const per = async (): Promise<string> => String((await t.db('subscriptions').where({ sub_number: no }).first('per_delivery_amount')).per_delivery_amount);
    assert.equal(await per(), '80.00');
    await ch.captured(a, 'cf_a', 30000); // the older wish, paid late
    assert.equal(await per(), '80.00');
    assert.equal(await wal(custId), '300.00');
    for (let k = 0; k < 2; k++) await ch.captured(b, 'cf_b', 30000);
    assert.equal(await per(), '130.00');
    assert.equal(await wal(custId), '300.00', 'the same payment told twice counts once');
    const v = (await get<SubscriptionView>(t, `/users/me/plans/${no}`, { token: custTok })).body.data!;
    assert.deepEqual([v.balance, v.pendingChange, v.items.length], ['780.00', null, 3]);
  });

  test('PLAN-09 a full plan delivery never spends more than the plan holds, whatever happened to the figures', async () => {
    const { no, first } = await running();
    await t.db('subscriptions').where({ sub_number: no }).update({ amount_paid: '100.00' }); // 20 left, 80 needed
    await svc.runDue(ist(addDays(first, 1), '06:30'));
    const s = await t.db('subscriptions').where({ sub_number: no }).first();
    assert.ok(Number(s.amount_used) <= Number(s.amount_paid), `${String(s.amount_used)} > ${String(s.amount_paid)}`);
  });
});
