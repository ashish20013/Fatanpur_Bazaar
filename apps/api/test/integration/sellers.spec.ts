import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { CartView, ProductCard, ProductDetail } from '@fb/shared-types';
import { get, idemKey, patch, post, put, type TestApp, createTestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCategory, createCustomer, createProduct, createServiceableAddress, createStaff, grantPermission, issueToken } from '../helpers/fixtures';

/** v2 P3a — sellers, offers, automatic best seller (A33–A35; owner decisions C79–C81). */
describe('sellers + offers (P3a)', () => {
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

  const owner = async () => (await issueToken(t.app, await createStaff(t.db, 'ADMIN', { globalAdmin: true }))).accessToken;
  const sup = async () => (await issueToken(t.app, await createStaff(t.db, 'SUPERVISOR'))).accessToken;

  async function setup(price = '50.00', stock = 10) {
    const cat = await createCategory(t.db, { vertical: 'GROCERY' });
    const p = await createProduct(t.db, cat.id, { price, stockQty: stock });
    const tok = await owner();
    const seller = await post<{ id: number }>(t, '/admin/sellers', { token: tok, body: { name: 'Sharma Kirana', nameHi: 'शर्मा किराना', address: 'Raniganj' } });
    assert.equal(seller.status, 201, JSON.stringify(seller.body));
    return { cat, p, tok, sellerId: seller.body.data!.id };
  }
  async function approvedOffer(s: Awaited<ReturnType<typeof setup>>, body: Record<string, unknown>) {
    const o = await post<{ id: number; status: string }>(t, `/admin/products/${s.p.id}/offers`, { token: s.tok, body: { sellerId: s.sellerId, ...body } });
    assert.equal(o.status, 201, JSON.stringify(o.body));
    assert.equal(o.body.data!.status, 'PENDING');
    const a = await post(t, `/admin/offers/${o.body.data!.id}/approve`, { token: s.tok, body: {} });
    assert.equal(a.status, 201, JSON.stringify(a.body));
    return o.body.data!.id;
  }
  const card = async (slug: string) => {
    const r = await get<ProductCard[]>(t, '/catalog/products?perPage=50');
    assert.equal(r.status, 200, JSON.stringify(r.body).slice(0, 400));
    return (r.body.data as ProductCard[]).find((c) => c.slug === slug);
  };
  const detail = async (slug: string) => (await get<ProductDetail>(t, `/catalog/products/${slug}`)).body.data as ProductDetail;
  async function customer() {
    const u = await createCustomer(t.db);
    const token = (await issueToken(t.app, u)).accessToken;
    const addressId = await createServiceableAddress(t.db, u.id);
    return { u, token, addressId };
  }

  test('SELL-01 only the default seller → cards and product page exactly as before (C79)', async () => {
    const { p } = await setup();
    const c = await card(p.slug);
    assert.ok(c);
    assert.equal(c.price, '50.00');
    assert.equal(c.offerId, null);
    assert.equal(c.seller, null);
    assert.equal(c.otherSellers, 0);
    const d = await detail(p.slug);
    assert.equal(d.offers?.length, 1);
    assert.equal(d.offers?.[0].seller.isDefault, true);
    assert.equal(d.offers?.[0].isBest, true);
  });

  test("SELL-01b our supplier's name never stands beside another shop's price: card, page and order", async () => {
    const s = await setup('50.00', 10);
    const [sup] = (await t.db('suppliers').insert({ name: 'Verma Store', name_hi: 'वर्मा स्टोर', mediator_note: 'वर्मा स्टोर से' })) as [number];
    await t.db('products').where({ id: s.p.id }).update({ supplier_id: sup });
    await t.db('suppliers').where({ id: sup }).update({ show_on_product: 1 });
    t.cache.delPrefix('');
    assert.equal((await detail(s.p.slug)).supplierName, 'वर्मा स्टोर', 'our own stock: the supplier may be named');
    const offerId = await approvedOffer(s, { price: '45.00', stockQty: 10 });
    const d = await detail(s.p.slug);
    assert.deepEqual([d.seller?.nameHi, d.supplierName, d.supplierNote, d.supplier], ['शर्मा किराना', null, null, null]);
    assert.equal((await card(s.p.slug))?.supplierName, null);
    const c = await customer();
    const o = await post(t, '/orders', { token: c.token, idempotencyKey: idemKey(), body: { addressId: c.addressId, items: [{ productId: s.p.id, offerId, quantity: 1 }], paymentMethod: 'COD' } });
    assert.equal(o.status, 201, JSON.stringify(o.body));
    const it = await t.db('order_items').first('supplier_name', 'seller_name');
    assert.equal(it.supplier_name, null);
    assert.ok(it.seller_name);
  });

  test('SELL-02 a pending offer is invisible; approved + cheaper → it is the best seller on card and page', async () => {
    const s = await setup('50.00', 10);
    const o = await post<{ id: number }>(t, `/admin/products/${s.p.id}/offers`, { token: s.tok, body: { sellerId: s.sellerId, price: '45.00', stockQty: 10 } });
    assert.equal((await card(s.p.slug))?.otherSellers, 0, 'PENDING not shown');
    await post(t, `/admin/offers/${o.body.data!.id}/approve`, { token: s.tok, body: {} });
    const c = await card(s.p.slug);
    assert.equal(c?.price, '45.00');
    assert.equal(c?.offerId, o.body.data!.id);
    assert.equal(c?.seller?.nameHi, 'शर्मा किराना');
    assert.equal(c?.otherSellers, 1);
    const d = await detail(s.p.slug);
    assert.equal(d.offers?.length, 2);
    assert.equal(d.offers?.[0].offerId, o.body.data!.id, 'best first');
    assert.equal(d.offers?.[0].isBest, true);
    assert.equal(d.price, '45.00');
  });

  test('SELL-03 default seller: never paused, and its offer is the product row (no seller_offers row)', async () => {
    const s = await setup();
    const def = await t.db('sellers').where({ is_default: 1 }).first('id');
    const pause = await patch(t, `/admin/sellers/${def.id}`, { token: s.tok, body: { status: 'PAUSED', reason: 'test' } });
    assert.equal(pause.status, 422);
    const add = await post(t, `/admin/products/${s.p.id}/offers`, { token: s.tok, body: { sellerId: def.id, price: '40.00', stockQty: 5 } });
    assert.equal(add.status, 422);
    assert.equal((await t.db('seller_offers').count({ n: '*' }))[0].n, 0);
  });

  test('SELL-04 order from another shop: its offer stock goes down, product stock untouched; cancel puts it back', async () => {
    const s = await setup('50.00', 10);
    const offerId = await approvedOffer(s, { price: '45.00', stockQty: 4 });
    const c = await customer();
    const placed = await post<{ orderNumber: string }>(t, '/orders', { token: c.token, idempotencyKey: idemKey(), body: { addressId: c.addressId, items: [{ productId: s.p.id, quantity: 3, offerId }], paymentMethod: 'COD' } });
    assert.equal(placed.status, 201, JSON.stringify(placed.body));
    assert.equal(Number((await t.db('seller_offers').where({ id: offerId }).first('stock_qty')).stock_qty), 1);
    assert.equal(Number((await t.db('products').where({ id: s.p.id }).first('stock_qty')).stock_qty), 10, 'default stock untouched');
    const item = await t.db('order_items').first('unit_price', 'seller_id', 'offer_id', 'seller_name');
    assert.equal(String(item.unit_price), '45.00');
    assert.equal(Number(item.seller_id), s.sellerId);
    assert.equal(item.seller_name, 'शर्मा किराना');
    const detailRes = await get<{ items: { sellerName: string }[] }>(t, `/orders/${placed.body.data!.orderNumber}`, { token: c.token });
    assert.equal(detailRes.body.data!.items[0].sellerName, 'शर्मा किराना');
    // more than the shop has → refused with the shop's real count
    const over = await post(t, '/orders', { token: c.token, idempotencyKey: idemKey(), body: { addressId: c.addressId, items: [{ productId: s.p.id, quantity: 2, offerId }], paymentMethod: 'COD' } });
    assert.equal(over.status, 422);
    const cancel = await post(t, `/orders/${placed.body.data!.orderNumber}/cancel`, { token: c.token, body: { reason: 'मन बदल गया' } });
    assert.ok([200, 201].includes(cancel.status), JSON.stringify(cancel.body));
    assert.equal(Number((await t.db('seller_offers').where({ id: offerId }).first('stock_qty')).stock_qty), 4, 'restocked to the same shop');
    assert.ok(await t.db('inventory_logs').where({ offer_id: offerId, reason: 'CANCEL' }).first('id'));
  });

  test('SELL-05 removed offer → cart says pick another shop; order with it is refused', async () => {
    const s = await setup();
    const offerId = await approvedOffer(s, { price: '45.00', stockQty: 5 });
    const c = await customer();
    const add = await post<CartView>(t, '/cart/items', { token: c.token, body: { productId: s.p.id, quantity: 1, offerId } });
    assert.equal(add.status, 201, JSON.stringify(add.body));
    assert.equal(add.body.data!.items[0].offerId, offerId);
    assert.equal(add.body.data!.items[0].seller?.nameHi, 'शर्मा किराना');
    assert.equal(add.body.data!.items[0].price, '45.00');
    const noReason = await post(t, `/admin/offers/${offerId}/remove`, { token: s.tok, body: {} });
    assert.equal(noReason.status, 422, 'reason is required');
    await post(t, `/admin/offers/${offerId}/remove`, { token: s.tok, body: { reason: 'दुकान ने बेचना बंद किया' } });
    const view = (await get<CartView>(t, '/cart', { token: c.token })).body.data!;
    assert.deepEqual(view.items[0].issues, ['UNAVAILABLE']);
    assert.match(view.warnings[0].message, /दूसरी दुकान चुनें/);
    const o = await post(t, '/orders', { token: c.token, idempotencyKey: idemKey(), body: { addressId: c.addressId, items: [{ productId: s.p.id, quantity: 1, offerId }], paymentMethod: 'COD' } });
    assert.equal(o.status, 422);
  });

  test('SELL-06 a shop with COD off: COD refused for its item, online still possible (A31 one more level)', async () => {
    const s = await setup();
    const offerId = await approvedOffer(s, { price: '45.00', stockQty: 5, codEnabled: false });
    const c = await customer();
    const cod = await post(t, '/orders', { token: c.token, idempotencyKey: idemKey(), body: { addressId: c.addressId, items: [{ productId: s.p.id, quantity: 1, offerId }], paymentMethod: 'COD' } });
    assert.equal(cod.status, 422, JSON.stringify(cod.body));
    const upi = await post(t, '/orders', { token: c.token, idempotencyKey: idemKey(), body: { addressId: c.addressId, items: [{ productId: s.p.id, quantity: 1, offerId }], paymentMethod: 'UPI' } });
    assert.equal(upi.status, 201, JSON.stringify(upi.body));
    // the default seller's item is still COD
    const def = await post(t, '/orders', { token: c.token, idempotencyKey: idemKey(), body: { addressId: c.addressId, items: [{ productId: s.p.id, quantity: 1 }], paymentMethod: 'COD' } });
    assert.equal(def.status, 201, JSON.stringify(def.body));
  });

  test('SELL-07 admin pin: pinned default seller wins over a cheaper shop; unpin → automatic again; audited', async () => {
    const s = await setup('50.00', 10);
    const offerId = await approvedOffer(s, { price: '40.00', stockQty: 10 });
    assert.equal((await card(s.p.slug))?.offerId, offerId);
    const def = await t.db('sellers').where({ is_default: 1 }).first('id');
    assert.equal((await put(t, `/admin/products/${s.p.id}/pin`, { token: s.tok, body: { sellerId: def.id } })).status, 200);
    const pinned = await card(s.p.slug);
    assert.equal(pinned?.offerId, null);
    assert.equal(pinned?.price, '50.00');
    await put(t, `/admin/products/${s.p.id}/pin`, { token: s.tok, body: { sellerId: null } });
    assert.equal((await card(s.p.slug))?.offerId, offerId);
    assert.ok(await t.db('audit_logs').where({ action: 'product.pin_seller' }).first('id'));
  });

  test('SELL-08 permissions: supervisor reads but cannot add sellers; a manager’s price edit sends the offer back to review, the owner’s stands (C314)', async () => {
    const s = await setup();
    const st = await sup();
    assert.equal((await get(t, '/admin/sellers', { token: st })).status, 200);
    assert.equal((await post(t, '/admin/sellers', { token: st, body: { name: 'X Store' } })).status, 403);
    const offerId = await approvedOffer(s, { price: '45.00', stockQty: 5 });
    const own = await patch<{ status: string; price: string }>(t, `/admin/offers/${offerId}`, { token: s.tok, body: { price: '46.00' } });
    assert.deepEqual([own.body.data!.status, own.body.data!.price], ['APPROVED', '46.00'], 'the owner needs no second look');
    const mgr = await createStaff(t.db, 'ADMIN', { globalAdmin: false });
    for (const p of ['products.manage', 'products.price_change'] as const) await grantPermission(t.db, mgr.id, p, true, mgr.id);
    const manager = (await issueToken(t.app, mgr)).accessToken;
    const ch = await patch<{ status: string; price: string }>(t, `/admin/offers/${offerId}`, { token: manager, body: { price: '47.00' } });
    assert.equal(ch.status, 200, JSON.stringify(ch.body));
    assert.equal(ch.body.data!.status, 'PENDING', 'a new price is reviewed again');
    assert.equal((await card(s.p.slug))?.otherSellers, 0, 'hidden until approved again');
    assert.ok(await t.db('audit_logs').where({ action: 'offer.price_change' }).first('id'));
    // bad video link refused
    assert.equal((await patch(t, `/admin/offers/${offerId}`, { token: s.tok, body: { videoUrl: 'https://evil.example/x' } })).status, 422);
  });

  test('SELL-09 default seller out of stock, another shop has it → product still listed and orderable', async () => {
    const s = await setup('50.00', 0);
    const offerId = await approvedOffer(s, { price: '55.00', stockQty: 3 });
    const c0 = await card(s.p.slug);
    assert.ok(c0, 'listed although the default seller has none');
    assert.equal(c0.inStock, true);
    assert.equal(c0.offerId, offerId);
    assert.equal(c0.price, '55.00');
  });

  test('SELL-10 (P3c) the approved shop video reaches the product page as a YouTube id only; switch hides it', async () => {
    const s = await setup('50.00', 10);
    await approvedOffer(s, { price: '48.00', stockQty: 5, videoUrl: 'https://youtu.be/dQw4w9WgXcQ' });
    const d = await detail(s.p.slug);
    assert.deepEqual(d.video, { youtubeId: 'dQw4w9WgXcQ', sellerName: 'शर्मा किराना' });
    assert.ok(!JSON.stringify(d).includes('youtu.be'), 'the raw link is never sent');
    const bad = await post(t, `/admin/products/${s.p.id}/offers`, { token: s.tok, body: { sellerId: s.sellerId, price: '47.00', stockQty: 1, videoUrl: 'https://evil.example/x.mp4' } });
    assert.equal(bad.status, 422, 'only YouTube links are accepted');
    assert.equal((await put(t, '/admin/settings', { token: s.tok, body: { changes: { seller_video_enabled: '0' } } })).status, 200);
    const off = await detail(s.p.slug);
    assert.equal(off.video ?? null, null);
  });
});

