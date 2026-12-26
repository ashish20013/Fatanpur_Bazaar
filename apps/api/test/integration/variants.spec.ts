import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { CartView, ProductCard, ProductDetail, VariantView } from '@fb/shared-types';
import { get, idemKey, patch, post, type TestApp, createTestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCategory, createCustomer, createProduct, createServiceableAddress, createStaff, issueToken } from '../helpers/fixtures';

/** v2 P3b — pack sizes (A36, C85) + "पूछताछ करें" (MASTER §6). */
describe('packs + enquiries (P3b)', () => {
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
  async function setup() {
    const cat = await createCategory(t.db, { vertical: 'GROCERY' });
    const p = await createProduct(t.db, cat.id, { price: '50.00', stockQty: 10 });
    const tok = await owner();
    const v = await post<{ id: number }>(t, `/admin/products/${p.id}/variants`, { token: tok, body: { unit: 'kg', unitValue: 5, price: '230.00', stockQty: 4, labelHi: '5 किलो बोरा' } });
    assert.equal(v.status, 201, JSON.stringify(v.body));
    return { cat, p, tok, variantId: v.body.data!.id };
  }
  async function customer() {
    const u = await createCustomer(t.db);
    return { u, token: (await issueToken(t.app, u)).accessToken, addressId: await createServiceableAddress(t.db, u.id) };
  }
  const card = async (slug: string) => ((await get<ProductCard[]>(t, '/catalog/products?perPage=50')).body.data as ProductCard[]).find((c) => c.slug === slug);

  test('VAR-01 a pack shows on the card count, the product page and the packs endpoint; base first', async () => {
    const s = await setup();
    assert.equal((await card(s.p.slug))?.variantCount, 1);
    const d = (await get<ProductDetail>(t, `/catalog/products/${s.p.slug}`)).body.data!;
    assert.equal(d.variants?.length, 2);
    assert.equal(d.variants?.[0].variantId, null, 'base pack first');
    assert.equal(d.variants?.[1].price, '230.00');
    assert.equal(d.variants?.[1].labelHi, '5 किलो बोरा');
    const packs = (await get<VariantView[]>(t, `/catalog/products/${s.p.id}/variants`)).body.data!;
    assert.equal(packs.length, 2);
    // a product without packs is unchanged
    const plain = await createProduct(t.db, s.cat.id, { price: '20.00', stockQty: 3 });
    assert.equal((await card(plain.slug))?.variantCount, 0);
  });

  test('VAR-02 base and pack are two cart lines; order takes stock from each; cancel puts each back', async () => {
    const s = await setup();
    const c = await customer();
    await post(t, '/cart/items', { token: c.token, body: { productId: s.p.id, quantity: 2 } });
    const two = await post<CartView>(t, '/cart/items', { token: c.token, body: { productId: s.p.id, quantity: 1, variantId: s.variantId } });
    assert.equal(two.status, 201, JSON.stringify(two.body));
    assert.equal(two.body.data!.items.length, 2);
    const packLine = two.body.data!.items.find((i) => i.variantId === s.variantId)!;
    assert.equal(packLine.price, '230.00');
    assert.equal(packLine.variantLabel, '5 किलो बोरा');
    const o = await post<{ orderNumber: string }>(t, '/orders', { token: c.token, idempotencyKey: idemKey(), body: { addressId: c.addressId, paymentMethod: 'COD', items: [{ productId: s.p.id, quantity: 2 }, { productId: s.p.id, quantity: 1, variantId: s.variantId }] } });
    assert.equal(o.status, 201, JSON.stringify(o.body));
    assert.equal(Number((await t.db('products').where({ id: s.p.id }).first('stock_qty')).stock_qty), 8);
    assert.equal(Number((await t.db('product_variants').where({ id: s.variantId }).first('stock_qty')).stock_qty), 3);
    const items = await t.db('order_items').orderBy('id').select('unit_price', 'variant_id', 'variant_label', 'unit_value');
    assert.equal(String(items[1].unit_price), '230.00');
    assert.equal(items[1].variant_label, '5 किलो बोरा');
    assert.equal(Number(items[1].unit_value), 5);
    const total = await t.db('orders').first('items_total');
    assert.equal(String(total.items_total), '330.00');
    await post(t, `/orders/${o.body.data!.orderNumber}/cancel`, { token: c.token, body: { reason: 'गलती से' } });
    assert.equal(Number((await t.db('products').where({ id: s.p.id }).first('stock_qty')).stock_qty), 10);
    assert.equal(Number((await t.db('product_variants').where({ id: s.variantId }).first('stock_qty')).stock_qty), 4);
  });

  test('VAR-03 more than the pack has → refused with its own count; switched-off pack → cart asks for another pack', async () => {
    const s = await setup();
    const c = await customer();
    const over = await post(t, '/orders', { token: c.token, idempotencyKey: idemKey(), body: { addressId: c.addressId, paymentMethod: 'COD', items: [{ productId: s.p.id, quantity: 5, variantId: s.variantId }] } });
    assert.equal(over.status, 422);
    await post(t, '/cart/items', { token: c.token, body: { productId: s.p.id, quantity: 1, variantId: s.variantId } });
    await patch(t, `/admin/variants/${s.variantId}`, { token: s.tok, body: { isActive: false } });
    const v = (await get<CartView>(t, '/cart', { token: c.token })).body.data!;
    assert.deepEqual(v.items[0].issues, ['UNAVAILABLE']);
    assert.match(v.warnings[0].message, /दूसरा पैक चुनें/);
    assert.equal((await card(s.p.slug))?.variantCount, 0, 'off pack not offered');
    assert.ok(await t.db('audit_logs').where({ action: 'variant.remove' }).first('id'));
  });

  test('VAR-04 admin rules: base duplicate and same pack twice refused; another product\'s pack id refused in cart', async () => {
    const s = await setup();
    const own = await t.db('products').where({ id: s.p.id }).first('unit', 'unit_value');
    assert.equal((await post(t, `/admin/products/${s.p.id}/variants`, { token: s.tok, body: { unit: own.unit, unitValue: Number(own.unit_value), price: '50.00', stockQty: 1 } })).status, 422);
    assert.equal((await post(t, `/admin/products/${s.p.id}/variants`, { token: s.tok, body: { unit: 'kg', unitValue: 5, price: '231.00', stockQty: 1 } })).status, 422);
    const other = await createProduct(t.db, s.cat.id, { price: '10.00', stockQty: 5 });
    const c = await customer();
    const r = await post(t, '/cart/items', { token: c.token, body: { productId: other.id, quantity: 1, variantId: s.variantId } });
    assert.equal(r.status, 422);
    // stock change is logged against the pack
    await patch(t, `/admin/variants/${s.variantId}`, { token: s.tok, body: { stockQty: 9 } });
    assert.ok(await t.db('inventory_logs').where({ variant_id: s.variantId, reason: 'MANUAL' }).first('id'));
  });

  test('VAR-05 another shop selling a pack: best for that pack; order takes that shop\'s stock', async () => {
    const s = await setup();
    const sel = await post<{ id: number }>(t, '/admin/sellers', { token: s.tok, body: { name: 'Gupta Store' } });
    const off = await post<{ id: number }>(t, `/admin/products/${s.p.id}/offers`, { token: s.tok, body: { sellerId: sel.body.data!.id, variantId: s.variantId, price: '220.00', stockQty: 6 } });
    assert.equal(off.status, 201, JSON.stringify(off.body));
    await post(t, `/admin/offers/${off.body.data!.id}/approve`, { token: s.tok, body: {} });
    const d = (await get<ProductDetail>(t, `/catalog/products/${s.p.slug}`)).body.data!;
    assert.equal(d.variants?.[1].offerId, off.body.data!.id);
    assert.equal(d.variants?.[1].price, '220.00');
    assert.equal(d.offerId, null, 'base pack still the default seller');
    assert.equal(d.otherSellers, 0, 'the base pack has no other seller');
    const c = await customer();
    const o = await post(t, '/orders', { token: c.token, idempotencyKey: idemKey(), body: { addressId: c.addressId, paymentMethod: 'COD', items: [{ productId: s.p.id, quantity: 2, variantId: s.variantId, offerId: off.body.data!.id }] } });
    assert.equal(o.status, 201, JSON.stringify(o.body));
    assert.equal(Number((await t.db('seller_offers').where({ id: off.body.data!.id }).first('stock_qty')).stock_qty), 4);
    assert.equal(Number((await t.db('product_variants').where({ id: s.variantId }).first('stock_qty')).stock_qty), 4, 'default seller pack untouched');
    // an offer for the pack is not valid for the base pack
    const wrong = await post(t, '/orders', { token: c.token, idempotencyKey: idemKey(), body: { addressId: c.addressId, paymentMethod: 'COD', items: [{ productId: s.p.id, quantity: 1, offerId: off.body.data!.id }] } });
    assert.equal(wrong.status, 422);
  });

  test('ENQ-01 buying off → card says so, cart/order refuse; enquiry needs login, is rate-limited, reaches staff', async () => {
    const s = await setup();
    const r = await patch(t, `/admin/products/${s.p.id}/rules`, { token: s.tok, body: { buyEnabled: false } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal((await card(s.p.slug))?.buyEnabled, false);
    assert.equal((await get<ProductDetail>(t, `/catalog/products/${s.p.slug}`)).body.data!.buyEnabled, false);
    const c = await customer();
    assert.equal((await post(t, '/cart/items', { token: c.token, body: { productId: s.p.id, quantity: 1 } })).status, 422);
    assert.equal((await post(t, '/orders', { token: c.token, idempotencyKey: idemKey(), body: { addressId: c.addressId, paymentMethod: 'COD', items: [{ productId: s.p.id, quantity: 1 }] } })).status, 422);
    assert.equal((await post(t, '/enquiries', { body: { productId: s.p.id, message: 'kab milega?' } })).status, 401);
    const e = await post<{ id: number }>(t, '/enquiries', { token: c.token, body: { productId: s.p.id, village: '<b>Suwansa</b>', message: 'यह कब मिलेगा?' } });
    assert.equal(e.status, 201, JSON.stringify(e.body));
    const row = await t.db('enquiries').where({ id: e.body.data!.id }).first('village', 'user_id');
    assert.equal(row.village, 'Suwansa', 'tags stripped');
    assert.equal(Number(row.user_id), c.u.id);
    const list = await get<{ id: number; phone: string; product: { id: number } }[]>(t, '/admin/enquiries', { token: s.tok });
    assert.equal(list.body.data!.length, 1);
    assert.equal(list.body.data![0].product.id, s.p.id);
    assert.ok(list.body.data![0].phone);
    assert.equal((await patch(t, `/admin/enquiries/${e.body.data!.id}`, { token: s.tok, body: { status: 'DONE', staffNote: 'call kiya' } })).status, 200);
    assert.ok(await t.db('audit_logs').where({ action: 'enquiry.update' }).first('id'));
    for (let i = 0; i < 4; i++) await post(t, '/enquiries', { token: c.token, body: { message: `sawal ${i}` } });
    assert.equal((await post(t, '/enquiries', { token: c.token, body: { message: 'ek aur' } })).status, 429, '5 an hour');
    // a customer cannot read the staff list
    assert.equal((await get(t, '/admin/enquiries', { token: c.token })).status, 403);
  });

  test('VAR-06 the card shows and sells the cheapest pack in stock (C184)', async () => {
    const s = await setup();
    assert.deepEqual([(await card(s.p.slug))?.price, (await card(s.p.slug))?.variantId ?? null], ['50.00', null], 'base is the cheapest');
    const small = (await post<{ id: number }>(t, `/admin/products/${s.p.id}/variants`, { token: s.tok, body: { unit: 'gram', unitValue: 250, price: '14.00', stockQty: 2, labelHi: '250 ग्राम' } })).body.data!.id;
    t.cache.delPrefix('');
    const c = (await card(s.p.slug))!;
    assert.deepEqual([c.price, c.variantId, c.unit, Number(c.unitValue), c.variantCount], ['14.00', small, '250 gram', 250, 2]);
    const u = await customer();
    const bought = await post<CartView>(t, '/cart/items', { token: u.token, body: { productId: s.p.id, quantity: 1, variantId: c.variantId } });
    assert.equal(bought.body.data!.items[0]!.price, '14.00', 'one tap buys what the card says');
    await t.db('product_variants').where({ id: small }).update({ stock_qty: 0 });
    t.cache.delPrefix('');
    assert.equal((await card(s.p.slug))?.price, '50.00', 'sold out → the next cheapest');
  });
});
