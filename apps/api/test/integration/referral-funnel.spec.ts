import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { MyReferrals, ReferralFunnel, ReferralRow } from '@fb/shared-types';
import { get, post, type TestApp, createTestApp, idemKey, toReadyForPickup } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCategory, createCustomer, createProduct, createServiceableAddress, createStaff, createVillage, issueToken, readDevOtp, setSetting, uniquePhone } from '../helpers/fixtures';

/** v2 P8b — Refer & earn traced end to end (A43, C150): open → sign-up → first order → delivered → ₹ reward. */
describe('referral funnel (P8b)', () => {
  let t: TestApp;
  before(async () => {
    t = await createTestApp();
  });
  after(async () => {
    await t.close();
  });
  test('REF-00 the reward is ₹10 out of the box (owner 22 Dec)', async () => {
    assert.equal((await t.db('settings').where({ key: 'referral_reward' }).first('value')).value, '10.00');
  });

  beforeEach(async () => {
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
    await setSetting(t.db, () => t.cache.delPrefix(''), 'referral_reward', '10.00');
    await setSetting(t.db, () => t.cache.delPrefix(''), 'referral_min_order', '50.00');
  });

  async function signup(code: string, source?: string): Promise<{ id: number; token: string }> {
    const phone = uniquePhone();
    await post(t, '/auth/otp/send', { body: { phone, purpose: 'LOGIN' } });
    const otp = readDevOtp(process.env.STORAGE_PATH as string, `91${phone}`);
    const r = await post<{ accessToken: string; user: { id: number } }>(t, '/auth/otp/verify', { body: { phone, otp, name: 'Shyam Lal', referralCode: code, referralSource: source } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const u = await t.db('users').where('phone', 'like', `%${phone}`).first('id');
    return { id: Number(u.id), token: (r.body.data as unknown as { accessToken: string }).accessToken };
  }

  test('REF-01 link opens counted once per address per day; bad / unknown code says nothing; full funnel to ₹10', async () => {
    const referrer = await createCustomer(t.db, { name: 'Ram Prasad' });
    const code = (await t.db('users').where({ id: referrer.id }).first('referral_code')).referral_code as string;
    assert.deepEqual((await post(t, '/referrals/open', { body: { code: 'NOPE22' } })).body.data, { valid: false });
    assert.deepEqual((await post(t, '/referrals/open', { body: { code: '<script>' } })).body.data, { valid: false });
    assert.deepEqual((await post(t, '/referrals/open', { body: { code } })).body.data, { valid: true });
    await post(t, '/referrals/open', { body: { code } });
    assert.equal(Number((await t.db('referral_events').where({ code, event: 'LINK_OPEN' }).count({ n: '*' }).first())!.n), 1, 'same address, same day → one');
    const ev = await t.db('referral_events').where({ code, event: 'LINK_OPEN' }).first('ip_hash');
    assert.ok(String(ev.ip_hash).length >= 40 && !String(ev.ip_hash).includes('127.0.0.1'), 'address kept only as a keyed hash');

    const friend = await signup(code, 'LINK');
    assert.equal((await t.db('referrals').where({ referred_id: friend.id }).first('source')).source, 'LINK');
    assert.ok(await t.db('referral_events').where({ referred_id: friend.id, event: 'SIGNUP' }).first('id'));

    // friend orders (COD) → CONFIRMED = first order; delivered → DELIVERED + REWARDED (₹10 to the referrer)
    const village = await createVillage(t.db, { isActive: true, distanceKm: 2 });
    const addressId = await createServiceableAddress(t.db, friend.id, { villageId: village.id });
    const p = await createProduct(t.db, (await createCategory(t.db)).id, { price: '120.00', mrp: '120.00', stockQty: 5 });
    const ft = (await issueToken(t.app, { id: friend.id, role: 'CUSTOMER' } as never)).accessToken;
    const o = await post<{ orderNumber: string }>(t, '/orders', { token: ft, idempotencyKey: idemKey(), body: { addressId, items: [{ productId: p.id, quantity: 1 }], paymentMethod: 'COD' } });
    assert.equal(o.status, 201, JSON.stringify(o.body));
    const no = o.body.data!.orderNumber;
    // recorded just after the placement commits (COD orders are born CONFIRMED)
    let fo = null;
    for (let i = 0; i < 40 && !fo; i++) {
      fo = (await t.db('referrals').where({ referred_id: friend.id }).first('first_order_id')).first_order_id;
      if (!fo) await new Promise((r) => setTimeout(r, 50));
    }
    assert.ok(fo, 'first order recorded');
    const admin = await createStaff(t.db, 'ADMIN', { globalAdmin: true });
    const at = (await issueToken(t.app, admin)).accessToken;
    const rider = await createStaff(t.db, 'DELIVERY_BOY');
    const rt = (await issueToken(t.app, rider)).accessToken;
    await toReadyForPickup(t, at, no);
    await post(t, `/admin/orders/${no}/assign`, { token: at, body: { riderId: rider.id } });
    const oid = (await t.db('orders').where({ order_number: no }).first('id')).id;
    const a = await t.db('delivery_assignments').where({ order_id: oid }).first('id', 'delivery_otp');
    await post(t, `/delivery/assignments/${a.id}/accept`, { token: rt });
    await post(t, `/delivery/assignments/${a.id}/pickup`, { token: rt });
    assert.equal((await post(t, `/delivery/assignments/${a.id}/complete`, { token: rt, body: { otp: a.delivery_otp } })).status, 200);
    assert.equal(String((await t.db('wallets').where({ user_id: referrer.id }).first('balance')).balance), '10.00', '₹10 reward');

    const rtok = (await issueToken(t.app, referrer)).accessToken;
    const me = await get<MyReferrals>(t, '/referrals/me', { token: rtok });
    assert.equal(me.status, 200);
    assert.equal(me.body.data!.code, code);
    assert.ok(me.body.data!.link!.endsWith(`/r/${code}`));
    assert.deepEqual(me.body.data!.counts, { opens: 1, signups: 1, ordered: 1, rewarded: 1 });
    assert.equal(me.body.data!.earned, '10.00');
    assert.deepEqual(me.body.data!.friends.map((f) => [f.name, f.stage]), [['Shyam', 'REWARDED']], 'first name only');
    assert.ok(!JSON.stringify(me.body).match(/\b[6-9]\d{9}\b/), "friends' numbers never shown");

    const f = await get<ReferralFunnel>(t, '/admin/referrals/funnel?days=30', { token: at });
    const n = (e: string): number => f.body.data!.steps.find((s) => s.event === e)!.count;
    assert.deepEqual([n('LINK_OPEN'), n('SIGNUP'), n('FIRST_ORDER'), n('DELIVERED'), n('REWARDED')], [1, 1, 1, 1, 1]);
    assert.equal(f.body.data!.paid, '10.00');
    const rows = await get<ReferralRow[]>(t, '/admin/referrals', { token: at });
    assert.equal(rows.body.data![0]!.stage, 'REWARDED');
    assert.equal(rows.body.data![0]!.firstOrder, no);
    assert.equal(rows.body.data![0]!.linkOpens, 1);
    assert.equal((await get(t, '/admin/referrals/funnel', { token: rtok })).status, 403);
  });

  test('REF-02 flagged (daily cap reached) → admin rejects with a reason → never paid, approve refused afterwards', async () => {
    const referrer = await createCustomer(t.db, { name: 'Ram' });
    const code = (await t.db('users').where({ id: referrer.id }).first('referral_code')).referral_code as string;
    const friend = await signup(code, 'INSTALL');
    assert.equal((await t.db('referrals').where({ referred_id: friend.id }).first('source')).source, 'INSTALL', 'came through a Play install');
    const [rid] = await t.db('referrals').where({ referred_id: friend.id }).update({ is_flagged: 1, flag_reason: 'daily cap' }).then(async () => [(await t.db('referrals').where({ referred_id: friend.id }).first('id')).id]);
    const admin = await createStaff(t.db, 'ADMIN', { globalAdmin: true });
    const at = (await issueToken(t.app, admin)).accessToken;
    const fl = await get<ReferralRow[]>(t, '/admin/referrals?status=FLAGGED', { token: at });
    assert.equal(fl.body.data!.length, 1);
    assert.equal(fl.body.data![0]!.flagReason, 'daily cap');
    assert.equal((await post(t, `/admin/referrals/${rid}/reject`, { token: at, body: { note: 'x' } })).status, 400);
    assert.equal((await post(t, `/admin/referrals/${rid}/reject`, { token: at, body: { note: 'same family phones' } })).status, 200);
    await post(t, `/admin/referrals/${rid}/approve`, { token: at, body: {} });
    assert.equal(String((await t.db('wallets').where({ user_id: referrer.id }).first('balance')).balance), '0.00', 'a rejected referral is never paid');
    assert.equal((await get<ReferralRow[]>(t, '/admin/referrals', { token: at })).body.data![0]!.stage, 'REJECTED');
    assert.ok(await t.db('audit_logs').where({ action: 'referral.reject' }).first('id'));
  });
});
