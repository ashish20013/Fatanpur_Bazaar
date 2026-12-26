import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { PayoutDue, PayoutRecord, SellerHome, SellerMoney } from '@fb/shared-types';
import { get, post, type TestApp, createTestApp, idemKey, toReadyForPickup } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCategory, createCustomer, createProduct, createServiceableAddress, createStaff, createVillage, issueToken } from '../helpers/fixtures';
import { PayoutsService } from '../../src/modules/payouts/payouts.service';

/** v2 P7b — partner money: shop ledger after commission, manual payouts, reminders (A41, C146). */
describe('partner payouts (P7b)', () => {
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

  /** A COD order with one line from a 10%-commission shop, taken all the way to DELIVERED by a rider. */
  async function delivered(): Promise<{ no: string; sellerId: number; sellerTok: string; adminTok: string; riderId: number; riderTok: string }> {
    const admin = await createStaff(t.db, 'ADMIN', { globalAdmin: true });
    const adminTok = (await issueToken(t.app, admin)).accessToken;
    const rider = await createStaff(t.db, 'DELIVERY_BOY');
    const riderTok = (await issueToken(t.app, rider)).accessToken;
    const customer = await createCustomer(t.db);
    const custTok = (await issueToken(t.app, customer)).accessToken;
    const village = await createVillage(t.db, { isActive: true, distanceKm: 2 });
    const addressId = await createServiceableAddress(t.db, customer.id, { villageId: village.id });
    const cat = await createCategory(t.db);
    const p1 = await createProduct(t.db, cat.id, { price: '123.45', mrp: '123.45', stockQty: 10 });
    const p2 = await createProduct(t.db, cat.id, { price: '50.00', mrp: '50.00', stockQty: 10 });
    const res = await post<{ orderNumber: string }>(t, '/orders', { token: custTok, idempotencyKey: idemKey(), body: { addressId, items: [{ productId: p1.id, quantity: 2 }, { productId: p2.id, quantity: 1 }], paymentMethod: 'COD' } });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const no = res.body.data!.orderNumber;
    const shopUser = await createStaff(t.db, 'SELLER' as never, { name: 'Gupta ji' });
    const [sellerId] = await t.db('sellers').insert({ user_id: shopUser.id, name: 'Gupta Kirana', slug: 'gupta-p', is_default: 0, commission_pct: 10, cod_enabled: 1, rating_avg: 0 });
    const orderId = Number((await t.db('orders').where({ order_number: no }).first('id')).id);
    await t.db('order_items').where({ order_id: orderId, product_id: p1.id }).update({ seller_id: sellerId, seller_name: 'Gupta Kirana' });
    await toReadyForPickup(t, adminTok, no);
    assert.equal((await post(t, `/admin/orders/${no}/assign`, { token: adminTok, body: { riderId: rider.id } })).status, 201);
    const a = await t.db('delivery_assignments').where({ order_id: orderId }).first('id', 'delivery_otp');
    assert.equal((await post(t, `/delivery/assignments/${a.id}/accept`, { token: riderTok })).status, 200);
    assert.equal((await post(t, `/delivery/assignments/${a.id}/pickup`, { token: riderTok })).status, 200);
    assert.equal((await post(t, `/delivery/assignments/${a.id}/complete`, { token: riderTok, body: { otp: a.delivery_otp } })).status, 200);
    return { no, sellerId: Number(sellerId), sellerTok: (await issueToken(t.app, shopUser)).accessToken, adminTok, riderId: rider.id, riderTok };
  }

  test('PAY-01 delivered order → shop ledger after commission (once); due list; shop statement', async () => {
    const s = await delivered();
    const rows = await t.db('seller_ledger').where({ seller_id: s.sellerId });
    assert.equal(rows.length, 1, 'one SALE row for the shop (default-shop line gets none)');
    assert.equal(rows[0].gross, '246.90');
    assert.equal(rows[0].commission, '24.69', '10% of ₹246.90');
    assert.equal(rows[0].net, '222.21');
    await t.db.transaction((trx) => t.app.get(PayoutsService).recordSales(trx, rows[0].order_id));
    assert.equal((await t.db('seller_ledger').where({ seller_id: s.sellerId })).length, 1, 'idempotent');

    const due = await get<PayoutDue[]>(t, '/admin/payouts/due', { token: s.adminTok });
    assert.equal(due.status, 200);
    const shop = due.body.data!.find((d) => d.party === 'SELLER')!;
    assert.equal(shop.due, '222.21');
    assert.equal(shop.level, 'OK');
    const rider = due.body.data!.find((d) => d.party === 'RIDER' && d.partyId === s.riderId)!;
    assert.ok(Number(rider.due) > 0, 'the rider’s delivery earning is owed too');

    const home = await get<SellerHome>(t, '/seller/home', { token: s.sellerTok });
    assert.equal(home.body.data!.due, '222.21');
    const money = await get<SellerMoney>(t, '/seller/money', { token: s.sellerTok });
    assert.equal(money.body.data!.due, '222.21');
    assert.equal(money.body.data!.rows[0]!.orderNumber, s.no);
    assert.ok(!/\b[6-9]\d{9}\b/.test(JSON.stringify(money.body)), 'no numbers in the statement');
  });

  test('PAY-02 "भेज दिया": exact amount + UTR; rows marked paid; shop told; audit; wrong amount / no UTR refused', async () => {
    const s = await delivered();
    const base = { party: 'SELLER', partyId: s.sellerId, method: 'BANK', paidOn: new Date().toISOString().slice(0, 10) };
    assert.equal((await post(t, '/admin/payouts', { token: s.adminTok, body: { ...base, amount: '200.00', reference: 'UTR12345' } })).status, 422, 'not the due total');
    assert.equal((await post(t, '/admin/payouts', { token: s.adminTok, body: { ...base, amount: '222.21' } })).status, 400, 'bank payment needs its UTR');
    assert.equal((await post(t, '/admin/payouts', { token: s.adminTok, body: { ...base, amount: '222.21', reference: 'UTR12345', paidOn: '2099-01-01' } })).status, 400, 'not a future date');
    const ok = await post<PayoutRecord>(t, '/admin/payouts', { token: s.adminTok, body: { ...base, amount: '222.21', reference: 'UTR12345' } });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    assert.equal(ok.body.data!.name, 'Gupta Kirana');
    assert.equal(ok.body.data!.reference, 'UTR12345');
    assert.equal((await t.db('seller_ledger').whereNull('payout_id').where({ seller_id: s.sellerId })).length, 0);
    assert.equal((await post(t, '/admin/payouts', { token: s.adminTok, body: { ...base, amount: '222.21', reference: 'UTR12345' } })).status, 409, 'nothing left to pay');
    assert.ok(await t.db('notifications').where({ type: 'payout.sent' }).first('id'), 'the shop is told');
    assert.ok(await t.db('audit_logs').where({ action: 'payout.seller' }).first('id'));
    const money = (await get<SellerMoney>(t, '/seller/money', { token: s.sellerTok })).body.data!;
    assert.equal(money.due, '0.00');
    assert.equal(money.paidTotal, '222.21');
    assert.ok(money.rows.some((r) => r.kind === 'PAYOUT' && r.reference === 'UTR12345'));
    const hist = await get<PayoutRecord[]>(t, '/admin/payouts?party=SELLER', { token: s.adminTok });
    assert.equal(hist.body.data!.length, 1);
  });

  test('PAY-03 rider payout = wallet PAYOUT (up to the balance); 12 h reminder, 24 h red alert, once a day; permission', async () => {
    const s = await delivered();
    const bal = String((await t.db('wallets').where({ user_id: s.riderId }).first('balance')).balance);
    assert.equal((await post(t, '/admin/payouts', { token: s.adminTok, body: { party: 'RIDER', partyId: s.riderId, amount: '9999.00', method: 'CASH', paidOn: new Date().toISOString().slice(0, 10) } })).status, 422, 'more than owed');
    // The shop's row is two days old, the rider's 15 hours: ALERT and REMIND.
    await t.db('seller_ledger').update({ earned_at: t.db.raw('NOW() - INTERVAL 50 HOUR') });
    await t.db('wallet_transactions').where({ source: 'RIDER_EARNING' }).update({ created_at: t.db.raw('NOW() - INTERVAL 15 HOUR') });
    const due = (await get<PayoutDue[]>(t, '/admin/payouts/due', { token: s.adminTok })).body.data!;
    assert.equal(due[0]!.party, 'SELLER', 'oldest first');
    assert.equal(due[0]!.level, 'ALERT');
    assert.equal(due.find((d) => d.party === 'RIDER')!.level, 'REMIND');
    const svc = t.app.get(PayoutsService);
    assert.equal(await svc.remind(), 'reminded 2');
    await svc.remind();
    assert.equal(Number((await t.db('notifications').whereIn('type', ['payout.alert', 'payout.remind']).count({ n: '*' }).first())!.n), 2, 'once a day per partner (one admin)');
    const r = await post(t, '/admin/payouts', { token: s.adminTok, body: { party: 'RIDER', partyId: s.riderId, amount: bal, method: 'UPI', reference: 'UPI998877', paidOn: new Date().toISOString().slice(0, 10) } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(String((await t.db('wallets').where({ user_id: s.riderId }).first('balance')).balance), '0.00');
    assert.ok(!(await get<PayoutDue[]>(t, '/admin/payouts/due', { token: s.adminTok })).body.data!.some((d) => d.party === 'RIDER'));
    // who may: not a rider, not a shop, not a scoped admin without the permission
    assert.equal((await get(t, '/admin/payouts/due', { token: s.riderTok })).status, 403);
    assert.equal((await get(t, '/admin/payouts/due', { token: s.sellerTok })).status, 403);
    const scoped = await createStaff(t.db, 'ADMIN', { name: 'Manager', globalAdmin: false });
    await t.db('role_permissions').where({ role: 'ADMIN', permission_code: 'payouts.manage' }).delete();
    t.cache.delPrefix('');
    const sc = (await issueToken(t.app, scoped)).accessToken;
    assert.equal((await get(t, '/admin/payouts/due', { token: sc })).status, 403);
    await t.db('role_permissions').insert({ role: 'ADMIN', permission_code: 'payouts.manage' });
  });
});
