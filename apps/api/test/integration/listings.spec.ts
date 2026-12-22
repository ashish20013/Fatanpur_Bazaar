import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { ListingView } from '@fb/shared-types';
import { get, patch, post, type TestApp, createTestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCustomer, createStaff, createVillage, issueToken, setSetting } from '../helpers/fixtures';

/** v2 P9b-2 (C154) — school / coaching listings: submit → admin approves → public; flag-gated; no phone numbers. */
describe('school / coaching listings (P9b-2)', () => {
  let t: TestApp;
  before(async () => {
    t = await createTestApp();
  });
  after(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
    await setSetting(t.db, () => t.cache.delPrefix(''), 'feature_schools_enabled', '1');
  });
  const body = (o: Record<string, unknown> = {}) => ({ kind: 'SCHOOL', name: 'सरस्वती शिशु मंदिर', villageText: 'गुरा', address: 'गुरा बाज़ार के पास', classes: 'नर्सरी से 8', medium: 'हिंदी', feesText: '₹300–₹600 महीना', ...o });

  test('LST-01 submit → hidden until approved → public list + page → admin edit → archive (reason) → gone', async () => {
    const v = await createVillage(t.db);
    const c = await createCustomer(t.db);
    const ct = (await issueToken(t.app, c)).accessToken;
    const admin = await createStaff(t.db, 'ADMIN');
    const at = (await issueToken(t.app, admin)).accessToken;
    const s = await post<{ id: number }>(t, '/listings', { token: ct, body: body({ villageId: v.id }) });
    assert.equal(s.status, 201, JSON.stringify(s.body));
    const id = s.body.data!.id;
    assert.equal(((await get<ListingView[]>(t, '/listings')).body.data ?? []).length, 0, 'pending is not public');
    const mine = (await get<ListingView[]>(t, '/listings/mine', { token: ct })).body.data!;
    assert.equal(mine[0]!.status, 'PENDING');
    assert.equal((await post(t, `/admin/listings/${id}/reject`, { token: at, body: {} })).status, 422, 'reason needed');
    assert.equal((await post(t, `/admin/listings/${id}/approve`, { token: at, body: {} })).status, 200);
    const list = (await get<ListingView[]>(t, `/listings?kind=SCHOOL&villageId=${v.id}`)).body.data!;
    assert.equal(list.length, 1);
    assert.equal(list[0]!.status, undefined, 'public view has no review fields');
    const one = (await get<ListingView>(t, `/listings/${list[0]!.slug}`)).body.data!;
    assert.equal(one.classes, 'नर्सरी से 8');
    assert.ok(await t.db('notifications').where({ user_id: c.id, type: 'listing.approve' }).first(), 'submitter told');
    assert.equal((await get<ListingView[]>(t, '/listings?kind=COACHING')).body.data!.length, 0);
    await patch(t, `/admin/listings/${id}`, { token: at, body: { feesText: '₹350–₹650 महीना' } });
    assert.equal((await get<ListingView>(t, `/listings/${one.slug}`)).body.data!.feesText, '₹350–₹650 महीना');
    assert.equal((await post(t, `/admin/listings/${id}/archive`, { token: at, body: { reason: 'स्कूल बंद हो गया' } })).status, 200);
    assert.equal((await get(t, `/listings/${one.slug}`)).status, 404);
    assert.ok(await t.db('audit_logs').where({ action: 'listing.archive', entity_id: id }).first());
  });

  test('LST-02 flag off → 404; phone numbers refused; 3 waiting max; customers cannot review', async () => {
    const c = await createCustomer(t.db);
    const ct = (await issueToken(t.app, c)).accessToken;
    assert.equal((await post(t, '/listings', { token: ct, body: body({ about: 'फ़ोन करें 98765 43210' }) })).status, 422, 'phone number refused');
    assert.equal((await post(t, '/listings', { token: ct, body: body({ address: 'संपर्क +91-9876543210' }) })).status, 422);
    for (let i = 0; i < 3; i++) assert.equal((await post(t, '/listings', { token: ct, body: body({ name: `कोचिंग सेंटर ${i}`, kind: 'COACHING' }) })).status, 201);
    assert.equal((await post(t, '/listings', { token: ct, body: body({ name: 'चौथा' }) })).status, 422, 'max 3 waiting');
    assert.equal((await get(t, '/admin/listings', { token: ct })).status, 403);
    assert.equal((await post(t, '/listings', { body: body() })).status, 401, 'sign-in needed');
    await setSetting(t.db, () => t.cache.delPrefix(''), 'feature_schools_enabled', '0');
    assert.equal((await get(t, '/listings')).status, 404);
    assert.equal((await get(t, '/listings/mine', { token: ct })).status, 404);
  });
});
