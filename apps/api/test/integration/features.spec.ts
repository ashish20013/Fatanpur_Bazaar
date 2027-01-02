import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createTestApp, get, post, put, type TestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCategory, createCustomer, createProduct, createStaff, grantPermission, issueToken, readDevOtp, setSetting, uniquePhone } from '../helpers/fixtures';

/**
 * v2 P2.2 — feature flags. The owner's rule: only the GLOBAL admin switches features and verticals,
 * and OFF means gone (API 404, nothing in the sitemap) — not an empty page.
 */
describe('feature flags', () => {
  let t: TestApp;
  const flip = (key: string, v: '0' | '1'): Promise<void> => setSetting(t.db, () => t.cache.delPrefix(''), key, v);

  before(async () => {
    t = await createTestApp();
  });
  after(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
    await flip('feature_blog_enabled', '1');
    await flip('feature_referral_enabled', '1');
  });

  test('FF: a scoped admin WITH settings.manage still cannot switch features or verticals (403), but can change ordinary settings', async () => {
    const owner = await createStaff(t.db, 'ADMIN', {});
    const scoped = await createStaff(t.db, 'ADMIN', { globalAdmin: false });
    await grantPermission(t.db, scoped.id, 'settings.manage', true, owner.id);
    t.cache.delPrefix('');
    const { accessToken } = await issueToken(t.app, scoped);
    for (const key of ['feature_blog_enabled', 'vertical_PHARMACY_enabled']) {
      const r = await put(t, '/admin/settings', { token: accessToken, body: { changes: { [key]: '0' } } });
      assert.equal(r.status, 403, `${key} → ${r.status}`);
    }
    // a mixed save writes nothing
    const mixed = await put(t, '/admin/settings', { token: accessToken, body: { changes: { delivery_fee: '15.00', feature_blog_enabled: '0' } } });
    assert.equal(mixed.status, 403);
    assert.equal((await t.db('settings').where({ key: 'feature_blog_enabled' }).first('value')).value, '1');
    const ok = await put(t, '/admin/settings', { token: accessToken, body: { changes: { delivery_fee: '15.00' } } });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
  });

  test('FF: the admin settings list marks feature/vertical rows as global-only', async () => {
    const owner = await createStaff(t.db, 'ADMIN', {});
    const { accessToken } = await issueToken(t.app, owner);
    const r = await get<{ key: string; globalOnly: boolean }[]>(t, '/admin/settings', { token: accessToken });
    const byKey = new Map((r.body.data ?? []).map((x) => [x.key, x.globalOnly]));
    assert.equal(byKey.get('feature_blog_enabled'), true);
    assert.equal(byKey.get('vertical_GROCERY_enabled'), true);
    assert.equal(byKey.get('delivery_fee'), false);
  });

  test('FF: global admin turns the blog OFF → blog API 404 and no blog in the sitemap; ON → back', async () => {
    const owner = await createStaff(t.db, 'ADMIN', {});
    const { accessToken } = await issueToken(t.app, owner);
    assert.equal((await put(t, '/admin/settings', { token: accessToken, body: { changes: { feature_blog_enabled: '0' } } })).status, 200);
    assert.equal((await get(t, '/content/blog')).status, 404);
    assert.equal((await get(t, '/content/blog/anything')).status, 404);
    const sm = await get<{ blog: unknown[] }>(t, '/content/sitemap');
    assert.deepEqual(sm.body.data?.blog, []);
    const pub = await get<Record<string, string>>(t, '/content/settings');
    assert.equal(pub.body.data?.feature_blog_enabled, '0', 'public so the website can hide links');
    assert.equal((await put(t, '/admin/settings', { token: accessToken, body: { changes: { feature_blog_enabled: '1' } } })).status, 200);
    assert.equal((await get(t, '/content/blog')).status, 200);
  });

  test('FF: refer & earn OFF → a referral code at signup is not recorded; ON → it is', async () => {
    const referrer = await createCustomer(t.db);
    const code = (await t.db('users').where({ id: referrer.id }).first('referral_code')).referral_code as string;
    const signup = async (): Promise<number> => {
      const phone = uniquePhone();
      await post(t, '/auth/otp/send', { body: { phone, purpose: 'LOGIN' } });
      const otp = readDevOtp(process.env.STORAGE_PATH as string, `91${phone}`);
      const r = await post(t, '/auth/otp/verify', { body: { phone, otp, referralCode: code } });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      return Number((await t.db('referrals').where({ referrer_id: referrer.id }).count({ n: '*' }).first())?.n);
    };
    await flip('feature_referral_enabled', '0');
    assert.equal(await signup(), 0);
    await flip('feature_referral_enabled', '1');
    assert.equal(await signup(), 1);
  });

  test('FF C241: a health category has one switch for the website and one for the app; the old medicines category too', async () => {
    const h = (app: boolean): { headers: Record<string, string> } => ({ headers: app ? { 'x-platform': 'ANDROID' } : {} });
    assert.equal((await get(t, '/doctors')).status, 404, 'both off');
    await flip('feature_doctor_app_enabled', '1');
    assert.equal((await get(t, '/doctors')).status, 200, 'the app alone keeps the server open; the website hides its own pages');
    await flip('feature_doctor_app_enabled', '0');
    const cat = await createCategory(t.db, { vertical: 'PHARMACY' });
    await createProduct(t.db, cat.id, { name: 'Purani Goli', price: '20.00', stockQty: 5 });
    await flip('vertical_PHARMACY_enabled', '1');
    await flip('feature_pharmacy_app_enabled', '0');
    const seen = async (app: boolean): Promise<[boolean, number]> => [
      JSON.stringify((await get(t, '/catalog/home', h(app))).body).includes(cat.name),
      (await get<unknown[]>(t, '/catalog/search/suggest?q=purani', h(app))).body.data!.length,
    ];
    assert.deepEqual(await seen(false), [true, 1], 'website');
    assert.deepEqual(await seen(true), [false, 0], 'nothing of it in the app, not even "coming soon"');
    await flip('feature_pharmacy_app_enabled', '1');
    assert.deepEqual(await seen(true), [true, 1]);
    // the ordinary "doctor" category (clinic visits) goes with the video doctor's switch
    const doc = await createCategory(t.db, { vertical: 'SERVICE', name: 'Doctor clinic' });
    await t.db('categories').where({ id: doc.id }).update({ app_switch: 'doctor_app', item_type: 'SERVICE' });
    await createProduct(t.db, doc.id, { name: 'Clinic visit', price: '200.00', stockQty: 5 });
    t.cache.delPrefix('');
    const clinic = async (app: boolean): Promise<number> => (await get<unknown[]>(t, '/catalog/search/suggest?q=clinic', h(app))).body.data!.length;
    assert.deepEqual([await clinic(false), await clinic(true)], [1, 0]);
    await flip('feature_doctor_app_enabled', '1');
    assert.equal(await clinic(true), 1);
    // and any category can be kept out of the app by hand
    await t.db('categories').where({ id: doc.id }).update({ app_switch: 'OFF' });
    t.cache.delPrefix('');
    assert.deepEqual([await clinic(false), await clinic(true)], [1, 0]);
  });
});
