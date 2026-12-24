import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { PlanView, SubscriptionView } from '@fb/shared-types';
import { get, patch, post, type TestApp, createTestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCategory, createCustomer, createProduct, createServiceableAddress, createStaff, issueToken, setSetting } from '../helpers/fixtures';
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

  test('PLAN-03 cancel any time → nothing more is made; the rest goes to the refund queue; admin refunds once', async () => {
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
    assert.equal(c.body.data!.refundStatus, 'PENDING');
    assert.equal(await svc.runDue(ist(addDays(first, 1), '16:00')), 0, 'next day: no order');
    const list = await get<SubscriptionView[]>(t, '/admin/subscriptions?refund=1', { token: adminTok });
    assert.equal(list.body.data!.length, 1);
    assert.equal((await post(t, `/admin/subscriptions/${sub.subNumber}/refund`, { token: adminTok, body: { method: 'MANUAL' } })).status, 400, 'manual needs a reference');
    const r = await post<SubscriptionView>(t, `/admin/subscriptions/${sub.subNumber}/refund`, { token: adminTok, body: { method: 'WALLET' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.data!.refundStatus, 'DONE');
    const w = await t.db('wallets').where({ user_id: custId }).first('balance');
    assert.equal(String(w.balance), '480.00');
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
});
