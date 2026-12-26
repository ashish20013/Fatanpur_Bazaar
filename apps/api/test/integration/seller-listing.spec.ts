import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { get, patch, post, type TestApp, createTestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCategory, createProduct, createStaff, issueToken } from '../helpers/fixtures';

/** v2 P9b (C153, A35) — a shop lists its own goods; the admin approves; a price change goes back for approval. */
describe('seller self-listing (P9b)', () => {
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

  async function world() {
    const cat = await createCategory(t.db);
    const cement = await createProduct(t.db, cat.id, { name: 'Cement Zeta 50kg', price: '400.00', stockQty: 10 });
    await createProduct(t.db, cat.id, { name: 'Repair visit', itemType: 'SERVICE', price: '100.00' });
    const su = await createStaff(t.db, 'SELLER' as never, { name: 'Gupta ji' });
    const ou = await createStaff(t.db, 'SELLER' as never, { name: 'Verma ji' });
    const [sid] = await t.db('sellers').insert({ user_id: su.id, name: 'Gupta Building', slug: 'gupta-bm-t', is_default: 0, commission_pct: 5, cod_enabled: 1, rating_avg: 0 });
    await t.db('sellers').insert({ user_id: ou.id, name: 'Verma Store', slug: 'verma-bm-t', is_default: 0, commission_pct: 5, cod_enabled: 1, rating_avg: 0 });
    const admin = await createStaff(t.db, 'ADMIN');
    return {
      cat,
      cement,
      sid: Number(sid),
      st: (await issueToken(t.app, su)).accessToken,
      ot: (await issueToken(t.app, ou)).accessToken,
      at: (await issueToken(t.app, admin)).accessToken,
      adminId: admin.id,
      sellerUserId: su.id,
    };
  }

  test('LIST-01 search → offer (PENDING, hidden) → admin approves → seller notified → price change → PENDING again', async () => {
    const w = await world();
    const s = await get<{ id: number; mine: unknown[] }[]>(t, '/seller/catalog?q=zeta', { token: w.st });
    assert.equal(s.status, 200);
    assert.deepEqual(s.body.data!.map((p) => p.id), [w.cement.id], 'goods only, services left out');
    const o = await post<{ id: number; status: string }>(t, '/seller/offers', { token: w.st, body: { productId: w.cement.id, price: '390', stockQty: 25, codEnabled: false } });
    assert.equal(o.status, 201, JSON.stringify(o.body));
    const offerId = Number(o.body.data!.id);
    const row = await t.db('seller_offers').where({ id: offerId }).first();
    assert.equal(row.status, 'PENDING');
    assert.equal(Number(row.seller_id), w.sid, 'shop taken from the login');
    assert.equal(Number(row.cod_enabled), 0);
    assert.equal(Number((await t.db('notifications').where({ type: 'offer.pending' }).count({ n: '*' }).first())!.n) >= 1, true, 'admins told');
    // a second offer for the same product is refused
    assert.equal((await post(t, '/seller/offers', { token: w.st, body: { productId: w.cement.id, price: '380', stockQty: 1 } })).status, 422);

    const ap = await post(t, `/admin/offers/${offerId}/approve`, { token: w.at, body: {} });
    assert.equal(ap.status, 201, JSON.stringify(ap.body));
    const n = await t.db('notifications').where({ user_id: w.sellerUserId, type: 'offer.approve' }).first();
    assert.ok(n, 'shop hears the approval');

    // stock only → stays live
    await patch(t, `/seller/offers/${offerId}`, { token: w.st, body: { stockQty: 30 } });
    assert.equal((await t.db('seller_offers').where({ id: offerId }).first('status')).status, 'APPROVED');
    // price → back to the admin
    await patch(t, `/seller/offers/${offerId}`, { token: w.st, body: { price: '395' } });
    const after2 = await t.db('seller_offers').where({ id: offerId }).first();
    assert.equal(after2.status, 'PENDING');
    assert.equal(String(after2.price), '395.00');

    const mine = (await get<{ id: number; status: string }[]>(t, '/seller/offers', { token: w.st })).body.data!;
    assert.deepEqual(mine.map((x) => [x.id, x.status]), [[offerId, 'PENDING']]);
  });

  test('LIST-02 another shop cannot see or edit; customers/admin paths guarded; bad input refused', async () => {
    const w = await world();
    const offerId = Number((await post<{ id: number }>(t, '/seller/offers', { token: w.st, body: { productId: w.cement.id, price: '390', stockQty: 5 } })).body.data!.id);
    assert.equal((await patch(t, `/seller/offers/${offerId}`, { token: w.ot, body: { stockQty: 0 } })).status, 404, 'IDOR → 404');
    assert.equal(((await get<unknown[]>(t, '/seller/offers', { token: w.ot })).body.data ?? []).length, 0);
    assert.equal((await post(t, '/seller/offers', { token: w.st, body: { productId: w.cement.id, price: '0', stockQty: 5 } })).status, 400);
    assert.equal((await post(t, '/seller/offers', { token: w.st, body: { productId: w.cement.id, price: '10', stockQty: 5, sellerId: 1 } })).status, 400, 'no seller in the body');
    assert.equal((await get(t, '/admin/product-requests', { token: w.st })).status, 403);
  });

  test('LIST-03 product request → admin done / reject (reason) → shop notified', async () => {
    const w = await world();
    const r = await post<{ id: number }>(t, '/seller/product-requests', { token: w.st, body: { name: 'सरिया 12mm', pack: '1 क्विंटल', price: '6200', stockQty: 20, categoryId: w.cat.id } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const r2 = await post<{ id: number }>(t, '/seller/product-requests', { token: w.st, body: { name: 'ईंट', pack: '1000', price: '7000', stockQty: 5 } });
    const list = await get<{ id: number; sellerName: string; categoryHi: string | null }[]>(t, '/admin/product-requests', { token: w.at });
    assert.equal(list.body.data!.length, 2);
    assert.equal(list.body.data![0]!.sellerName, 'Gupta Building');
    assert.equal((await post(t, `/admin/product-requests/${r2.body.data!.id}/reject`, { token: w.at, body: {} })).status, 422, 'reason needed');
    assert.equal((await post(t, `/admin/product-requests/${r2.body.data!.id}/reject`, { token: w.at, body: { reason: 'यह सामान पहले से है' } })).status, 200);
    assert.equal((await post(t, `/admin/product-requests/${r.body.data!.id}/done`, { token: w.at, body: { productId: w.cement.id } })).status, 200);
    assert.equal((await post(t, `/admin/product-requests/${r.body.data!.id}/done`, { token: w.at, body: {} })).status, 422, 'decided once');
    const mine = (await get<{ status: string; reason: string | null }[]>(t, '/seller/product-requests', { token: w.st })).body.data!;
    assert.deepEqual(mine.map((x) => x.status).sort(), ['DONE', 'REJECTED']);
    assert.equal(Number((await t.db('notifications').where({ user_id: w.sellerUserId }).whereIn('type', ['product_request.done', 'product_request.reject']).count({ n: '*' }).first())!.n), 2);
    assert.equal((await get<unknown[]>(t, '/seller/product-requests', { token: w.ot })).body.data!.length, 0);
  });
});
