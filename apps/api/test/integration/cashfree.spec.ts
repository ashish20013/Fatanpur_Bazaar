import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import type { QuoteResponse } from '@fb/shared-types';
import { post, put, type TestApp, createTestApp, idemKey } from '../helpers/app';
import { PaymentsService } from '../../src/modules/payments/payments.service';
import { resetDb } from '../helpers/db';
import { createCategory, createCustomer, createProduct, createServiceableAddress, createStaff, issueToken } from '../helpers/fixtures';

/**
 * v2 P4 — Cashfree end to end with Cashfree itself stubbed (no network in tests):
 * real signature format, option list, "paid only on PAID", reconcile, partial refund, UPI direct off.
 */
describe('Cashfree (P4)', () => {
  let t: TestApp;
  const realFetch = globalThis.fetch;
  let calls: { url: string; method: string; headers: Record<string, string>; body: unknown }[] = [];
  let paymentsReply: unknown[] = [];
  /** their answer to a refund: null = taken; a status = refused, though an earlier one may be there */
  let refundPost: number | null = null;
  let refundThere: unknown = null;
  /** the order Cashfree already holds: like the real one, it refuses to make it again (409) */
  let orderThere: { order_status: string; order_amount: number; payment_session_id: string } | null = null;
  before(async () => {
    t = await createTestApp();
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (!/cashfree\.com/.test(url)) return realFetch(input, init);
      const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>));
      calls.push({ url, method: init?.method ?? 'GET', headers, body: init?.body ? JSON.parse(String(init.body)) : null });
      if (url.endsWith('/payments')) return new Response(JSON.stringify(paymentsReply), { status: 200 });
      if (url.endsWith('/refunds')) return new Response('{}', { status: refundPost ?? 200 });
      if (url.includes('/refunds/')) return refundThere ? new Response(JSON.stringify(refundThere), { status: 200 }) : new Response('{}', { status: 404 });
      if (orderThere && init?.method === 'POST') return new Response(JSON.stringify({ message: 'order with same id is already present' }), { status: 409 });
      if (orderThere) return new Response(JSON.stringify({ ...orderThere, cf_order_id: 555 }), { status: 200 });
      return new Response(JSON.stringify({ payment_session_id: 'session_test_123', cf_order_id: 555 }), { status: 200 });
    }) as typeof fetch;
  });
  after(async () => {
    globalThis.fetch = realFetch;
    await t.close();
  });
  beforeEach(async () => {
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
    calls = [];
    paymentsReply = [];
    orderThere = null;
  });

  const SECRET = 'cf_secret_test_key';
  async function owner(): Promise<string> {
    return (await issueToken(t.app, await createStaff(t.db, 'ADMIN', { globalAdmin: true }))).accessToken;
  }
  async function gatewayOn(tok: string, extra: Record<string, string> = {}): Promise<void> {
    const r = await put(t, '/admin/settings', { token: tok, body: { changes: { gateway_enabled: '1', payment_gateway_driver: 'cashfree', cashfree_mode: 'TEST', cashfree_app_id: 'app_test', cashfree_secret_key: SECRET, ...extra }, confirm: true } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
  }
  async function shop() {
    const cust = await createCustomer(t.db);
    const token = (await issueToken(t.app, cust)).accessToken;
    const addressId = await createServiceableAddress(t.db, cust.id);
    const cat = await createCategory(t.db, { vertical: 'GROCERY' });
    const p = await createProduct(t.db, cat.id, { price: '150.00', stockQty: 10 });
    return { cust, token, addressId, p };
  }
  async function placeGateway(s: Awaited<ReturnType<typeof shop>>): Promise<string> {
    const o = await post<{ orderNumber: string; status: string }>(t, '/orders', { token: s.token, idempotencyKey: idemKey(), body: { addressId: s.addressId, items: [{ productId: s.p.id, quantity: 1 }], paymentMethod: 'GATEWAY' } });
    assert.equal(o.status, 201, JSON.stringify(o.body));
    assert.equal(o.body.data!.status, 'PENDING_PAYMENT', 'not confirmed before the money is in');
    return o.body.data!.orderNumber;
  }
  function signed(body: string, secret = SECRET, ts = String(Date.now())): Record<string, string> {
    return { 'x-webhook-timestamp': ts, 'x-webhook-signature': createHmac('sha256', secret).update(`${ts}${body}`).digest('base64'), 'content-type': 'application/json' };
  }
  const success = (orderNumber: string, rupees: number) => JSON.stringify({ type: 'PAYMENT_SUCCESS_WEBHOOK', event_time: new Date().toISOString(), data: { order: { order_id: orderNumber, order_amount: rupees }, payment: { cf_payment_id: 9001, payment_status: 'SUCCESS', payment_amount: rupees } } });

  test('CF-01 options: only switched-on methods reach Cashfree; all off = no online option; session uses our amount + 2025-01-01', async () => {
    const tok = await owner();
    await gatewayOn(tok, { pay_opt_card: '0', pay_opt_wallet: '0' });
    const s = await shop();
    const q = await post<QuoteResponse>(t, '/orders/quote', { token: s.token, body: { addressId: s.addressId, items: [{ productId: s.p.id, quantity: 1 }], paymentMethod: 'GATEWAY' } });
    assert.equal(q.status, 200, JSON.stringify(q.body));
    assert.deepEqual(q.body.data!.online, { upi: true, gateway: true, gatewayOptions: ['upi', 'nb'] });
    const no = await placeGateway(s);
    const sess = await post<{ paymentSessionId: string; amount: string }>(t, `/payments/gateway/session/${no}?client=app`, { token: s.token, body: {} });
    assert.equal(sess.status, 200, JSON.stringify(sess.body));
    assert.equal(sess.body.data!.paymentSessionId, 'session_test_123');
    const create = calls.find((c) => c.url.endsWith('/pg/orders'))!;
    assert.equal(create.headers['x-api-version'], '2025-01-01');
    const body = create.body as { order_id: string; order_amount: number; order_meta: { payment_methods: string; return_url: string } };
    assert.equal(body.order_id, no);
    assert.equal(body.order_meta.payment_methods, 'upi,nb');
    assert.match(body.order_meta.return_url, /\/pay\/done\?o=/);
    assert.ok(body.order_amount > 0);
    await put(t, '/admin/settings', { token: tok, body: { changes: { pay_opt_upi: '0', pay_opt_netbanking: '0' }, confirm: true } });
    const q2 = await post<QuoteResponse>(t, '/orders/quote', { token: s.token, body: { addressId: s.addressId, items: [{ productId: s.p.id, quantity: 1 }], paymentMethod: 'COD' } });
    assert.equal(q2.body.data!.online!.gateway, false);
    const blocked = await post(t, '/orders', { token: s.token, idempotencyKey: idemKey(), body: { addressId: s.addressId, items: [{ productId: s.p.id, quantity: 1 }], paymentMethod: 'GATEWAY' } });
    assert.equal(blocked.status, 422);
  });

  test('CF-02 webhook: real Cashfree signature (ts+body, client secret, ms) → PAID + CONFIRMED; dot form, stale, forged → 400; replay once', async () => {
    const tok = await owner();
    await gatewayOn(tok);
    const s = await shop();
    const no = await placeGateway(s);
    const total = Number((await t.db('orders').where({ order_number: no }).first('grand_total')).grand_total);
    const body = success(no, total);
    const ts = String(Date.now());
    const dotted = { 'x-webhook-timestamp': ts, 'x-webhook-signature': createHmac('sha256', SECRET).update(`${ts}.${body}`).digest('base64'), 'content-type': 'application/json' };
    assert.equal((await post(t, '/webhooks/payment/cashfree', { raw: body, headers: dotted })).status, 400);
    assert.equal((await post(t, '/webhooks/payment/cashfree', { raw: body, headers: signed(body, 'wrong') })).status, 400);
    assert.equal((await post(t, '/webhooks/payment/cashfree', { raw: body, headers: signed(body, SECRET, String(Date.now() - 3600_000)) })).status, 400);
    let o = await t.db('orders').where({ order_number: no }).first('status', 'payment_status');
    assert.deepEqual([o.status, o.payment_status], ['PENDING_PAYMENT', 'PENDING']);
    const ok = await post(t, '/webhooks/payment/cashfree', { raw: body, headers: signed(body) });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    o = await t.db('orders').where({ order_number: no }).first('status', 'payment_status');
    assert.deepEqual([o.status, o.payment_status], ['CONFIRMED', 'PAID']);
    const pay = await t.db('payments').where({ order_id: (await t.db('orders').where({ order_number: no }).first('id')).id }).first('gateway_payment_id', 'amount_received');
    assert.equal(pay.gateway_payment_id, '9001');
    assert.equal(Number(pay.amount_received), total);
    assert.equal((await post(t, '/webhooks/payment/cashfree', { raw: body, headers: signed(body) })).status, 200);
    assert.equal(Number((await t.db('webhook_events').where({ provider: 'cashfree' }).count({ n: '*' }))[0].n), 1, 'processed once');
  });

  test('CF-03 reconcile: webhook lost → customer "check" asks Cashfree → PAID; other customer 404; no SUCCESS = still pending', async () => {
    const tok = await owner();
    await gatewayOn(tok);
    const s = await shop();
    const no = await placeGateway(s);
    paymentsReply = [{ cf_payment_id: 77, payment_status: 'PENDING', payment_amount: 1 }];
    let r = await post<{ paymentStatus: string; gateway: string }>(t, `/payments/gateway/check/${no}`, { token: s.token, body: {} });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.data, { paymentStatus: 'PENDING', gateway: 'PENDING' });
    const other = (await issueToken(t.app, await createCustomer(t.db))).accessToken;
    assert.equal((await post(t, `/payments/gateway/check/${no}`, { token: other, body: {} })).status, 404);
    const total = Number((await t.db('orders').where({ order_number: no }).first('grand_total')).grand_total);
    paymentsReply = [{ cf_payment_id: 77, payment_status: 'FAILED' }, { cf_payment_id: 78, payment_status: 'SUCCESS', payment_amount: total }];
    r = await post(t, `/payments/gateway/check/${no}`, { token: s.token, body: {} });
    assert.deepEqual(r.body.data, { paymentStatus: 'PAID', gateway: 'SUCCESS' });
    assert.equal((await t.db('orders').where({ order_number: no }).first('status')).status, 'CONFIRMED');
  });

  test('CF-04 partial refund back through Cashfree uses OUR order id + their payment id, never more than held', async () => {
    const tok = await owner();
    await gatewayOn(tok);
    const s = await shop();
    const no = await placeGateway(s);
    const total = Number((await t.db('orders').where({ order_number: no }).first('grand_total')).grand_total);
    const body = success(no, total);
    assert.equal((await post(t, '/webhooks/payment/cashfree', { raw: body, headers: signed(body) })).status, 200);
    const o = await t.db('orders').where({ order_number: no }).first('id');
    await t.db('payments').where({ order_id: o.id }).update({ status: 'REFUND_PENDING' });
    const pay = await t.db('payments').where({ order_id: o.id }).first('id');
    assert.equal((await post(t, `/payments/${pay.id}/refund`, { token: tok, body: { method: 'GATEWAY', amount: String(total + 1) } })).status, 422);
    const r = await post(t, `/payments/${pay.id}/refund`, { token: tok, body: { method: 'GATEWAY', amount: '20.00' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const call = calls.find((c) => c.url.includes('/refunds'))!;
    assert.match(call.url, new RegExp(`/pg/orders/${no}/refunds$`));
    assert.equal((call.body as { refund_amount: number }).refund_amount, 20);
    const after = await t.db('payments').where({ id: pay.id }).first('status', 'refund_ref', 'refund_amount');
    assert.deepEqual([after.status, after.refund_ref, Number(after.refund_amount)], ['REFUNDED', (call.body as { refund_id: string }).refund_id, 20]);
    assert.match((call.body as { refund_id: string }).refund_id, /^[A-Za-z0-9]{3,40}$/);
  });

  test('CF-04b C174: their answer was lost and we ask again → the same refund id; "already there" counts as done, a real refusal does not', async () => {
    const tok = await owner();
    await gatewayOn(tok);
    const s = await shop();
    const no = await placeGateway(s);
    const body = success(no, Number((await t.db('orders').where({ order_number: no }).first('grand_total')).grand_total));
    await post(t, '/webhooks/payment/cashfree', { raw: body, headers: signed(body) });
    const o = await t.db('orders').where({ order_number: no }).first('id');
    await t.db('payments').where({ order_id: o.id }).update({ status: 'REFUND_PENDING' });
    const pay = await t.db('payments').where({ order_id: o.id }).first('id', 'amount_received');
    const ask = () => post(t, `/payments/${pay.id}/refund`, { token: tok, body: { method: 'GATEWAY' } });
    const status = async (): Promise<string> => (await t.db('payments').where({ id: pay.id }).first('status')).status;
    refundPost = 409;
    try {
      assert.equal((await ask()).status >= 400, true);
      refundThere = { refund_status: 'PENDING', refund_amount: 1 };
      assert.equal((await ask()).status >= 400, true, 'another amount is not this refund');
      refundThere = { refund_status: 'CANCELLED', refund_amount: Number(pay.amount_received) };
      assert.equal((await ask()).status >= 400, true);
      assert.equal(await status(), 'REFUND_PENDING');
      refundThere = { refund_status: 'SUCCESS', refund_amount: Number(pay.amount_received) };
      assert.equal((await ask()).status, 200);
    } finally {
      refundPost = null;
      refundThere = null;
    }
    assert.equal(await status(), 'REFUNDED');
    assert.equal(new Set(calls.filter((c) => c.url.endsWith('/refunds')).map((c) => (c.body as { refund_id: string }).refund_id)).size, 1);
  });

  test('CF-05 old UPI (UTR) closes when Cashfree is live in PROD; owner can keep it; TEST mode keeps it', async () => {
    const tok = await owner();
    await put(t, '/admin/settings', { token: tok, body: { changes: { upi_enabled: '1', upi_vpa: 'fatanpurbazaar@hdfcbank' }, confirm: true } });
    await gatewayOn(tok);
    const s = await shop();
    const quote = async () => (await post<QuoteResponse>(t, '/orders/quote', { token: s.token, body: { addressId: s.addressId, items: [{ productId: s.p.id, quantity: 1 }], paymentMethod: 'COD' } })).body.data!.online!;
    assert.equal((await quote()).upi, true, 'TEST mode: old UPI still there');
    await put(t, '/admin/settings', { token: tok, body: { changes: { cashfree_mode: 'PROD' }, confirm: true } });
    assert.equal((await quote()).upi, false, 'live: old UPI gone');
    const upi = await post(t, '/orders', { token: s.token, idempotencyKey: idemKey(), body: { addressId: s.addressId, items: [{ productId: s.p.id, quantity: 1 }], paymentMethod: 'UPI' } });
    assert.equal(upi.status, 422);
    await put(t, '/admin/settings', { token: tok, body: { changes: { upi_direct_keep_after_live: '1' }, confirm: true } });
    assert.equal((await quote()).upi, true, 'owner kept it');
  });

  test('CF-06 (C165) an order paid twice: the second payment goes back to the wallet once, the order keeps the first', async () => {
    await gatewayOn(await owner());
    const s = await shop();
    const no = await placeGateway(s);
    const total = Number((await t.db('orders').where({ order_number: no }).first('grand_total')).grand_total);
    const pay = (id: number): string => success(no, total).replace('9001', String(id));
    for (const b of [pay(9001), pay(9002), pay(9002)]) assert.equal((await post(t, '/webhooks/payment/cashfree', { raw: b, headers: signed(b) })).status, 200);
    const w = await t.db('wallets').where({ user_id: s.cust.id }).first('balance');
    assert.equal(Number(w?.balance ?? 0), total);
    const p = await t.db('payments as p').join('orders as o', 'o.id', 'p.order_id').where('o.order_number', no).first('p.gateway_payment_id as id', 'p.status');
    assert.deepEqual([String(p.id), p.status], ['9001', 'PAID']);
  });

  test('CF-07 (C290) "pay again" opens the page of the first try; already paid says so; expired or another amount is refused', async () => {
    await gatewayOn(await owner());
    const s = await shop();
    const no = await placeGateway(s);
    const again = () => post<{ paymentSessionId: string; amount: string }>(t, `/payments/gateway/session/${no}`, { token: s.token });
    const first = await again();
    assert.equal(first.status, 200, JSON.stringify(first.body));
    const amount = Number(first.body.data!.amount);

    orderThere = { order_status: 'ACTIVE', order_amount: amount, payment_session_id: 'session_first_try' };
    const second = await again();
    assert.equal(second.status, 200, JSON.stringify(second.body));
    assert.equal(second.body.data!.paymentSessionId, 'session_first_try');

    orderThere.order_amount = amount + 1;
    assert.equal((await again()).status, 422, 'never a page that asks for another amount');
    orderThere = { ...orderThere, order_amount: amount, order_status: 'EXPIRED' };
    assert.equal((await again()).status, 422);
    orderThere.order_status = 'PAID';
    const paid = await again();
    assert.equal(paid.status, 409);
    assert.match(JSON.stringify(paid.body), /भुगतान हो चुका है/);
  });

  test('CF-20 (C269) our side stumbled after "received": the message is worked through again, once; a paid order left behind is confirmed', async () => {
    await gatewayOn(await owner());
    const s = await shop();
    const payments = t.app.get(PaymentsService);
    const [lost, behind] = [await placeGateway(s), await placeGateway(s)];
    const total = Number((await t.db('orders').where({ order_number: lost }).first('grand_total')).grand_total);
    await t.db('webhook_events').insert({ provider: 'cashfree', event_id: 'PAYMENT_SUCCESS_WEBHOOK:9001', event_type: 'captured', payload: success(lost, total), signature_ok: 1, error: 'Error: connection lost', created_at: t.db.raw('NOW() - INTERVAL 5 MINUTE') });
    await t.db('orders').where({ order_number: behind }).update({ payment_status: 'PAID', updated_at: t.db.raw('NOW() - INTERVAL 5 MINUTE') });
    for (let i = 0; i < 2; i++) await payments.reconcileStale();
    const row = async (no: string): Promise<string[]> => Object.values(await t.db('orders').where({ order_number: no }).first('status', 'payment_status')) as string[];
    assert.deepEqual(await row(lost), ['CONFIRMED', 'PAID']);
    assert.deepEqual(await row(behind), ['CONFIRMED', 'PAID']);
    assert.ok((await t.db('webhook_events').where({ provider: 'cashfree' }).first('processed_at')).processed_at);
    assert.equal(Number((await t.db('wallets').where({ user_id: s.cust.id }).first('balance'))?.balance ?? 0), 0, 'not taken for a second payment');
  });
});
