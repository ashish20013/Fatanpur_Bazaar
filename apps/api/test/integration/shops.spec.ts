import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { ProductCard, ShopCard, Testimonial } from '@fb/shared-types';
import { get, patch, post, put, type TestApp, createTestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCategory, createCustomer, createProduct, createStaff, issueToken } from '../helpers/fixtures';

/** v2 P3d — shop pages + dukan patti (A37) and testimonials (§5.2 brand). */
describe('shops + testimonials (P3d)', () => {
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

  async function shopWithOffer(tok: string, productId: number, price: string) {
    const s = await post<{ id: number }>(t, '/admin/sellers', { token: tok, body: { name: 'Sharma Kirana', nameHi: 'शर्मा किराना', address: 'Ghar 12, Raniganj' } });
    assert.equal(s.status, 201, JSON.stringify(s.body));
    const o = await post<{ id: number }>(t, `/admin/products/${productId}/offers`, { token: tok, body: { sellerId: s.body.data!.id, price, stockQty: 4 } });
    assert.equal(o.status, 201, JSON.stringify(o.body));
    assert.equal((await post(t, `/admin/offers/${o.body.data!.id}/approve`, { token: tok, body: {} })).status, 201);
    t.cache.delPrefix('catalog:');
    return { sellerId: s.body.data!.id, offerId: o.body.data!.id };
  }

  test('SHOP-01 list: default shop first, other shop with stock, no address/phone; paused shop gone', async () => {
    const cat = await createCategory(t.db, { vertical: 'GROCERY' });
    const a = await createProduct(t.db, cat.id, { price: '50.00', stockQty: 10 });
    await createProduct(t.db, cat.id, { price: '20.00', stockQty: 3 });
    const tok = await owner();
    const { sellerId } = await shopWithOffer(tok, a.id, '45.00');
    const r = await get<ShopCard[]>(t, '/catalog/shops');
    assert.equal(r.status, 200);
    const list = r.body.data!;
    assert.equal(list[0].isDefault, true);
    assert.equal(list[0].itemCount, 2);
    const sharma = list.find((s) => s.nameHi === 'शर्मा किराना');
    assert.ok(sharma, 'other shop listed');
    assert.equal(sharma!.itemCount, 1);
    const raw = JSON.stringify(list);
    assert.ok(!/Ghar 12|"id"|phone|lat|lng/.test(raw), 'no address, id, phone or pin');
    assert.equal((await get(t, `/catalog/shops/${sharma!.slug}`)).status, 200);
    assert.equal((await patch(t, `/admin/sellers/${sellerId}`, { token: tok, body: { status: 'PAUSED', reason: 'band' } })).status, 200);
    t.cache.delPrefix('catalog:');
    assert.ok(!(await get<ShopCard[]>(t, '/catalog/shops')).body.data!.some((s) => s.nameHi === 'शर्मा किराना'), 'paused shop hidden');
    assert.equal((await get(t, `/catalog/shops/${sharma!.slug}`)).status, 404);
    assert.equal((await get(t, '/catalog/products?shop=no-such-shop')).status, 404);
  });

  test('SHOP-02 shop page lists only its goods at ITS price and offer; default shop keeps its own price', async () => {
    const cat = await createCategory(t.db, { vertical: 'GROCERY' });
    const a = await createProduct(t.db, cat.id, { price: '50.00', stockQty: 10 });
    const b = await createProduct(t.db, cat.id, { price: '20.00', stockQty: 3 });
    const tok = await owner();
    const { offerId } = await shopWithOffer(tok, a.id, '45.00');
    const shops = (await get<ShopCard[]>(t, '/catalog/shops')).body.data!;
    const sharma = shops.find((s) => !s.isDefault)!;
    const def = shops.find((s) => s.isDefault)!;
    const mine = (await get<ProductCard[]>(t, `/catalog/products?shop=${sharma.slug}`)).body.data!;
    assert.deepEqual(mine.map((c) => c.id), [a.id]);
    assert.equal(mine[0].price, '45.00');
    assert.equal(mine[0].offerId, offerId);
    assert.equal(mine[0].seller?.isDefault, false);
    const home = (await get<ProductCard[]>(t, `/catalog/products?shop=${def.slug}`)).body.data!;
    assert.deepEqual(home.map((c) => c.id).sort(), [a.id, b.id].sort());
    const aHome = home.find((c) => c.id === a.id)!;
    assert.equal(aHome.price, '50.00', 'the default shop sells at its own price even though another shop is cheaper');
    assert.ok(!aHome.offerId, 'default shop = no offer id');
    // the ordinary listing still shows the best offer
    const all = (await get<ProductCard[]>(t, '/catalog/products')).body.data!;
    assert.equal(all.find((c) => c.id === a.id)!.price, '45.00');
  });

  test('TST-01 testimonials: admin adds (plain text), public sees active ones, off = hidden, switch = none, customer cannot edit', async () => {
    const tok = await owner();
    const add = await post<{ id: number }>(t, '/admin/content/testimonials', { token: tok, body: { name: 'Ramesh', village: 'Koyam', textHi: 'समय पर <b>सामान</b> मिला, बहुत अच्छा।', rating: 5 } });
    assert.equal(add.status, 201, JSON.stringify(add.body));
    let pub = (await get<Testimonial[]>(t, '/content/testimonials')).body.data!;
    assert.equal(pub.length, 1);
    assert.equal(pub[0].textHi, 'समय पर bसामान/b मिला, बहुत अच्छा।');
    assert.ok(!/[<>]/.test(pub[0].textHi), 'no tags');
    assert.equal(pub[0].name, 'Ramesh');
    const audit = await t.db('audit_logs').where({ action: 'testimonial.create' }).count({ n: '*' });
    assert.equal(Number(audit[0].n), 1);
    assert.equal((await patch(t, `/admin/content/testimonials/${add.body.data!.id}`, { token: tok, body: { isActive: false } })).status, 200);
    assert.equal((await get<Testimonial[]>(t, '/content/testimonials')).body.data!.length, 0);
    await patch(t, `/admin/content/testimonials/${add.body.data!.id}`, { token: tok, body: { isActive: true } });
    assert.equal((await put(t, '/admin/settings', { token: tok, body: { changes: { testimonials_enabled: '0' } } })).status, 200);
    pub = (await get<Testimonial[]>(t, '/content/testimonials')).body.data!;
    assert.equal(pub.length, 0, 'switch off → nothing');
    const cust = (await issueToken(t.app, await createCustomer(t.db))).accessToken;
    assert.equal((await post(t, '/admin/content/testimonials', { token: cust, body: { name: 'X', textHi: 'नकली बात यहाँ' } })).status, 403);
    assert.equal((await post(t, '/admin/content/testimonials', { token: tok, body: { name: 'X', textHi: 'ab', rating: 9 } })).status, 400);
  });
});
