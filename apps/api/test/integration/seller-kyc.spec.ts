import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { PayoutBank, PayoutDue, SellerHome } from '@fb/shared-types';
import { del, get, post, put, type TestApp, createTestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCustomer, createStaff, issueToken, setSetting } from '../helpers/fixtures';

/** v2 P7c — a shop's KYC, pin and bank (A41, §11, §12); approval makes the shop; admin links a login to a hand-made shop. */
describe('shop KYC + login (P7c)', () => {
  let t: TestApp;
  before(async () => {
    t = await createTestApp();
  });
  after(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
    await setSetting(t.db, () => t.cache.delPrefix(''), 'feature_partner_apply_enabled', '1');
  });
  const shop = { address: 'Station road, Raniganj', gstin: '09ABCDE1234F1Z5', fssai: '12345678901234', aadhaarLast4: '4321', pin: { lat: 25.7421234, lng: 81.9541234 }, bank: { holder: 'Shyam Gupta', account: '001122334455', ifsc: 'pune0123456' } };
  const body = { requestedRole: 'SELLER', fullName: 'Shyam Gupta', businessName: 'Gupta Kirana', villageText: 'Raniganj', shop };

  test('KYC-01 a shop must give KYC; bank sealed (only IFSC + last 4 shown); pin checked; Aadhaar only 4 digits', async () => {
    const c = await createCustomer(t.db);
    const tok = (await issueToken(t.app, c)).accessToken;
    assert.equal((await post(t, '/partners/applications', { token: tok, body: { ...body, shop: undefined } })).status, 400, 'no KYC');
    assert.equal((await post(t, '/partners/applications', { token: tok, body: { ...body, shop: { ...shop, aadhaarLast4: '123456789012' } } })).status, 400, 'full Aadhaar refused');
    assert.equal((await post(t, '/partners/applications', { token: tok, body: { ...body, shop: { ...shop, pin: { lat: 51.5, lng: -0.12 } } } })).status, 400, 'pin outside India');
    assert.equal((await post(t, '/partners/applications', { token: tok, body: { ...body, shop: { ...shop, bank: { ...shop.bank, ifsc: 'XX' } } } })).status, 400, 'bad IFSC');
    const ok = await post(t, '/partners/applications', { token: tok, body });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    const row = await t.db('partner_applications').where({ user_id: c.id }).first();
    assert.ok(String(row.bank_enc).startsWith('bank:'), 'sealed');
    assert.ok(!String(row.bank_enc).includes('001122334455'));
    assert.equal(row.bank_last4, '4455');
    assert.equal(row.bank_ifsc, 'PUNE0123456', 'IFSC upper-cased');
    assert.equal(String(row.pin_lat), '25.7421234', 'exact, not rounded (§11.7)');
    assert.equal(row.pin_source, 'MAP_PIN');
    const admin = await createStaff(t.db, 'ADMIN');
    const list = await get<{ shop: unknown }[]>(t, '/admin/partners', { token: (await issueToken(t.app, admin)).accessToken });
    const txt = JSON.stringify(list.body);
    assert.ok(txt.includes('4455') && txt.includes('PUNE0123456'));
    assert.ok(!txt.includes('001122334455'), 'full account never in the list');
  });

  test('KYC-02 approve → the shop is made (login, pin, KYC, commission); shop panel works; full bank only via payouts, audited', async () => {
    const c = await createCustomer(t.db);
    const tok = (await issueToken(t.app, c)).accessToken;
    const id = (await post<{ id: number }>(t, '/partners/applications', { token: tok, body })).body.data!.id;
    const admin = await createStaff(t.db, 'ADMIN');
    const at = (await issueToken(t.app, admin)).accessToken;
    assert.equal((await post(t, `/admin/partners/${id}/approve`, { token: at, body: {} })).status, 201);
    const s = await t.db('sellers').where({ user_id: c.id }).first();
    assert.equal(s.name, 'Gupta Kirana');
    assert.equal(s.commission_pct, '10.00');
    assert.equal(String(s.lat), '25.7421234');
    assert.equal(s.gstin, '09ABCDE1234F1Z5');
    assert.equal(s.bank_last4, '4455');
    assert.equal((await t.db('users').where({ id: c.id }).first('role')).role, 'SELLER');
    assert.equal((await t.db('partner_applications').where({ id }).first('seller_id')).seller_id, s.id);
    const st = (await issueToken(t.app, { ...c, role: 'SELLER' } as never)).accessToken;
    const home = await get<SellerHome>(t, '/seller/home', { token: st });
    assert.equal(home.status, 200, JSON.stringify(home.body));
    assert.equal(home.body.data!.pin!.lat, '25.7421234');
    // the shop moves its pin; outside India refused
    assert.equal((await put(t, '/seller/pin', { token: st, body: { lat: 48.85, lng: 2.35 } })).status, 400);
    const moved = await put<{ lat: string }>(t, '/seller/pin', { token: st, body: { lat: 25.7433333, lng: 81.9555555 } });
    assert.equal(moved.status, 200);
    assert.equal(String((await t.db('sellers').where({ id: s.id }).first('lat')).lat), '25.7433333');
    // bank: summary on dues, full only through the audited endpoint, only with payouts.manage
    await t.db('seller_ledger').insert({ seller_id: s.id, kind: 'ADJUST', gross: '50.00', commission_pct: '0.00', commission: '0.00', net: '50.00' });
    const due = (await get<PayoutDue[]>(t, '/admin/payouts/due', { token: at })).body.data!;
    assert.deepEqual(due.find((d) => d.party === 'SELLER')!.bank, { ifsc: 'PUNE0123456', last4: '4455' });
    const bank = await get<PayoutBank>(t, `/admin/payouts/bank/${s.id}`, { token: at });
    assert.equal(bank.body.data!.account, '001122334455');
    assert.ok(await t.db('audit_logs').where({ action: 'bank.view', entity_id: s.id }).first('id'), 'who looked is recorded');
    assert.equal((await get(t, `/admin/payouts/bank/${s.id}`, { token: st })).status, 403);
  });

  test('KYC-03 approve linking an existing shop; admin links / unlinks a login by phone', async () => {
    const admin = await createStaff(t.db, 'ADMIN');
    const at = (await issueToken(t.app, admin)).accessToken;
    const [handMade] = await t.db('sellers').insert({ name: 'Verma Store', slug: 'verma-k', is_default: 0, commission_pct: 5, cod_enabled: 1, rating_avg: 0, address: 'Old address' });
    const defaultShop = (await t.db('sellers').where({ is_default: 1 }).first('id'))?.id;
    // 1) an application linked to the hand-made shop: name and address stay, missing KYC is filled
    const c = await createCustomer(t.db);
    const id = (await post<{ id: number }>(t, '/partners/applications', { token: (await issueToken(t.app, c)).accessToken, body })).body.data!.id;
    assert.equal((await post(t, `/admin/partners/${id}/approve`, { token: at, body: { sellerId: handMade } })).status, 201);
    const s = await t.db('sellers').where({ id: handMade }).first();
    assert.equal(Number(s.user_id), c.id);
    assert.equal(s.address, 'Old address', 'not overwritten');
    assert.equal(s.bank_last4, '4455', 'filled from the application');
    assert.equal(s.commission_pct, '5.00');
    // 2) unlink → customer again
    assert.equal((await del(t, `/admin/sellers/${handMade}/owner`, { token: at })).status, 200);
    assert.equal((await t.db('users').where({ id: c.id }).first('role')).role, 'CUSTOMER');
    // 3) link by phone
    const unknown = await put(t, `/admin/sellers/${handMade}/owner`, { token: at, body: { phone: '9999999990' } });
    assert.equal(unknown.status, 409, 'no account yet');
    const c2 = await createCustomer(t.db);
    const ok = await put(t, `/admin/sellers/${handMade}/owner`, { token: at, body: { phone: c2.phone } });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal((await t.db('users').where({ id: c2.id }).first('role')).role, 'SELLER');
    assert.ok(await t.db('audit_logs').where({ action: 'seller.owner_link' }).first('id'));
    assert.equal((await put(t, `/admin/sellers/${handMade}/owner`, { token: at, body: { phone: c.phone } })).status, 409, 'already has a login');
    if (defaultShop) assert.equal((await put(t, `/admin/sellers/${defaultShop}/owner`, { token: at, body: { phone: c.phone } })).status, 409, 'default shop never');
    const rider = await createStaff(t.db, 'DELIVERY_BOY');
    const [other] = await t.db('sellers').insert({ name: 'Third', slug: 'third-k', is_default: 0, commission_pct: 5, cod_enabled: 1, rating_avg: 0 });
    assert.equal((await put(t, `/admin/sellers/${other}/owner`, { token: at, body: { phone: rider.phone } })).status, 200, 'C292: a rider may own a shop too');
    assert.equal((await t.db('users').where({ id: rider.id }).first('role')).role, 'DELIVERY_BOY', 'and stays a rider');
    assert.deepEqual(await t.db('user_roles').where({ user_id: rider.id }).pluck('role'), ['SELLER']);
    // who may: a supervisor may not
    const sup = await createStaff(t.db, 'SUPERVISOR');
    assert.equal((await put(t, `/admin/sellers/${other}/owner`, { token: (await issueToken(t.app, sup)).accessToken, body: { phone: c.phone } })).status, 403);
  });
});
