import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DOORS, type CategoryNode, type HomeResponse } from '@fb/shared-types';
import { putShippedArt } from '../../src/common/utils/shipped-art';
import { del, get, post, put, type TestApp, createTestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCategory, createCustomer, createProduct, createStaff, issueToken, setSetting } from '../helpers/fixtures';

/** v2 P12c (C177) — the features stand in the rail as categories; every category carries its own registration. */
describe('feature categories (P12c)', () => {
  let t: TestApp;
  const sql = readFileSync(join(__dirname, '../../src/database/migrations/067_feature_categories.sql'), 'utf8');
  before(async () => {
    t = await createTestApp();
  });
  after(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
    // the tables are emptied between tests: the migration's own rows again
    await t.db.raw(sql.slice(sql.indexOf('INSERT IGNORE INTO categories'), sql.indexOf('-- the service categories')).trim().replace(/;$/, ''));
    const later = readFileSync(join(__dirname, '../../src/database/migrations/071_work.sql'), 'utf8');
    await t.db.raw(later.slice(later.indexOf('INSERT IGNORE INTO categories')).trim().replace(/;$/, ''));
    for (const f of ['073_medical_store', '074_care_labs', '075_hospital', '088_notice_board']) {
      const x = readFileSync(join(__dirname, `../../src/database/migrations/${f}.sql`), 'utf8');
      await t.db.raw(x.slice(x.indexOf('INSERT IGNORE INTO categories')).split(';\n')[0]!.trim().replace(/;$/, ''));
    }
    const one = readFileSync(join(__dirname, '../../src/database/migrations/076_one_rates_category.sql'), 'utf8').replace(/^--.*$/gm, '');
    for (const q of one.split(';').filter((x) => x.trim())) await t.db.raw(q);
  });
  // other specs may leave a switch on: every page off first
  beforeEach(async () => {
    await t.db('settings').whereIn('key', ['doctor', 'schools', 'plans', 'rides', 'list_shopping', 'bulk_order', 'kheti_rates', 'mandi_rates', 'jewellery_rates', 'work_booking', 'farm_news', 'schemes', 'jobs', 'lawyers', 'land', 'medstore', 'labs', 'hospital'].map((k) => `feature_${k}_enabled`)).update({ value: '0' });
    await t.cache.delPrefix('');
  });
  const set = (k: string, v: string) => setSetting(t.db, () => t.cache.delPrefix(''), k, v);
  const home = async (): Promise<HomeResponse> => (await get<HomeResponse>(t, '/catalog/home')).body.data!;

  test('FCAT-01 the migration has one row for every page, with a picture that ships with the code', async () => {
    const rows = (await t.db('categories').whereNotNull('feature_key').select('*')) as { feature_key: string; image_url: string; image_url_sm: string; join_role: string }[];
    assert.deepEqual(rows.map((r) => r.feature_key).sort(), Object.keys(DOORS).sort());
    // the server's storage is a volume without them: the start puts in what is missing and leaves what is there
    const dir = mkdtempSync(join(tmpdir(), 'art-'));
    assert.equal(putShippedArt(dir, 'src/data/category-art'), readdirSync('src/data/category-art').length);
    assert.ok(existsSync(join(dir, 'categories/seed/cat-video-doctor-600.webp')), 'the picture migration 072 points to');
    const own = join(dir, 'categories/seed/cat-list-320.webp');
    writeFileSync(own, 'mine');
    assert.equal(putShippedArt(dir, 'src/data/category-art'), 0);
    assert.equal(readFileSync(own, 'utf8'), 'mine');
    for (const r of rows) {
      assert.ok(r.join_role, r.feature_key);
      for (const u of [r.image_url, r.image_url_sm]) assert.ok(existsSync(join(dir, u.replace('/uploads/', ''))), u);
    }
  });

  test('FCAT-02 a switch puts it in the rail and takes it out; goods lists, the old `roots`, the tree and the sitemap never carry it', async () => {
    const cat = await createCategory(t.db, { vertical: 'GROCERY' });
    await createProduct(t.db, cat.id, { price: '20.00', stockQty: 5 });
    assert.deepEqual((await home()).rail.filter((c) => c.feature), [], 'all off: nothing new on the shop after the migration');
    await set('feature_list_shopping_enabled', '1');
    await set('feature_mandi_rates_enabled', '1');
    await set('feature_rides_enabled', '1');
    let h = await home();
    assert.deepEqual(h.rail.filter((c) => c.feature).map((c) => [c.feature, c.href, c.joinRole]), [['list_shopping', '/list', 'SELLER'], ['kheti_rates', '/bhav/kheti', 'SELLER']], 'rides need a vehicle with a fare too');
    assert.equal(h.roots.length, 1);
    assert.equal(h.rail.length, 3);
    assert.equal(h.rail.find((c) => c.id === cat.id)!.joinRole, 'SELLER', 'goods → a shop');
    assert.equal((await get<CategoryNode[]>(t, '/catalog/categories')).body.data!.length, 1);
    assert.doesNotMatch(JSON.stringify((await get(t, '/catalog/sitemap')).body), /bhav-mandi/);
    await set('ride_bike_enabled', '1');
    await set('ride_rate_bike_per_km', '8');
    h = await home();
    assert.ok(h.rail.some((c) => c.feature === 'rides' && c.joinRole === 'DELIVERY_BOY'));
    await set('feature_plans_enabled', '1');
    await set('feature_bulk_order_enabled', '1');
    assert.ok(!(await home()).rail.some((c) => c.feature === 'plans' || c.feature === 'bulk_order'), 'these two live in the menu (C185)');
    await t.db('categories').where({ feature_key: 'mandi_rates' }).update({ is_active: 0 });
    await t.cache.delPrefix('');
    assert.ok(!(await home()).rail.some((c) => c.feature === 'mandi_rates'), 'off in Admin → Categories');
    assert.equal((await get<{ feature: string; joinRole: string }>(t, '/catalog/categories/list')).body.data!.feature, 'list_shopping', 'the short address knows where to go');
  });

  test('FCAT-03 the owner renames, moves and closes its registration; it can hold no goods and no sub-category, and is never deleted', async () => {
    const tok = (await issueToken(t.app, await createStaff(t.db, 'ADMIN', { globalAdmin: true }))).accessToken;
    await set('feature_list_shopping_enabled', '1');
    const c = await t.db('categories').where({ feature_key: 'list_shopping' }).first('id');
    const body = (o: Record<string, unknown> = {}) => ({ name: 'Wedding', nameHi: 'शादी', vertical: 'GROCERY', itemType: 'PRODUCT', sortOrder: 5, workerBooking: true, ...o });
    assert.equal((await put(t, `/admin/categories/${c.id}`, { token: tok, body: body({ joinRole: 'NONE' }) })).status, 200);
    const row = await t.db('categories').where({ id: c.id }).first();
    assert.deepEqual([row.name_hi, row.sort_order, row.item_type, row.vertical, row.worker_booking, row.feature_key, row.join_role], ['शादी', 5, 'SERVICE', 'SERVICE', 0, 'list_shopping', 'NONE']);
    assert.equal((await home()).rail.find((x) => x.feature === 'list_shopping')!.joinRole, undefined);
    assert.equal((await put(t, `/admin/categories/${c.id}`, { token: tok, body: body({ joinRole: 'KING' }) })).status, 400);
    assert.equal((await post(t, '/admin/categories', { token: tok, body: body({ name: 'Child', parentId: c.id }) })).status, 409);
    const cat = await createCategory(t.db, { vertical: 'GROCERY' });
    const p = await createProduct(t.db, cat.id, { price: '20.00', stockQty: 5 });
    const goods = { name: 'Aloo', categoryId: c.id, price: '20', unit: 'KG', mrp: '20', unitValue: 1, stockQty: 1 };
    const r = await put(t, `/admin/products/${p.id}`, { token: tok, body: goods });
    assert.equal(r.status, 409, JSON.stringify(r.body));
    const d = await del<{ deleted: boolean; deactivated: boolean }>(t, `/admin/categories/${c.id}`, { token: tok });
    assert.deepEqual(d.body.data, { deleted: false, deactivated: true });
  });

  test('FCAT-04 each registration remembers its category; a worker approved from a bookable category has that skill', async () => {
    await set('feature_partner_apply_enabled', '1');
    const owner = (await issueToken(t.app, await createStaff(t.db, 'ADMIN', { globalAdmin: true }))).accessToken;
    const work = await createCategory(t.db, { vertical: 'SERVICE', name: 'Rajmistri' });
    await t.db('categories').where({ id: work.id }).update({ worker_booking: 1, item_type: 'SERVICE' });
    const slug = (await t.db('categories').where({ id: work.id }).first('slug')).slug as string;
    const apply = async (requestedRole: string, categorySlug: string) => {
      const u = await createCustomer(t.db);
      const r = await post<{ id: number }>(t, '/partners/applications', { token: (await issueToken(t.app, u)).accessToken, body: { requestedRole, fullName: 'Ram Lal', villageText: 'Suwansa', categorySlug } });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      return { u, id: r.body.data!.id };
    };
    const w = await apply('WORKER', slug);
    const rider = await apply('DELIVERY_BOY', 'sawari');
    const list = JSON.stringify((await get(t, '/admin/partners', { token: owner })).body);
    assert.match(list, /सवारी/);
    for (const a of [w, rider]) assert.ok((await post(t, `/admin/partners/${a.id}/approve`, { token: owner, body: {} })).status < 300);
    assert.deepEqual(await t.db('worker_skills').where({ user_id: w.u.id }).pluck('category_id'), [work.id]);
    assert.equal(Number(((await t.db('worker_skills').where({ user_id: rider.u.id }).count({ n: '*' })) as { n: number }[])[0]!.n), 0);
  });
});
