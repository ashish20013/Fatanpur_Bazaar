import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import type { ComplaintView, ComplaintWindow } from '@fb/shared-types';
import { get, post, type TestApp, createTestApp, idemKey, toReadyForPickup } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCategory, createCustomer, createProduct, createServiceableAddress, createStaff, createVillage, issueToken } from '../helpers/fixtures';

/** v2 P8a — returns at the door and complaints after delivery (A42, C149). */
describe('returns / damage (P8a)', () => {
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

  /** COD order (2 × ₹100 from a 10% shop + 1 × ₹50 default), picked up by a rider; `deliver` finishes it. */
  async function pickedUp(): Promise<{ no: string; orderId: number; aId: number; otp: string; custTok: string; riderTok: string; adminTok: string; p1Id: number; i1: number; i2: number; sellerId: number }> {
    const admin = await createStaff(t.db, 'ADMIN', { globalAdmin: true });
    const adminTok = (await issueToken(t.app, admin)).accessToken;
    const rider = await createStaff(t.db, 'DELIVERY_BOY');
    const riderTok = (await issueToken(t.app, rider)).accessToken;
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
    const orderId = Number((await t.db('orders').where({ order_number: no }).first('id')).id);
    const shopUser = await createStaff(t.db, 'SELLER' as never, { name: 'Gupta ji' });
    const [sellerId] = await t.db('sellers').insert({ user_id: shopUser.id, name: 'Gupta Kirana', slug: `gupta-r-${orderId}`, is_default: 0, commission_pct: 10, cod_enabled: 1, rating_avg: 0 });
    await t.db('order_items').where({ order_id: orderId, product_id: p1.id }).update({ seller_id: sellerId });
    const i1 = Number((await t.db('order_items').where({ order_id: orderId, product_id: p1.id }).first('id')).id);
    const i2 = Number((await t.db('order_items').where({ order_id: orderId, product_id: p2.id }).first('id')).id);
    await toReadyForPickup(t, adminTok, no);
    assert.equal((await post(t, `/admin/orders/${no}/assign`, { token: adminTok, body: { riderId: rider.id } })).status, 201);
    const a = await t.db('delivery_assignments').where({ order_id: orderId }).first('id', 'delivery_otp');
    assert.equal((await post(t, `/delivery/assignments/${a.id}/accept`, { token: riderTok })).status, 200);
    assert.equal((await post(t, `/delivery/assignments/${a.id}/pickup`, { token: riderTok })).status, 200);
    return { no, orderId, aId: Number(a.id), otp: a.delivery_otp, custTok, riderTok, adminTok, p1Id: p1.id, i1, i2, sellerId: Number(sellerId) };
  }
  const photo = (): Promise<Buffer> => sharp({ create: { width: 640, height: 480, channels: 3, background: '#884422' } }).jpeg().toBuffer();
  async function complain(tok: string, no: string, data: unknown, buf?: Buffer): Promise<{ status: number; body: { data?: ComplaintView } }> {
    const fd = new FormData();
    fd.append('data', JSON.stringify(data));
    if (buf) fd.append('photo', new Blob([new Uint8Array(buf)], { type: 'image/jpeg' }), 'p.jpg');
    const r = await fetch(`${t.baseUrl}/v1/orders/${no}/complaint`, { method: 'POST', headers: { authorization: `Bearer ${tok}` }, body: fd });
    return { status: r.status, body: (await r.json()) as never };
  }

  test('RET-01 at the door: rider takes 1 damaged item back → COD total down, damaged not restocked; not everything; only before OTP', async () => {
    const s = await pickedUp();
    const stock0 = Number((await t.db('products').where({ id: s.p1Id }).first('stock_qty')).stock_qty);
    assert.equal((await post(t, `/delivery/assignments/${s.aId}/return-items`, { token: s.riderTok, body: { items: [{ itemId: s.i1, quantity: 3 }], reason: 'DAMAGED' } })).status, 422, 'more than sent');
    assert.equal((await post(t, `/delivery/assignments/${s.aId}/return-items`, { token: s.riderTok, body: { items: [{ itemId: s.i1, quantity: 2 }, { itemId: s.i2, quantity: 1 }], reason: 'NOT_WANTED' } })).status, 422, 'everything → failed delivery, not a return');
    const r = await post<{ finalGrandTotal: string }>(t, `/delivery/assignments/${s.aId}/return-items`, { token: s.riderTok, body: { items: [{ itemId: s.i1, quantity: 1 }], reason: 'DAMAGED' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const o = await t.db('orders').where({ id: s.orderId }).first('final_items_total', 'grand_total', 'final_grand_total');
    assert.equal(o.final_items_total, '150.00', '₹250 − ₹100');
    assert.equal(Number((await t.db('products').where({ id: s.p1Id }).first('stock_qty')).stock_qty), stock0, 'damaged goods are not put back on sale');
    assert.ok(await t.db('audit_logs').where({ action: 'order.return_at_door' }).first('id'));
    assert.ok(await t.db('notifications').where({ type: 'order.adjusted' }).first('id'), 'customer told');
    // another rider cannot touch it
    const other = await createStaff(t.db, 'DELIVERY_BOY');
    assert.ok([403, 404].includes((await post(t, `/delivery/assignments/${s.aId}/return-items`, { token: (await issueToken(t.app, other)).accessToken, body: { items: [{ itemId: s.i2, quantity: 1 }], reason: 'NOT_WANTED' } })).status));
    // deliver; the shop's ledger counts only what it sold (1 × ₹100)
    assert.equal((await post(t, `/delivery/assignments/${s.aId}/complete`, { token: s.riderTok, body: { otp: s.otp } })).status, 200);
    assert.equal((await t.db('seller_ledger').where({ seller_id: s.sellerId, kind: 'SALE' }).first('gross')).gross, '100.00');
    assert.equal((await post(t, `/delivery/assignments/${s.aId}/return-items`, { token: s.riderTok, body: { items: [{ itemId: s.i2, quantity: 1 }], reason: 'NOT_WANTED' } })).status, 422, 'after the OTP → a complaint, not a door return');
  });

  test('RET-02 complaint: photo required, within the window, one per order; refund to wallet ≤ claimed; shop share off its ledger', async () => {
    const s = await pickedUp();
    assert.equal((await post(t, `/delivery/assignments/${s.aId}/complete`, { token: s.riderTok, body: { otp: s.otp } })).status, 200);
    const w = await get<ComplaintWindow>(t, `/orders/${s.no}/complaint`, { token: s.custTok });
    assert.equal(w.body.data!.open, true);
    const data = { reason: 'DAMAGED', note: 'tamatar kuchle the', items: [{ orderItemId: s.i1, quantity: 1 }] };
    assert.equal((await complain(s.custTok, s.no, data)).status, 400, 'photo required');
    assert.equal((await complain(s.custTok, s.no, data, Buffer.from('<svg onload=alert(1)>'))).status >= 400, true, 'not an image');
    const other = await createCustomer(t.db);
    assert.equal((await complain((await issueToken(t.app, other)).accessToken, s.no, data, await photo())).status, 404, 'not your order');
    const c = await complain(s.custTok, s.no, data, await photo());
    assert.equal(c.status, 201, JSON.stringify(c.body));
    assert.equal(c.body.data!.claimedAmount, '100.00');
    assert.equal((await complain(s.custTok, s.no, data, await photo())).status, 409, 'one per order');
    const q = await get<ComplaintView[]>(t, '/admin/complaints', { token: s.adminTok });
    assert.equal(q.body.data!.length, 1);
    const pic = await fetch(`${t.baseUrl}${q.body.data![0]!.photoUrl}`, { headers: { authorization: `Bearer ${s.adminTok}` } });
    assert.equal(pic.status, 200);
    assert.equal(Buffer.from(await pic.arrayBuffer()).subarray(0, 3).toString('hex'), 'ffd8ff', 'a real picture, not a Buffer written as JSON');
    assert.equal((await post(t, `/admin/complaints/${c.body.data!.id}/resolve`, { token: s.adminTok, body: { action: 'REFUND', amount: '150.00' } })).status, 422, 'more than claimed');
    const r = await post<ComplaintView>(t, `/admin/complaints/${c.body.data!.id}/resolve`, { token: s.adminTok, body: { action: 'REFUND', note: 'photo saaf hai' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.data!.status, 'REFUNDED');
    const cust = await t.db('orders').where({ order_number: s.no }).first('customer_id');
    assert.equal(String((await t.db('wallets').where({ user_id: cust.customer_id }).first('balance')).balance), '100.00');
    const adj = await t.db('seller_ledger').where({ seller_id: s.sellerId, kind: 'ADJUST' }).first();
    assert.equal(adj.net, '-90.00', 'the shop loses ₹100 − its 10% commission');
    assert.equal((await post(t, `/admin/complaints/${c.body.data!.id}/resolve`, { token: s.adminTok, body: { action: 'REJECT', note: 'xyz' } })).status, 409, 'already resolved');
    assert.ok(await t.db('notifications').where({ type: 'complaint.refunded' }).first('id'));
    const sup = await createStaff(t.db, 'DELIVERY_BOY');
    assert.equal((await get(t, '/admin/complaints', { token: (await issueToken(t.app, sup)).accessToken })).status, 403);
  });

  test('RET-03 window closes; reject needs a reason; too many in 30 days → flagged', async () => {
    const s = await pickedUp();
    assert.equal((await post(t, `/delivery/assignments/${s.aId}/complete`, { token: s.riderTok, body: { otp: s.otp } })).status, 200);
    // three earlier complaints this month (other orders)
    const cust = Number((await t.db('orders').where({ order_number: s.no }).first('customer_id')).customer_id);
    await t.db('order_complaints').insert([1, 2, 3].map((k) => ({ order_id: 900000 + k, customer_id: cust, reason: 'OTHER', photo_path: 'x', claimed_amount: '1.00', status: 'REJECTED' })));
    const c = await complain(s.custTok, s.no, { reason: 'QUALITY', items: [{ orderItemId: s.i2, quantity: 1 }] }, await photo());
    assert.equal(c.status, 201);
    const q = (await get<ComplaintView[]>(t, '/admin/complaints', { token: s.adminTok })).body.data!.find((x) => x.orderNumber === s.no)!;
    assert.equal(q.flagged, true, '4th in 30 days');
    assert.equal((await post(t, `/admin/complaints/${c.body.data!.id}/resolve`, { token: s.adminTok, body: { action: 'REJECT' } })).status, 400);
    assert.equal((await post(t, `/admin/complaints/${c.body.data!.id}/resolve`, { token: s.adminTok, body: { action: 'REJECT', note: 'photo me kuch kharab nahi' } })).status, 200);
    // a second order delivered 10 minutes ago: window closed
    const s2 = await pickedUp();
    assert.equal((await post(t, `/delivery/assignments/${s2.aId}/complete`, { token: s2.riderTok, body: { otp: s2.otp } })).status, 200);
    await t.db('orders').where({ order_number: s2.no }).update({ delivered_at: t.db.raw('NOW() - INTERVAL 10 MINUTE') });
    assert.equal((await get<ComplaintWindow>(t, `/orders/${s2.no}/complaint`, { token: s2.custTok })).body.data!.open, false);
    assert.equal((await complain(s2.custTok, s2.no, { reason: 'DAMAGED', items: [{ orderItemId: s2.i2, quantity: 1 }] }, await photo())).status, 422);
  });
});
