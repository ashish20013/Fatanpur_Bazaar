import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { ProductCard } from '@fb/shared-types';
import { get, idemKey, post, type TestApp, createTestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCategory, createCustomer, createProduct, createServiceableAddress, createStaff, createVillage, issueToken } from '../helpers/fixtures';

/** v2 P3b-2 — "सभी रिव्यू देखें" (paged, first names, star summary) and listing filters. */
describe('reviews page + filters (P3b-2)', () => {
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

  /** Review rows need an order; a test-only insert with foreign keys off keeps this test about reviews. */
  async function addReviews(productId: number, userId: number, ratings: { r: number; ok?: boolean; c?: string }[]): Promise<void> {
    await t.db.transaction(async (trx) => {
      await trx.raw('SET FOREIGN_KEY_CHECKS=0');
      let i = 0;
      for (const x of ratings) {
        i += 1;
        await trx('reviews').insert({ user_id: userId, order_id: 900000 + i, target_type: 'PRODUCT', target_id: productId, product_id: productId, rating: x.r, comment: x.c ?? `review ${i}`, is_approved: x.ok === false ? 0 : 1, is_flagged: 0 });
      }
      await trx.raw('SET FOREIGN_KEY_CHECKS=1');
    });
  }

  test('REV-01 paged newest first, first name only, hidden ones left out, star summary', async () => {
    const cat = await createCategory(t.db, { vertical: 'GROCERY' });
    const p = await createProduct(t.db, cat.id, { price: '40.00', stockQty: 5 });
    const u = await createCustomer(t.db);
    await t.db('users').where({ id: u.id }).update({ name: 'Ramesh Kumar Yadav' });
    await addReviews(p.id, u.id, [{ r: 5 }, { r: 4 }, { r: 5 }, { r: 1, ok: false }, { r: 3, c: 'latest' }]);
    const page1 = await get<{ rating: number; comment: string; name: string }[]>(t, `/catalog/products/${p.id}/reviews?perPage=2`);
    assert.equal(page1.status, 200);
    assert.equal(page1.body.data!.length, 2);
    assert.equal(page1.body.data![0].comment, 'latest', 'newest first');
    assert.equal(page1.body.data![0].name, 'Ramesh', 'first name only');
    assert.equal(page1.body.meta?.total, 4, 'unapproved not counted');
    const s = (await get<{ avg: string; count: number; stars: Record<string, number> }>(t, `/catalog/products/${p.id}/reviews/summary`)).body.data!;
    assert.equal(s.count, 4);
    assert.equal(s.avg, '4.3');
    assert.deepEqual(s.stars, { '1': 0, '2': 0, '3': 1, '4': 1, '5': 2 });
  });

  test('REV-02 C239: a delivered order offers each item and its rider; the item review shows on the product; nobody rates what he did not get', async () => {
    const cat = await createCategory(t.db, { vertical: 'GROCERY' });
    const p = await createProduct(t.db, cat.id, { price: '40.00', mrp: '40.00', stockQty: 5 });
    const other = await createProduct(t.db, cat.id, { price: '50.00', mrp: '50.00', stockQty: 5 });
    const u = await createCustomer(t.db, { name: 'Kusum Devi' });
    const token = (await issueToken(t.app, u)).accessToken;
    const village = await createVillage(t.db, { isActive: true, distanceKm: 2 });
    const addressId = await createServiceableAddress(t.db, u.id, { villageId: village.id });
    const no = (await post<{ orderNumber: string }>(t, '/orders', { token, idempotencyKey: idemKey(), body: { addressId, items: [{ productId: p.id, quantity: 1 }], paymentMethod: 'COD' } })).body.data!.orderNumber;
    type D = { toReview: { type: string; id: number; mine: { rating: number; waiting: boolean } | null }[] };
    const order = async (): Promise<D> => (await get<D>(t, `/orders/${no}`, { token })).body.data!;
    assert.deepEqual((await order()).toReview, [], 'nothing to rate before it has come');
    const { id } = await t.db('orders').where({ order_number: no }).first('id');
    const rider = await createStaff(t.db, 'DELIVERY_BOY', { name: 'Ajay' });
    await t.db('delivery_assignments').insert({ order_id: id, rider_id: rider.id, job_type: 'DELIVERY', status: 'DELIVERED', earning: 20, delivered_at: t.db.fn.now() });
    await t.db('orders').where({ id }).update({ status: 'DELIVERED', delivered_at: t.db.fn.now() });
    assert.deepEqual((await order()).toReview.map((x) => [x.type, x.id, x.mine]), [['PRODUCT', p.id, null], ['RIDER', rider.id, null]]);
    const rate = (body: object, tk = token) => post(t, `/orders/${no}/review`, { token: tk, body });
    assert.equal((await rate({ targetType: 'PRODUCT', targetId: p.id, rating: 5, comment: 'Accha chawal' })).status, 201);
    assert.equal((await rate({ targetType: 'PRODUCT', targetId: p.id, rating: 1 })).status, 409, 'once');
    assert.equal((await rate({ targetType: 'PRODUCT', targetId: other.id, rating: 1 })).status, 404, 'not in this order');
    const stranger = (await issueToken(t.app, await createCustomer(t.db))).accessToken;
    assert.equal((await rate({ targetType: 'PRODUCT', targetId: p.id, rating: 1 }, stranger)).status, 404);
    assert.equal((await rate({ targetType: 'RIDER', targetId: rider.id, rating: 4 })).status, 201);
    assert.deepEqual((await order()).toReview.map((x) => x.mine?.rating), [5, 4]);
    const shown = (await get<{ rating: number; comment: string; name: string }[]>(t, `/catalog/products/${p.id}/reviews`)).body.data!;
    assert.deepEqual([shown.length, shown[0]!.rating, shown[0]!.comment, shown[0]!.name], [1, 5, 'Accha chawal', 'Kusum']);
  });

  test('FIL-01 price up to ₹n and rating 4+ narrow the list; bad values refused', async () => {
    const cat = await createCategory(t.db, { vertical: 'GROCERY' });
    const cheap = await createProduct(t.db, cat.id, { price: '30.00', stockQty: 5 });
    const dear = await createProduct(t.db, cat.id, { price: '300.00', stockQty: 5 });
    await t.db('products').where({ id: dear.id }).update({ rating_avg: 4.5, rating_count: 3 });
    await t.db('products').where({ id: cheap.id }).update({ rating_avg: 3.0, rating_count: 2 });
    const catSlug = (await t.db('categories').where({ id: cat.id }).first('slug')).slug as string;
    const slugs = async (qs: string) => ((await get<ProductCard[]>(t, `/catalog/products?category=${catSlug}&${qs}`)).body.data as ProductCard[]).map((c) => c.slug).sort();
    assert.deepEqual(await slugs('maxPrice=50'), [cheap.slug]);
    assert.deepEqual(await slugs('minRating=4'), [dear.slug]);
    assert.deepEqual(await slugs('maxPrice=50&minRating=4'), []);
    assert.equal((await get(t, `/catalog/products?maxPrice=-5`)).status, 400, 'bad query = 400 like every other query check');
    assert.equal((await get(t, `/catalog/products?minRating=9`)).status, 400);
  });
});
