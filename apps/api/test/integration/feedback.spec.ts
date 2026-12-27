import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import type { ListingView, ReviewSummaryView, ServicePhoto, ServiceReview, WorkAdCard } from '@fb/shared-types';
import { get, post, type TestApp, createTestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCustomer, createStaff, issueToken, setSetting } from '../helpers/fixtures';

/** C234, C235 (owner 27 Dec) — a photo on every listed service, one size; what customers said, inside the service. */
describe('service photos and reviews', () => {
  let t: TestApp;
  let adId = 0;
  before(async () => {
    t = await createTestApp();
  });
  after(async () => {
    await t.close();
  });
  type P = { id: number; token: string };
  const person = async (o: { role?: string; name?: string } = {}): Promise<P> => {
    const u = await createCustomer(t.db, { name: o.name ?? 'सावित्री यादव' });
    if (o.role) await t.db('users').where({ id: u.id }).update({ role: o.role });
    return { id: u.id, token: (await issueToken(t.app, { ...u, ...(o.role ? { role: o.role } : {}) } as never)).accessToken };
  };
  let worker: P, cust: P, admin: P;
  beforeEach(async () => {
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
    for (const k of ['feature_work_booking_enabled', 'feature_schools_enabled']) await setSetting(t.db, () => t.cache.delPrefix(''), k, '1');
    await t.db('work_types').delete();
    const [typeId] = await t.db('work_types').insert({ slug: 'bijli-mistri', grp: 'HOME', name: 'Electrician', name_hi: 'बिजली मिस्त्री' });
    worker = await person({ role: 'WORKER', name: 'संतोष विश्वकर्मा' });
    await t.db('worker_profiles').insert({ user_id: worker.id, is_available: 1 });
    await t.db('kyc_documents').insert({ user_id: worker.id, kind: 'AADHAAR', doc_no: '4321', file_path: 'x', file_mime: 'image/jpeg', file_size: 1, status: 'ACCEPTED' });
    [adId] = (await t.db('work_ads').insert({ worker_id: worker.id, type_id: typeId, title: 'पंखा लगाना', price_mode: 'FIXED', price: '150.00', unit: 'JOB' })) as [number];
    cust = await person();
    const a = await createStaff(t.db, 'ADMIN', { globalAdmin: true });
    admin = { id: a.id, token: (await issueToken(t.app, a)).accessToken };
  });
  const jpg = (w: number, h: number, bg = '#7a9') => sharp({ create: { width: w, height: h, channels: 3, background: bg } }).jpeg().toBuffer();
  const send = async (u: P, path: string, buf: Buffer) => {
    const fd = new FormData();
    fd.append('photo', new Blob([new Uint8Array(buf)], { type: 'image/jpeg' }), 'p.jpg');
    const r = await fetch(`${t.baseUrl}/v1/service-photos/${path}`, { method: 'POST', headers: { authorization: `Bearer ${u.token}` }, body: fd });
    return { status: r.status, body: (await r.json()) as { data?: ServicePhoto; error?: { message: string } } };
  };
  const card = async (): Promise<WorkAdCard> => (await get<{ items: WorkAdCard[] }>(t, '/work/types/bijli-mistri')).body.data!.items[0]!;
  const deal = async (no: string, over: Record<string, unknown> = {}) => t.db('deals').insert({ deal_number: no, kind: 'WORK', customer_id: cust.id, provider_id: worker.id, ad_id: adId, work_title: 'पंखा लगाना', work_unit: 'JOB', qty: 1, start_otp: '1234', status: 'DONE', done_at: t.db.fn.now(), ...over });
  const file = (url: string) => join(process.env.STORAGE_PATH as string, 'uploads', url.replace(/^.*\/uploads\//, ''));

  test('FB-01 any shape from 600 up becomes one 600×600; waits for the admin; a new one replaces the old; files do not pile up', async () => {
    assert.equal((await send(worker, `WORK_AD/${adId}`, await jpg(500, 900))).status, 422, 'too small');
    assert.equal((await send(cust, `WORK_AD/${adId}`, await jpg(900, 700))).status, 404, 'not his job');
    const a = await send(worker, `WORK_AD/${adId}`, await jpg(1600, 900));
    assert.equal(a.status, 201, JSON.stringify(a.body));
    const m = await sharp(file(a.body.data!.url)).metadata();
    assert.deepEqual([m.width, m.height, m.format], [600, 600, 'webp']);
    assert.equal((await card()).photo, null, 'not shown before the admin looked');
    const q = (await get<{ id: number; name: string }[]>(t, '/admin/feedback?what=PHOTOS', { token: admin.token })).body.data!;
    assert.deepEqual([q.length, q[0]!.name], [1, 'पंखा लगाना']);
    assert.equal((await post(t, `/admin/feedback/photos/${q[0]!.id}`, { token: admin.token, body: { ok: false } })).status, 400, 'a reason is needed to refuse');
    assert.equal((await post(t, `/admin/feedback/photos/${q[0]!.id}`, { token: cust.token, body: { ok: true } })).status, 403);
    assert.equal((await post(t, `/admin/feedback/photos/${q[0]!.id}`, { token: admin.token, body: { ok: true } })).status, 200);
    assert.equal((await card()).photo!.sm, a.body.data!.sm);
    const b = await send(worker, `WORK_AD/${adId}`, await jpg(700, 1200, '#a55'));
    assert.equal((await card()).photo!.url, a.body.data!.url, 'the old one stays up while the new one waits');
    const q2 = (await get<{ id: number }[]>(t, '/admin/feedback?what=PHOTOS', { token: admin.token })).body.data!;
    await post(t, `/admin/feedback/photos/${q2[0]!.id}`, { token: admin.token, body: { ok: true } });
    assert.equal((await card()).photo!.url, b.body.data!.url);
    assert.equal(existsSync(file(a.body.data!.url)), false, 'the old file is gone');
    assert.deepEqual((await get<ServicePhoto[]>(t, '/service-photos', { token: worker.token })).body.data!.map((p) => [p.subject, p.subjectId, p.status]), [['WORK_AD', adId, 'APPROVED']]);
  });

  test('FB-02 only his own finished booking, once, within 30 days; shown in the service with first name and the work', async () => {
    await deal('DL-20261227-0001', { status: 'PAID', done_at: null });
    const say = (u: P, ref: string, rating = 5, comment?: string) => post<{ waiting: boolean }>(t, '/feedback', { token: u.token, body: { ref, rating, comment } });
    assert.equal((await say(cust, 'DL-20261227-0001')).status, 404, 'not finished');
    await t.db('deals').update({ status: 'DONE', done_at: t.db.raw('NOW() - INTERVAL 31 DAY') });
    assert.equal((await say(cust, 'DL-20261227-0001')).status, 422, 'too late');
    await t.db('deals').update({ done_at: t.db.fn.now() });
    assert.equal((await say(await person(), 'DL-20261227-0001')).status, 404, 'somebody else’s');
    assert.deepEqual((await get(t, '/feedback-state/DL-20261227-0001', { token: cust.token })).body.data, { can: true, mine: null });
    assert.equal((await say(cust, 'DL-20261227-0001', 4, 'समय पर आए, <b>काम</b> साफ़')).status, 201);
    assert.equal((await say(cust, 'DL-20261227-0001')).status, 409, 'once');
    await deal('DL-20261227-0002');
    assert.equal((await say(cust, 'DL-20261227-0002', 5)).status, 201);
    const pub = (await get<ReviewSummaryView & { items: ServiceReview[] }>(t, `/feedback/WORKER/${worker.id}`)).body.data!;
    assert.deepEqual([pub.avg, pub.count, pub.stars['4']], ['4.5', 2, 1]);
    assert.deepEqual([pub.items[1]!.name, pub.items[1]!.what, pub.items[1]!.comment], ['सावित्री', 'पंखा लगाना', 'समय पर आए, काम साफ़']);
    assert.deepEqual((await card()).rating, { avg: '4.5', count: 2 });
    assert.equal((await t.db('notifications').where({ user_id: worker.id, type: 'review.new' })).length, 2);
  });

  test('FB-03 a phone number or a link waits for the admin; a school’s review always does; hidden ones do not count', async () => {
    await deal('DL-20261227-0003');
    const r = await post<{ waiting: boolean }>(t, '/feedback', { token: cust.token, body: { ref: 'DL-20261227-0003', rating: 1, comment: 'मेरा नंबर ९८ ७६५ ४३ २१० है' } });
    assert.equal(r.body.data!.waiting, true);
    assert.equal((await get<ReviewSummaryView>(t, `/feedback/WORKER/${worker.id}`)).body.data!.count, 0);
    const [lid] = await t.db('listings').insert({ kind: 'COACHING', slug: 'gyan-coaching', name: 'ज्ञान कोचिंग', village_text: 'सुवंसा', address: 'बाज़ार रोड', classes: '6-10', status: 'APPROVED', submitted_by: worker.id });
    assert.equal((await post(t, '/feedback', { token: worker.token, body: { ref: `SL-${lid}`, rating: 5 } })).status, 404, 'not his own school');
    assert.equal((await post<{ waiting: boolean }>(t, '/feedback', { token: cust.token, body: { ref: `SL-${lid}`, rating: 5, comment: 'गणित अच्छा पढ़ाते हैं' } })).body.data!.waiting, true);
    assert.equal((await post(t, '/feedback', { token: cust.token, body: { ref: `SL-${lid}`, rating: 1 } })).status, 409, 'one for each account');
    const q = (await get<{ id: number; about: string; source: string }[]>(t, '/admin/feedback?what=REVIEWS', { token: admin.token })).body.data!;
    assert.deepEqual(q.map((x) => x.about).sort(), ['ज्ञान कोचिंग', 'संतोष विश्वकर्मा'].sort());
    const s = q.find((x) => x.about === 'ज्ञान कोचिंग')!;
    assert.equal((await post(t, `/admin/feedback/reviews/${s.id}`, { token: admin.token, body: { show: true } })).status, 200);
    assert.deepEqual((await get<ListingView>(t, '/listings/gyan-coaching')).body.data!.rating, { avg: '5.0', count: 1 });
    await post(t, `/admin/feedback/reviews/${s.id}`, { token: admin.token, body: { show: false } });
    assert.equal((await get<ListingView>(t, '/listings/gyan-coaching')).body.data!.rating, null);
  });
});
