import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import type { ListingCategory, PartnerCard, ProductCard, ProductDetail, ServicePhoto, ShopCard } from '@fb/shared-types';
import { del, get, patch, post, put, type TestApp, createTestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCategory, createCustomer, createProduct, createStaff, issueToken, setSetting } from '../helpers/fixtures';

/** C311–C314 — a shop's own new item with photo and video, the "our shops" line, blocking a shop, the owner's edits. */
describe('a shop lists its own new items', () => {
  let t: TestApp;
  before(async () => {
    t = await createTestApp();
  });
  after(() => t.close());
  beforeEach(() => resetDb(t.db, t.cache, process.env.DB_NAME as string));

  type Q = { id: number; isNew: boolean; photo: { sm: string } | null; youtubeId: string | null; category: string | null; defaultPrice?: string };
  async function world() {
    const made = await createCategory(t.db, { vertical: 'GROCERY' });
    const cat = { ...made, slug: (await t.db('categories').where({ id: made.id }).first('slug')).slug as string };
    const service = await createCategory(t.db, { vertical: 'SERVICE' });
    await t.db('categories').where({ id: service.id }).update({ item_type: 'SERVICE' });
    const pharmacy = await createCategory(t.db, { vertical: 'PHARMACY' });
    const su = await createStaff(t.db, 'SELLER' as never, { name: 'Gupta ji' });
    const ou = await createStaff(t.db, 'SELLER' as never, { name: 'Verma ji' });
    const [sid] = (await t.db('sellers').insert({ user_id: su.id, name: 'Gupta Store', slug: 'gupta-t', is_default: 0, commission_pct: 5, cod_enabled: 1, rating_avg: 0 })) as [number];
    await t.db('sellers').insert({ user_id: ou.id, name: 'Verma Store', slug: 'verma-t', is_default: 0, commission_pct: 5, cod_enabled: 1, rating_avg: 0 });
    const boss = await createStaff(t.db, 'ADMIN', { globalAdmin: true });
    const mgr = await createStaff(t.db, 'ADMIN', { globalAdmin: false });
    t.cache.delPrefix('');
    return { cat, service, pharmacy, sid: Number(sid), seller: su, st: (await issueToken(t.app, su)).accessToken, ot: (await issueToken(t.app, ou)).accessToken, at: (await issueToken(t.app, boss)).accessToken, mt: (await issueToken(t.app, mgr)).accessToken };
  }
  const item = (categoryId: number, over: object = {}) => ({ categoryId, name: 'Bamboo Basket Zeta', nameHi: 'बाँस की टोकरी', description: 'हाथ से बनी', unit: 'piece', unitValue: 1, price: '120', stockQty: 6, ...over });
  const photo = async (token: string, path: string, bg = '#a73'): Promise<{ status: number; data?: ServicePhoto }> => {
    const fd = new FormData();
    fd.append('photo', new Blob([new Uint8Array(await sharp({ create: { width: 900, height: 1200, channels: 3, background: bg } }).jpeg().toBuffer())], { type: 'image/jpeg' }), 'p.jpg');
    const r = await fetch(`${t.baseUrl}/v1/service-photos/${path}`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: fd });
    return { status: r.status, data: ((await r.json()) as { data?: ServicePhoto }).data };
  };
  const shelf = async (slug: string): Promise<ProductCard[]> => (await get<ProductCard[]>(t, `/catalog/products?category=${slug}`)).body.data!;
  const queue = async (token: string): Promise<Q[]> => (await get<Q[]>(t, '/admin/offers', { token })).body.data!;
  const file = (url: string) => join(process.env.STORAGE_PATH as string, 'uploads', url.replace(/^.*\/uploads\//, ''));

  test('SI-01 only our live goods categories are offered, and nothing can be listed outside them', async () => {
    const w = await world();
    const c = (await get<{ categories: ListingCategory[]; preferred: number | null }>(t, '/seller/categories', { token: w.st })).body.data!;
    const ids = c.categories.map((x) => x.id);
    assert.ok(ids.includes(w.cat.id));
    assert.ok(!ids.includes(w.service.id) && !ids.includes(w.pharmacy.id), 'no services, no medicines');
    for (const bad of [w.service.id, w.pharmacy.id, 999999]) assert.equal((await post(t, '/seller/items', { token: w.st, body: item(bad) })).status, 422);
    await t.db('categories').where({ id: w.cat.id }).update({ is_active: 0 });
    assert.equal((await post(t, '/seller/items', { token: w.st, body: item(w.cat.id) })).status, 422, 'a category that is switched off');
    assert.equal((await post(t, '/seller/items', { token: w.mt, body: item(w.cat.id) })).status, 403);
  });

  test('SI-02 item → photo and video → seen by nobody → accepted in one step → in its category, its shop and the product page', async () => {
    const w = await world();
    assert.equal((await post(t, '/seller/items', { token: w.st, body: item(w.cat.id, { description: 'फ़ोन 98765 43210' }) })).status, 422, 'no phone numbers');
    const r = await post<{ productId: number; offerId: number }>(t, '/seller/items', { token: w.st, body: item(w.cat.id) });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const { productId, offerId } = r.body.data!;
    assert.equal((await post(t, '/seller/items', { token: w.st, body: item(w.cat.id) })).status, 422, 'not twice');
    const slug = (await t.db('products').where({ id: productId }).first('slug')).slug as string;
    assert.equal((await shelf(w.cat.slug)).length, 0);
    assert.equal((await get(t, `/catalog/products/${slug}`)).status, 404, 'its page does not exist yet');
    // the admin cannot let it in without a picture
    assert.equal((await post(t, `/admin/offers/${offerId}/approve`, { token: w.at, body: {} })).status, 422);
    assert.equal((await photo(w.ot, `OFFER/${offerId}`)).status, 404, 'another shop');
    const ph = await photo(w.st, `OFFER/${offerId}`);
    assert.equal(ph.status, 201);
    assert.equal((await put(t, `/service-videos/OFFER/${offerId}`, { token: w.st, body: { link: 'https://evil.example/watch?v=abcdefghijk' } })).status, 422);
    assert.equal((await put(t, `/service-videos/OFFER/${offerId}`, { token: w.st, body: { link: 'https://youtu.be/abcdefghijk' } })).status, 200);
    const q = (await queue(w.at))[0]!;
    assert.deepEqual([q.id, q.isNew, q.youtubeId, q.photo!.sm, q.defaultPrice], [offerId, true, 'abcdefghijk', ph.data!.sm, undefined]);
    assert.equal((await get<unknown[]>(t, '/admin/feedback?what=PHOTOS', { token: w.at })).body.data!.length, 0, 'looked at once, with the offer');
    assert.equal((await post(t, `/admin/offers/${offerId}/approve`, { token: w.at, body: {} })).status, 201);

    const card = (await shelf(w.cat.slug))[0]!;
    assert.deepEqual([card.id, card.price, card.inStock, card.offerId, card.seller?.name], [productId, '120.00', true, offerId, 'Gupta Store']);
    assert.ok(card.image!.urlSm.endsWith(ph.data!.sm.split('/').pop()!));
    assert.equal(card.otherSellers ?? 0, 0, 'our own shop is no second seller');
    const d = (await get<ProductDetail>(t, `/catalog/products/${slug}`)).body.data!;
    assert.deepEqual([d.price, d.offers!.length, d.video?.youtubeId, d.images.length], ['120.00', 1, 'abcdefghijk', 1]);
    const shop = (await get<ShopCard[]>(t, '/catalog/shops')).body.data!.find((s) => s.slug === 'gupta-t')!;
    assert.equal(shop.itemCount, 1, 'counted at once, no five minutes of waiting');
    // a customer can really buy it
    const cust = (await issueToken(t.app, await createCustomer(t.db))).accessToken;
    assert.equal((await post(t, '/cart/items', { token: cust, body: { productId, offerId, quantity: 2 } })).status, 201);
  });

  test('SI-03 refused → he corrects it → waits again; afterwards the words are ours; taking it off; another shop has no way in', async () => {
    const w = await world();
    const { productId, offerId } = (await post<{ productId: number; offerId: number }>(t, '/seller/items', { token: w.st, body: item(w.cat.id) })).body.data!;
    await photo(w.st, `OFFER/${offerId}`);
    await post(t, `/admin/offers/${offerId}/reject`, { token: w.at, body: { reason: 'नाम साफ़ लिखें' } });
    assert.equal((await put(t, `/seller/items/${productId}`, { token: w.ot, body: item(w.cat.id) })).status, 404);
    assert.equal((await put(t, `/seller/items/${productId}`, { token: w.st, body: item(w.cat.id, { name: 'Basket Big', price: '150' }) })).status, 200);
    const mine = (await get<{ status: string; price: string; draft: object | null }[]>(t, '/seller/offers', { token: w.st })).body.data![0]!;
    assert.deepEqual([mine.status, mine.price, mine.draft !== null], ['PENDING', '150.00', true]);
    await post(t, `/admin/offers/${offerId}/approve`, { token: w.at, body: {} });
    assert.equal((await put(t, `/seller/items/${productId}`, { token: w.st, body: item(w.cat.id, { name: 'Something else' }) })).status, 404, 'accepted: no more rewriting');
    assert.equal((await del(t, `/seller/offers/${offerId}`, { token: w.ot })).status, 404);
    assert.equal((await del(t, `/seller/offers/${offerId}`, { token: w.st })).status, 200);
    assert.equal((await shelf(w.cat.slug)).length, 0, 'off the shelf');
    // never accepted → gone altogether, with its picture
    const b = (await post<{ productId: number; offerId: number }>(t, '/seller/items', { token: w.st, body: item(w.cat.id, { name: 'Rope' }) })).body.data!;
    const ph = (await photo(w.st, `OFFER/${b.offerId}`)).data!;
    assert.ok(existsSync(file(ph.url)));
    await del(t, `/seller/offers/${b.offerId}`, { token: w.st });
    assert.equal(await t.db('products').where({ id: b.productId }).first('id'), undefined);
    assert.ok(!existsSync(file(ph.url)), 'no orphan file');
  });

  test('SI-04 a blocked shop: its goods, page and name vanish at once, it is told why; let back in, all return', async () => {
    const w = await world();
    const { productId, offerId } = (await post<{ productId: number; offerId: number }>(t, '/seller/items', { token: w.st, body: item(w.cat.id) })).body.data!;
    await photo(w.st, `OFFER/${offerId}`);
    await post(t, `/admin/offers/${offerId}/approve`, { token: w.at, body: {} });
    const slug = (await t.db('products').where({ id: productId }).first('slug')).slug as string;
    const names = async () => (await get<PartnerCard[]>(t, '/catalog/partners')).body.data!.map((p) => p.name);
    assert.ok((await names()).includes('Gupta Store') && (await names()).includes('Verma Store'), 'an accepted shop stands in the line even before its first item');
    assert.equal((await patch(t, `/admin/sellers/${w.sid}`, { token: w.mt, body: { status: 'PAUSED' } })).status >= 400, true, 'a reason is needed');
    const cust = (await issueToken(t.app, await createCustomer(t.db))).accessToken;
    await post(t, '/cart/items', { token: cust, body: { productId, offerId, quantity: 1 } });
    const bag = async () => (await get<{ items: { inStock?: boolean; warning?: string | null; warnings?: string[] }[] }>(t, '/cart', { token: cust })).body.data!.items;
    const clean = JSON.stringify(await bag());
    assert.equal((await patch(t, `/admin/sellers/${w.sid}`, { token: w.at, body: { status: 'PAUSED', reason: 'शिकायत आई है' } })).status, 200);
    assert.ok(!/UNAVAILABLE/.test(clean) && /UNAVAILABLE/.test(JSON.stringify(await bag())), 'already in somebody’s bag: it says so there');
    assert.equal((await post(t, '/cart/items', { token: cust, body: { productId, offerId, quantity: 2 } })).status >= 400, true, 'and no more can be put in');
    assert.ok(!(await names()).includes('Gupta Store'));
    assert.equal((await shelf(w.cat.slug)).length, 0);
    assert.equal((await get(t, `/catalog/products/${slug}`)).status, 404);
    assert.equal((await get(t, '/catalog/shops/gupta-t')).status, 404);
    const n = await t.db('notifications').where({ user_id: w.seller.id, type: 'seller.status' }).first('body');
    assert.equal(n.body, 'शिकायत आई है');
    await patch(t, `/admin/sellers/${w.sid}`, { token: w.at, body: { status: 'ACTIVE' } });
    assert.equal((await shelf(w.cat.slug)).length, 1);
  });

  test('SI-05 the owner edits and deletes what a shop sells; his price stands at once, a manager’s waits; the shop hears of it', async () => {
    const w = await world();
    const { productId, offerId } = (await post<{ productId: number; offerId: number }>(t, '/seller/items', { token: w.st, body: item(w.cat.id) })).body.data!;
    await photo(w.st, `OFFER/${offerId}`);
    await post(t, `/admin/offers/${offerId}/approve`, { token: w.at, body: {} });
    const row = (await get<{ id: number; price: string; stockQty: number; shop: string }[]>(t, `/admin/products?sellerId=${w.sid}`, { token: w.at })).body.data!;
    assert.deepEqual(row.map((r) => [r.id, r.price, Number(r.stockQty), r.shop]), [[productId, '120.00', 6, 'Gupta Store']]);
    // on the product's own line: the shop's price and stock, never a stock of ours
    assert.equal((await patch(t, `/admin/products/${productId}/price`, { token: w.at, body: { price: '99' } })).status, 200);
    assert.equal((await patch(t, `/admin/products/${productId}/stock`, { token: w.at, body: { set: 3, reason: 'MANUAL' } })).status, 200);
    const o = await t.db('seller_offers').where({ id: offerId }).first('price', 'stock_qty', 'status');
    assert.deepEqual([o.price, o.stock_qty, o.status], ['99.00', 3, 'APPROVED']);
    assert.equal((await t.db('products').where({ id: productId }).first('stock_qty')).stock_qty, 0);
    assert.equal((await shelf(w.cat.slug))[0]!.price, '99.00');
    // on the offer itself
    await patch(t, `/admin/offers/${offerId}`, { token: w.at, body: { price: '95' } });
    assert.deepEqual([(await t.db('seller_offers').where({ id: offerId }).first('status')).status, (await shelf(w.cat.slug))[0]!.price], ['APPROVED', '95.00']);
    assert.ok(await t.db('notifications').where({ user_id: w.seller.id, type: 'offer.edited' }).first('id'));
    assert.equal((await del(t, `/admin/products/${productId}`, { token: w.at })).status, 200);
    assert.equal((await shelf(w.cat.slug)).length, 0);
    assert.equal(await t.db('seller_offers').where({ id: offerId }).first('id'), undefined);
  });

  test('SI-06 a photo on an item of our catalog joins its gallery behind ours and leaves with the offer', async () => {
    const w = await world();
    const p = await createProduct(t.db, w.cat.id, { price: '50.00', stockQty: 4 });
    await t.db('product_images').insert({ product_id: p.id, url: '/uploads/a-600.webp', url_sm: '/uploads/a-300.webp', width: 600, height: 600, sort_order: 0 });
    const id = (await post<{ id: number }>(t, '/seller/offers', { token: w.st, body: { productId: p.id, price: '45', stockQty: 3 } })).body.data!.id;
    await photo(w.st, `OFFER/${id}`);
    const pics = async () => (await t.db('product_images').where({ product_id: p.id }).orderBy('sort_order').select('offer_id')).map((x: { offer_id: number | null }) => x.offer_id);
    assert.deepEqual(await pics(), [null]);
    await post(t, `/admin/offers/${id}/approve`, { token: w.at, body: {} });
    assert.deepEqual(await pics(), [null, id]);
    // a new one waits in the photo queue while the accepted one stays
    await photo(w.st, `OFFER/${id}`, '#37a');
    const q = (await get<{ id: number }[]>(t, '/admin/feedback?what=PHOTOS', { token: w.at })).body.data!;
    assert.equal(q.length, 1);
    await post(t, `/admin/feedback/photos/${q[0]!.id}`, { token: w.at, body: { ok: true } });
    assert.deepEqual(await pics(), [null, id]);
    await post(t, `/admin/offers/${id}/remove`, { token: w.at, body: { reason: 'बंद' } });
    assert.deepEqual(await pics(), [null]);
  });

  test('SI-07 medicines: no licence, no selling; a store’s medicine carries photo and video; the owner edits and removes it', async () => {
    const w = await world();
    await setSetting(t.db, () => t.cache.delPrefix(''), 'feature_medstore_enabled', '1');
    const pill = await createProduct(t.db, w.pharmacy.id, { price: '20.00', stockQty: 4 });
    assert.equal((await post(t, '/seller/offers', { token: w.st, body: { productId: pill.id, price: '18', stockQty: 3 } })).status, 422);
    const mu = await createStaff(t.db, 'SELLER' as never, { name: 'Medical ji' });
    const mt = (await issueToken(t.app, mu)).accessToken;
    const [mid] = (await t.db('sellers').insert({ user_id: mu.id, name: 'Jeevan Medical', slug: 'jeevan-t', is_default: 0, commission_pct: 0, cod_enabled: 1, rating_avg: 0 })) as [number];
    await t.db('med_stores').insert({ seller_id: mid, licence_no: 'UP-1', licence_till: '2030-01-01', pharmacist: 'A B', pharmacist_reg: 'R1', is_open: 1, delivery_fee: '0.00', delivery_min: 60, verified_by: w.seller.id, verified_at: t.db.fn.now() });
    t.cache.delPrefix('');
    const med = { name: 'Paracip 500', salt: 'Paracetamol 500mg', company: 'Cipla', form: 'TABLET', pack: '10 गोली', price: 18, stockQty: 40, rxRequired: true, expiry: '2029-05', consent: true };
    const made = await post<{ items: { id: number }[] }>(t, '/seller/med/items', { token: mt, body: med });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const id = made.body.data!.items[0]!.id;
    await photo(mt, `MED_ITEM/${id}`);
    await put(t, `/service-videos/MED_ITEM/${id}`, { token: mt, body: { link: 'https://www.youtube.com/watch?v=abcdefghijk' } });
    const seen = async () => (await get<{ items: { id: number; name: string; price: string; rxRequired: boolean; photo: unknown; video: string | null }[] }>(t, '/med/items')).body.data!.items;
    assert.deepEqual([(await seen())[0]!.photo, (await seen())[0]!.video, (await seen())[0]!.rxRequired], [null, null, true], 'photo and video wait for the admin');
    const ph = (await get<{ id: number }[]>(t, '/admin/feedback?what=PHOTOS', { token: w.at })).body.data!;
    const vi = (await get<{ id: number; youtubeId: string }[]>(t, '/admin/feedback?what=VIDEOS', { token: w.at })).body.data!;
    assert.equal(vi[0]!.youtubeId, 'abcdefghijk');
    await post(t, `/admin/feedback/photos/${ph[0]!.id}`, { token: w.at, body: { ok: true } });
    await post(t, `/admin/feedback/videos/${vi[0]!.id}`, { token: w.at, body: { ok: true } });
    assert.ok((await seen())[0]!.photo);
    assert.equal((await seen())[0]!.video, 'abcdefghijk');
    assert.ok((await get<PartnerCard[]>(t, '/catalog/partners')).body.data!.some((p) => p.kind === 'MEDICAL' && p.name === 'Jeevan Medical'));
    assert.equal((await patch(t, `/admin/listed/MED_ITEM/${id}`, { token: w.mt, body: { price: '15' } })).status, 403, 'the owner alone');
    assert.equal((await patch(t, `/admin/listed/MED_ITEM/${id}`, { token: w.at, body: { price: '15.50', name: 'Paracip 500 mg', stockQty: 5 } })).status, 200);
    assert.deepEqual([(await seen())[0]!.price, (await seen())[0]!.name], ['15.50', 'Paracip 500 mg']);
    assert.equal((await post(t, `/admin/listed/MED_ITEM/${id}/remove`, { token: w.at, body: { reason: 'बंद दवा' } })).status, 200);
    assert.equal((await seen()).length, 0);
    assert.equal(Number((await t.db('notifications').where({ user_id: mu.id, type: 'listed.changed' }).count({ n: '*' }).first())!.n), 2);
  });
});
