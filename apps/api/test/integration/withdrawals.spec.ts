import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { GatewayTest, WithdrawalHome, WithdrawalView } from '@fb/shared-types';
import { get, post, type TestApp, createTestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCustomer, createStaff, issueToken, setSetting } from '../helpers/fixtures';
import { PaymentsService } from '../../src/modules/payments/payments.service';
import { WalletService } from '../../src/modules/wallet/wallet.service';

/** v2 P13 — wallet money to the bank (C181) and the Cashfree test (C182). */
describe('withdrawals (P13)', () => {
  let t: TestApp;
  let wallet: WalletService;
  before(async () => {
    t = await createTestApp();
    wallet = t.app.get(WalletService);
  });
  after(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
  });
  const P = '/users/me/wallet/withdrawals';
  const bank = { method: 'BANK', holder: 'Test Grahak', account: '000011112222', ifsc: 'SBIN0000001' };
  const setS = (k: string, v: string): Promise<void> => setSetting(t.db, () => t.cache.delPrefix(''), k, v);
  const bal = (id: number): Promise<number> => wallet.balance(id);
  async function setup(rupees = 500): Promise<{ id: number; tok: string; adm: string }> {
    const c = await createCustomer(t.db);
    const a = await createStaff(t.db, 'ADMIN', { globalAdmin: true });
    if (rupees) await t.db.transaction((trx) => wallet.credit(trx, c.id, rupees * 100, 'ORDER_REFUND', 'SUB-X', 'x'));
    return { id: c.id, tok: (await issueToken(t.app, c)).accessToken, adm: (await issueToken(t.app, a)).accessToken };
  }

  test('WD-01 ask → money held → admin sees the account, sends it, once; the customer sees the reference', async () => {
    const { id, tok, adm } = await setup();
    const h = (await get<WithdrawalHome>(t, P, { token: tok })).body.data!;
    assert.deepEqual([h.enabled, h.available, h.items.length], [true, '500.00', 0]);
    const r = await post<WithdrawalView>(t, P, { token: tok, body: { amount: '300', dest: bank } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const w = r.body.data!;
    assert.match(w.number, /^WD-\d{8}-0001$/);
    assert.equal(w.hint, 'SBIN0000001 ••2222');
    assert.equal(await bal(id), 20000, 'held at once');
    const row = await t.db('wallet_withdrawals').first();
    assert.ok(!JSON.stringify(row).includes('000011112222'), 'the account is never stored in the clear');
    assert.equal((await post(t, P, { token: tok, body: { amount: '100', dest: bank } })).status, 409, 'one at a time');
    assert.equal((await get<unknown[]>(t, '/admin/withdrawals', { token: tok })).status, 403);
    const l = (await get<WithdrawalView[]>(t, '/admin/withdrawals', { token: adm })).body.data!;
    assert.deepEqual([l.length, l[0]!.amount, l[0]!.customer!.id], [1, '300.00', id]);
    const acc = await get<{ account: string }>(t, `/admin/withdrawals/${w.number}/account`, { token: adm });
    assert.equal(acc.body.data!.account, '000011112222');
    assert.equal((await t.db('audit_logs').where({ action: 'withdrawal.view_account' })).length, 1);
    assert.equal((await post(t, `/admin/withdrawals/${w.number}/paid`, { token: adm, body: {} })).status, 400, 'a reference is needed');
    const both = await Promise.all([post(t, `/admin/withdrawals/${w.number}/paid`, { token: adm, body: { reference: 'UTR998877' } }), post(t, `/admin/withdrawals/${w.number}/reject`, { token: adm, body: { reason: 'galat khata' } })]);
    assert.deepEqual(both.map((x) => x.status).sort(), [200, 409], 'sent or refused, never both');
    const end = (await get<WithdrawalHome>(t, P, { token: tok })).body.data!;
    assert.equal(await bal(id), end.items[0]!.status === 'PAID' ? 20000 : 50000);
  });

  test('WD-02 refused or withdrawn → money back exactly once', async () => {
    const { id, tok, adm } = await setup();
    const other = await createCustomer(t.db);
    const otherTok = (await issueToken(t.app, other)).accessToken;
    const a = (await post<WithdrawalView>(t, P, { token: tok, body: { amount: '200.50', dest: { method: 'UPI', holder: 'Test Grahak', upi: 'grahak@upi' } } })).body.data!;
    assert.equal(a.hint.includes('grahak@upi'), false);
    assert.equal((await post(t, `${P}/${a.number}/cancel`, { token: otherTok })).status, 404);
    assert.equal((await post(t, `${P}/${a.number}/cancel`, { token: tok })).status, 200);
    assert.equal((await post(t, `${P}/${a.number}/cancel`, { token: tok })).status, 409);
    assert.equal(await bal(id), 50000);
    const b = (await post<WithdrawalView>(t, P, { token: tok, body: { amount: '500', dest: bank } })).body.data!;
    assert.equal((await post(t, `/admin/withdrawals/${b.number}/reject`, { token: adm, body: { reason: 'खाता नंबर गलत है' } })).status, 200);
    assert.equal(await bal(id), 50000);
    const h = (await get<WithdrawalHome>(t, P, { token: tok })).body.data!;
    assert.deepEqual([h.items[0]!.status, h.items[0]!.note], ['REJECTED', 'खाता नंबर गलत है']);
  });

  test('WD-03 rewards are not cash; limits, wrong details, two taps, partners, the switch', async () => {
    const { id, tok } = await setup(100);
    await t.db.transaction((trx) => wallet.credit(trx, id, 5000, 'REFERRAL_REWARD', 'R1', 'x'));
    assert.equal((await get<WithdrawalHome>(t, P, { token: tok })).body.data!.available, '100.00');
    for (const [amount, code] of [['150', 422], ['100.01', 422], ['5', 422], ['-5', 400], ['0', 422], ['1e3', 400]] as const) assert.equal((await post(t, P, { token: tok, body: { amount, dest: bank } })).status, code, amount);
    assert.equal((await post(t, P, { token: tok, body: { amount: '50', dest: { ...bank, ifsc: 'XX' } } })).status, 400);
    const two = await Promise.all([1, 2].map(() => post(t, P, { token: tok, body: { amount: '60', dest: bank } })));
    assert.deepEqual(two.map((x) => x.status).sort(), [201, 409]);
    assert.equal(await bal(id), 9000);
    const rider = await createStaff(t.db, 'DELIVERY_BOY');
    await t.db.transaction((trx) => wallet.credit(trx, rider.id, 50000, 'RIDER_EARNING', 'FB-1', 'x'));
    const rt = (await issueToken(t.app, rider)).accessToken;
    assert.equal((await post(t, P, { token: rt, body: { amount: '100', dest: bank } })).status, 422, 'a rider is paid through payouts');
    const s = await setup();
    await setS('wallet_withdraw_enabled', '0');
    assert.equal((await post(t, P, { token: s.tok, body: { amount: '100', dest: bank } })).status, 422);
    assert.equal((await get<WithdrawalHome>(t, P, { token: s.tok })).body.data!.enabled, false);
  });

  test('WD-04 closing the account: not while money is on its way; afterwards the bank account is gone from our records', async () => {
    const { tok, adm } = await setup(100);
    const w = (await post<WithdrawalView>(t, P, { token: tok, body: { amount: '100', dest: bank } })).body.data!;
    assert.ok((await post(t, '/users/me/delete', { token: tok, body: {} })).status >= 400, 'money on its way');
    assert.equal((await post(t, `/admin/withdrawals/${w.number}/paid`, { token: adm, body: { reference: 'UTR5566' } })).status, 200);
    const d = await post(t, '/users/me/delete', { token: tok, body: {} });
    assert.ok(d.status < 300, JSON.stringify(d.body));
    const row = await t.db('wallet_withdrawals').where({ request_number: w.number }).first();
    assert.deepEqual([row.dest_enc, row.dest_hint, String(row.amount), row.reference], [null, '-', '100.00', 'UTR5566'], 'the payment record itself stays');
    assert.equal((await get(t, `/admin/withdrawals/${w.number}/account`, { token: adm })).status, 404);
  });

  test('CF-01 Cashfree test: tells keys missing / refused / fine and the webhook address; never a key; owner only', async () => {
    const { tok, adm } = await setup(0);
    const U = '/admin/payments/gateway-test';
    assert.equal((await post(t, U, { token: tok })).status, 403);
    await setS('cashfree_app_id', '');
    const none = await post<GatewayTest>(t, U, { token: adm });
    assert.equal(none.status, 200, JSON.stringify(none.body));
    assert.equal(none.body.data!.result, 'NO_KEYS');
    assert.match(none.body.data!.webhookUrl, /\/v1\/webhooks\/payment\/cashfree$/);
    await setS('cashfree_app_id', 'TEST_APP');
    process.env.CASHFREE_SECRET_KEY = 'fake-secret-for-test';
    const real = globalThis.fetch;
    let code = 404;
    let seen = '';
    globalThis.fetch = (async (u: string | URL | Request, i?: RequestInit) => {
      const url = String(u);
      if (!url.includes('cashfree.com')) return real(u as string, i);
      seen = url;
      return new Response('{}', { status: code });
    }) as typeof fetch;
    try {
      const run = async (): Promise<string> => (await post<GatewayTest>(t, U, { token: adm })).body.data!.result;
      assert.equal(await run(), 'OK');
      assert.match(seen, /^https:\/\/sandbox\.cashfree\.com\/pg\/orders\//);
      code = 401;
      assert.equal(await run(), 'REFUSED');
      code = 500;
      const r = await post<GatewayTest>(t, U, { token: adm });
      assert.equal(r.body.data!.result, 'ERROR');
      assert.ok(!JSON.stringify(r.body).includes('fake-secret'));
      // the gateway failing must not look like our own crash
      await setS('gateway_enabled', '1');
      const c = await createCustomer(t.db);
      const pay = t.app.get(PaymentsService).externalSession({ ref: 'PC-20261225-0001', amount: '10.00', userId: c.id, returnUrl: 'http://localhost/x' });
      await assert.rejects(pay, (e: { code?: string }) => e.code === 'PAYMENT_METHOD_UNAVAILABLE');
    } finally {
      globalThis.fetch = real;
      delete process.env.CASHFREE_SECRET_KEY;
    }
  });
});
