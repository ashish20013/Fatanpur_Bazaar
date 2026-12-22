import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { RateBoardSummary, RateBoardView } from '@fb/shared-types';
import { get, patch, post, put, type TestApp, createTestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCustomer, createStaff, issueToken, setSetting } from '../helpers/fixtures';

/** v2 P9a (C152) — rate boards: typed by admin/supervisor, history + audit, flag-gated publicly. */
describe('rate boards (P9a)', () => {
  let t: TestApp;
  before(async () => {
    t = await createTestApp();
  });
  after(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
    for (const k of ['kheti_rates', 'mandi_rates', 'jewellery_rates']) await setSetting(t.db, () => t.cache.delPrefix(''), `feature_${k}_enabled`, '0');
  });
  const flag = (k: string, v: '0' | '1') => setSetting(t.db, () => t.cache.delPrefix(''), `feature_${k}_enabled`, v);

  test('RATE-01 supervisor fills the mandi board while it is off; public 404 until switched on; then today + history', async () => {
    const sup = await createStaff(t.db, 'SUPERVISOR');
    const { accessToken: st } = await issueToken(t.app, sup);
    const boards = (await get<RateBoardView[]>(t, '/admin/rates', { token: st })).body.data!;
    assert.deepEqual(boards.map((b) => b.slug), ['kheti', 'mandi', 'sona-chandi']);
    const mandi = boards.find((b) => b.slug === 'mandi')!;
    assert.equal(mandi.enabled, false);
    const a = await post<{ id: number }>(t, `/admin/rates/${mandi.id}/items`, { token: st, body: { nameHi: 'गेहूँ', nameEn: 'Wheat', unitHi: 'क्विंटल', unitEn: 'quintal' } });
    assert.equal(a.status, 201, JSON.stringify(a.body));
    const b = await post<{ id: number }>(t, `/admin/rates/${mandi.id}/items`, { token: st, body: { nameHi: 'सरसों', nameEn: 'Mustard', unitHi: 'क्विंटल', unitEn: 'quintal' } });
    const wheat = a.body.data!.id;
    const mustard = b.body.data!.id;
    const s1 = await put<{ changed: number }>(t, `/admin/rates/${mandi.id}/rates`, { token: st, body: { rates: [{ itemId: wheat, rate: '2450' }, { itemId: mustard, rate: '5600.50' }] } });
    assert.equal(s1.body.data!.changed, 2);
    // same values again → nothing written
    assert.equal((await put<{ changed: number }>(t, `/admin/rates/${mandi.id}/rates`, { token: st, body: { rates: [{ itemId: wheat, rate: '2450.00' }] } })).body.data!.changed, 0);
    assert.equal((await put<{ changed: number }>(t, `/admin/rates/${mandi.id}/rates`, { token: st, body: { rates: [{ itemId: wheat, rate: '2475' }] } })).body.data!.changed, 1);
    assert.equal(Number((await t.db('rate_history').where({ item_id: wheat }).count({ n: '*' }).first())!.n), 2, 'every change kept');
    const audit = await t.db('audit_logs').where({ action: 'rates.update', actor_id: sup.id }).count({ n: '*' }).first();
    assert.equal(Number(audit!.n), 2, 'one audit entry per save that changed something');

    assert.equal((await get(t, '/rates/mandi')).status, 404, 'flag off → 404');
    assert.deepEqual((await get<RateBoardSummary[]>(t, '/rates')).body.data, []);
    await flag('mandi_rates', '1');
    const pub = (await get<RateBoardView>(t, '/rates/mandi')).body.data!;
    assert.equal(pub.items.length, 2);
    const w = pub.items.find((i) => i.id === wheat)!;
    assert.equal(w.rate, '2475.00');
    assert.equal(w.trend.length, 1, 'two changes the same day → one point (the last)');
    assert.equal(w.trend[0]!.rate, '2475.00');
    assert.ok(pub.updatedOn);
    const list = (await get<RateBoardSummary[]>(t, '/rates')).body.data!;
    assert.deepEqual(list.map((x) => x.slug), ['mandi']);

    // archive → gone from public, still in admin
    await patch(t, `/admin/rates/items/${mustard}`, { token: st, body: { isActive: false } });
    assert.equal((await get<RateBoardView>(t, '/rates/mandi')).body.data!.items.length, 1);
    assert.equal((await get<RateBoardView[]>(t, '/admin/rates', { token: st })).body.data!.find((x) => x.slug === 'mandi')!.items.length, 2);
  });

  test('RATE-02 customers and scoped admins without the permission cannot touch rates; bad input refused', async () => {
    const c = await createCustomer(t.db);
    const { accessToken: ct } = await issueToken(t.app, c);
    assert.equal((await get(t, '/admin/rates', { token: ct })).status, 403);
    const scoped = await createStaff(t.db, 'ADMIN', { globalAdmin: false });
    const { accessToken: at } = await issueToken(t.app, scoped);
    assert.equal((await get(t, '/admin/rates', { token: at })).status, 403, 'scoped admin needs the grant');
    const owner = await createStaff(t.db, 'ADMIN', { globalAdmin: true });
    const { accessToken: ot } = await issueToken(t.app, owner);
    const kheti = (await get<RateBoardView[]>(t, '/admin/rates', { token: ot })).body.data!.find((b) => b.slug === 'kheti')!;
    const it = (await post<{ id: number }>(t, `/admin/rates/${kheti.id}/items`, { token: ot, body: { nameHi: 'यूरिया', nameEn: 'Urea', unitHi: 'बोरी', unitEn: 'bag' } })).body.data!.id;
    assert.equal((await put(t, `/admin/rates/${kheti.id}/rates`, { token: ot, body: { rates: [{ itemId: it, rate: '-5' }] } })).status, 400);
    assert.equal((await put(t, `/admin/rates/${kheti.id}/rates`, { token: ot, body: { rates: [{ itemId: it, rate: '1e5' }] } })).status, 400);
    assert.equal((await post(t, `/admin/rates/${kheti.id}/items`, { token: ot, body: { nameHi: '', nameEn: 'x', unitHi: 'a', unitEn: 'b' } })).status, 400);
    // an item of another board cannot be saved through this board
    const mandi = (await get<RateBoardView[]>(t, '/admin/rates', { token: ot })).body.data!.find((b) => b.slug === 'mandi')!;
    assert.equal((await put(t, `/admin/rates/${mandi.id}/rates`, { token: ot, body: { rates: [{ itemId: it, rate: '10' }] } })).status, 404);
    assert.equal((await get(t, '/rates/<x>')).status, 404);
  });
});
