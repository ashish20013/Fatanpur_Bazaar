import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { ChatView, DealView, WorkAdCard, WorkMine, WorkType } from '@fb/shared-types';
import { get, post, put, type TestApp, createTestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { DealsService } from '../../src/modules/deals/deals.service';
import { PaymentsService } from '../../src/modules/payments/payments.service';
import { STORE_CENTER, createCustomer, createStaff, createVillage, issueToken, setSetting } from '../helpers/fixtures';

/** v2 P14e (C195–C198) — services: a listed job → booked and paid first → code when it is done; talk for the rest; extra work paid on the spot. */
describe('services: mistri, labour, farm work (P14e)', () => {
  let t: TestApp;
  let typeId = 0;
  before(async () => {
    t = await createTestApp();
  });
  after(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
    await set('feature_work_booking_enabled', '1');
    await set('feature_support_chat_enabled', '1');
    await set('worker_commission_pct', '0');
    await createVillage(t.db);
    await t.db('work_types').delete();
    [typeId] = (await t.db('work_types').insert({ slug: 'bijli-mistri', grp: 'HOME', name: 'Electrician', name_hi: 'बिजली मिस्त्री' })) as [number];
    await t.db('work_types').insert({ slug: 'dhan-katai', grp: 'FARM', name: 'Paddy cutting', name_hi: 'धान की कटाई', sort_order: 5 });
  });
  const set = (k: string, v: string): Promise<void> => setSetting(t.db, () => t.cache.delPrefix(''), k, v);
  const bal = async (id: number): Promise<string> => String((await t.db('wallets').where({ user_id: id }).first('balance'))?.balance ?? '0.00');
  const day = (n: number): string => new Date(Date.now() + 5.5 * 3600_000 + n * 86_400_000).toISOString().slice(0, 10);
  const place = { lat: STORE_CENTER.lat, lng: STORE_CENTER.lng, label: 'शिवमूर्ति का घर, सुवंसा' };
  type P = { id: number; token: string };
  async function worker(papers = ['AADHAAR'], name = 'Santosh Vishwakarma'): Promise<P> {
    const u = await createCustomer(t.db);
    await t.db('users').where({ id: u.id }).update({ name, role: 'WORKER' });
    const w = { ...u, role: 'WORKER' as const };
    for (const kind of papers) await t.db('kyc_documents').insert({ user_id: w.id, kind, doc_no: '4321', file_path: 'x', file_mime: 'image/jpeg', file_size: 1, status: 'ACCEPTED' });
    return { id: w.id, token: (await issueToken(t.app, w)).accessToken };
  }
  async function customer(money = '5000.00'): Promise<P> {
    const c = await createCustomer(t.db);
    await t.db('wallets').where({ user_id: c.id }).update({ balance: money });
    return { id: c.id, token: (await issueToken(t.app, c)).accessToken };
  }
  const list = async (w: P, o: Record<string, unknown> = {}): Promise<number> => {
    const r = await post<WorkMine>(t, '/worker/ads', { token: w.token, body: { typeId, title: 'पंखा लगाना', priceMode: 'FIXED', price: 150, unit: 'JOB', ...o } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    return Math.max(...r.body.data!.ads.map((a) => a.id));
  };
  const book = (c: P, adId: number, o: Record<string, unknown> = {}) => post<DealView>(t, '/deals/book', { token: c.token, body: { adId, date: day(2), time: '09:00', pickup: place, ...o } });
  const act = (no: string, what: string, u: P, body: unknown = {}) => post<DealView>(t, `/deals/${no}/${what}`, { token: u.token, body });
  const seen = async (): Promise<WorkAdCard[]> => (await get<{ items: WorkAdCard[] }>(t, '/work/types/bijli-mistri')).body.data!.items;

  test('WK-01 shown only with papers, "taking work" and the admin’s yes; newest update first; no number, no surname; all off with the switch', async () => {
    const a = await worker();
    const b = await worker([], 'Ramesh Pal');
    const first = await list(a, { about: 'पंखा, बोर्ड, होल्डर — सामान आपका' });
    await list(b);
    assert.deepEqual((await seen()).map((x) => [x.id, x.workerName, x.price]), [[first, 'Santosh', '150.00']], 'Ramesh has no papers yet');
    assert.deepEqual((await get<WorkMine>(t, '/worker/ads', { token: b.token })).body.data!.missing, ['AADHAAR']);
    const second = await list(a, { title: 'घर की वायरिंग', priceMode: 'TALK', price: undefined });
    await t.db('work_ads').where({ id: first }).update({ refreshed_at: '2026-01-01 00:00:00' });
    assert.deepEqual((await seen()).map((x) => x.id), [second, first]);
    await t.db('work_ads').where({ id: second }).update({ refreshed_at: '2026-01-02 00:00:00' });
    await post(t, `/worker/ads/${first}/change`, { token: a.token, body: { do: 'REFRESH' } });
    assert.equal((await seen())[0]!.id, first, 'an update moves it up');
    assert.doesNotMatch(JSON.stringify((await get(t, '/work/types/bijli-mistri')).body), /Vishwakarma|phone|4321/);
    assert.deepEqual((await get<WorkType[]>(t, '/work/types')).body.data!.map((x) => [x.slug, x.people]), [['bijli-mistri', 1], ['dhan-katai', 0]], 'people, not jobs');
    assert.equal((await post(t, `/worker/ads/${first}/change`, { token: b.token, body: { do: 'REMOVE' } })).status, 404, 'not his');
    await post(t, '/worker/available', { token: a.token, body: { on: false } });
    assert.equal((await seen()).length, 0);
    await set('feature_work_booking_enabled', '0');
    assert.equal((await get(t, '/work/types')).status, 404);
    assert.equal((await get(t, '/worker/ads', { token: a.token })).status, 404);
  });

  test('WK-02 what a listing may be: no phone number in any spelling, a price when it is fixed, a real kind; customers cannot list', async () => {
    const w = await worker();
    const c = await customer();
    const bad = (o: Record<string, unknown>) => post(t, '/worker/ads', { token: w.token, body: { typeId, title: 'पंखा लगाना', priceMode: 'FIXED', price: 150, unit: 'JOB', ...o } });
    const digits = `9${'0'.repeat(4)} ${'1'.repeat(5)}`;
    for (const about of [`फ़ोन ${digits}`, `फ़ोन ${digits.replace(/\d/g, (d) => String.fromCharCode(0x966 + Number(d)))}`]) assert.equal((await bad({ about })).status, 422, about);
    assert.equal((await bad({ price: undefined })).status, 422);
    assert.equal((await bad({ price: 60000 })).status, 422);
    assert.equal((await bad({ typeId: 9999 })).status, 422);
    assert.equal((await bad({ workerId: 5 })).status, 400);
    assert.equal((await post(t, '/worker/ads', { token: c.token, body: {} })).status, 403);
  });

  test('WK-03 listed price: the server’s price × quantity, paid first, code only at the end, share after commission; strangers 404', async () => {
    await set('worker_commission_pct', '10');
    const w = await worker();
    const c = await customer();
    const other = await customer();
    const ad = await list(w, { title: 'दिहाड़ी पर बिजली का काम', price: 600, unit: 'DAY' });
    assert.equal((await book(c, ad, { price: 1 })).status, 400, 'a client price is refused');
    const v = (await book(c, ad, { qty: 3 })).body.data!;
    assert.deepEqual([v.status, v.price, v.canPay, v.work!.qty, v.work!.typeHi, v.vehicle, v.drop, v.otp], ['AGREED', '1800.00', true, 3, 'बिजली मिस्त्री', null, null, undefined]);
    const no = v.dealNumber;
    assert.equal((await get(t, `/deals/${no}`, { token: other.token })).status, 404);
    assert.equal((await act(no, 'start', w)).status, 409, 'not before the money');
    const paid = (await act(no, 'pay', c, { payMethod: 'WALLET' })).body.data!;
    assert.match(paid.otp!, /^\d{4}$/);
    assert.equal(await bal(c.id), '3200.00');
    assert.ok(await t.db('notifications').where({ user_id: w.id, type: 'deal.paid', link_url: `/worker/deals/${no}` }).first('id'));
    const his = (await get<DealView>(t, `/deals/${no}`, { token: w.token })).body.data!;
    assert.deepEqual([his.otp, his.earning], [undefined, '1620.00']);
    assert.equal((await act(no, 'start', w)).status, 200, 'he starts without a code');
    assert.equal((await act(no, 'finish', w)).status, 422, 'but does not end without it');
    assert.equal((await act(no, 'finish', w, { otp: paid.otp === '0000' ? '1111' : '0000' })).status, 422);
    assert.equal((await act(no, 'finish', c, { otp: paid.otp })).status, 404);
    const two = await Promise.all([act(no, 'finish', w, { otp: paid.otp }), act(no, 'finish', w, { otp: paid.otp })]);
    assert.deepEqual(two.map((x) => x.status).sort(), [200, 409]);
    assert.equal(await bal(w.id), '1620.00');
    assert.equal((await seen())[0]!.jobsDone, 1);
  });

  test('WK-04 no fixed price: chat, both ways, only then money; the place must be in our villages; a job without a listed price is not bookable', async () => {
    const w = await worker();
    const c = await customer();
    const ad = await list(w, { title: 'घर की बिजली चेक', priceMode: 'TALK', price: undefined });
    assert.equal((await book(c, ad)).status, 409);
    const no = (await post<DealView>(t, '/deals', { token: c.token, body: { adId: ad } })).body.data!.dealNumber;
    const chat = (await post<ChatView>(t, `/chats/deal/${no}`, { token: c.token })).body.data!;
    assert.ok((await post(t, `/chats/${chat.id}/messages`, { token: c.token, body: { body: 'दो कमरे की लाइन बार-बार जाती है, देखने का कितना लेंगे?' } })).status < 300);
    assert.ok(await t.db('notifications').where({ user_id: w.id, type: 'chat.new', link_url: `/worker/deals/${no}` }).first('id'));
    const offer = (o = {}) => ({ price: 300, date: day(1), time: '10:00', pickup: place, ...o });
    assert.equal((await act(no, 'offer', c, offer({ pickup: { lat: 26.85, lng: 80.95, label: 'Lucknow' } }))).status, 422);
    assert.equal((await act(no, 'offer', c, offer())).status, 200);
    assert.equal((await act(no, 'offer', w, offer({ price: 450 }))).status, 200);
    assert.equal((await act(no, 'pay', c, { payMethod: 'WALLET' })).status, 409);
    assert.equal((await act(no, 'accept', c, { version: 2 })).body.data!.price, '450.00');
    assert.equal((await act(no, 'pay', c, { payMethod: 'WALLET' })).body.data!.status, 'PAID');
  });

  test('WK-05 more work on the spot: asked by him, paid or refused by the customer, one at a time; a cancel gives back all of it', async () => {
    await set('worker_commission_pct', '10');
    const w = await worker();
    const c = await customer();
    const ad = await list(w);
    const no = (await book(c, ad)).body.data!.dealNumber;
    assert.equal((await act(no, 'extra', w, { amount: 200, reason: 'तार बदलना पड़ेगा' })).status, 409, 'nothing is paid yet');
    await act(no, 'pay', c, { payMethod: 'WALLET' });
    assert.equal((await act(no, 'extra', c, { amount: 200, reason: 'तार बदलना पड़ेगा' })).status, 404, 'only he asks');
    const x = (await act(no, 'extra', w, { amount: 200, reason: 'तार बदलना पड़ेगा' })).body.data!;
    assert.equal((await act(no, 'extra', w, { amount: 50, reason: 'एक और' })).status, 409);
    assert.equal((await act(no, `extra/${x.extras[0]!.id}/pay`, w, { payMethod: 'WALLET' })).status, 404);
    const both = await Promise.all([1, 2].map(() => act(no, `extra/${x.extras[0]!.id}/pay`, c, { payMethod: 'WALLET' })));
    assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
    assert.equal(await bal(c.id), '4650.00');
    const his = (await get<DealView>(t, `/deals/${no}`, { token: w.token })).body.data!;
    assert.deepEqual([his.earning, his.amountPaid, his.canAskExtra], ['315.00', '350.00', true]);
    const y = (await act(no, 'extra', w, { amount: 90, reason: 'नया होल्डर' })).body.data!.extras[1]!;
    assert.equal((await act(no, `extra/${y.id}/refuse`, c)).body.data!.extras[1]!.status, 'REFUSED');
    assert.equal((await act(no, 'cancel', w, { reason: 'तबीयत ख़राब हो गई' })).status, 200);
    assert.equal(await bal(c.id), '5000.00', 'job and extra, all back');
  });

  test('WK-06 paid online: the extra has its own reference; too late or twice → never lost, never double', async () => {
    const w = await worker();
    const c = await customer('0.00');
    const hooks = (t.app.get(PaymentsService) as unknown as { external: { prefix: string; captured: (ref: string, id: string | null, p: number | null) => Promise<void> }[] }).external;
    const [dl, dx] = ['DL-', 'DX-'].map((p) => hooks.find((h) => h.prefix === p)!.captured) as [(r: string, i: string | null, p: number | null) => Promise<void>, (r: string, i: string | null, p: number | null) => Promise<void>];
    const no = (await book(c, await list(w))).body.data!.dealNumber;
    await dl(no, 'pay_1', 15000);
    await act(no, 'extra', w, { amount: 200, reason: 'तार बदलना पड़ेगा' });
    const ref = String((await t.db('deal_extras').first('ref')).ref);
    assert.equal(ref, `DX-${no.slice(3)}-1`);
    await dx(ref, 'pay_2', 20000);
    await dx(ref, 'pay_2', 20000);
    assert.deepEqual([(await t.db('deals').first('amount_paid')).amount_paid, await bal(c.id)], ['350.00', '0.00']);
    await dx(ref, 'pay_3', 20000);
    assert.equal(await bal(c.id), '200.00', 'a second payment comes back');
  });

  test('WK-07 one man, one place: the same hour cannot be sold twice, whoever pays first', async () => {
    const w = await worker();
    const [a, b] = [await customer(), await customer()];
    const ad = await list(w);
    const x = (await book(a, ad)).body.data!.dealNumber;
    const y = (await book(b, ad, { time: '10:30' })).body.data!.dealNumber;
    const pays = await Promise.all([act(x, 'pay', a, { payMethod: 'WALLET' }), act(y, 'pay', b, { payMethod: 'WALLET' })]);
    assert.deepEqual(pays.map((p) => p.status).sort(), [200, 409]);
    assert.deepEqual([await bal(a.id), await bal(b.id)].sort(), ['4850.00', '5000.00']);
    assert.equal((await book(await customer(), ad, { time: '09:30' })).status, 409);
    assert.equal((await book(await customer(), ad, { time: '14:00' })).status, 201);
  });

  test('WK-08 the admin: silence is reported once and charted, a stuck job is ended, a listing is taken off; permissions hold', async () => {
    const w = await worker();
    const c = await customer();
    const boss = await createStaff(t.db, 'ADMIN', { globalAdmin: true });
    const bt = (await issueToken(t.app, boss)).accessToken;
    const talk = await list(w, { title: 'घर की वायरिंग', priceMode: 'TALK', price: undefined });
    const no = (await post<DealView>(t, '/deals', { token: c.token, body: { adId: talk } })).body.data!.dealNumber;
    await act(no, 'offer', c, { price: 300, date: day(1), time: '10:00', pickup: place });
    await t.db('deals').update({ waiting_since: t.db.raw('NOW() - INTERVAL 40 MINUTE') });
    const svc = t.app.get(DealsService);
    await svc.sweep();
    await svc.sweep();
    assert.equal(await t.db('notifications').where({ user_id: boss.id, type: 'deal.admin' }).count({ n: '*' }).then((r) => Number((r as { n: number }[])[0]!.n)), 1);
    assert.equal((await t.db('escalations').where({ kind: 'WORK_REPLY' }).first()).open_slot, 1);
    await act(no, 'accept', w, { version: 1 });
    assert.equal((await t.db('escalations').where({ kind: 'WORK_REPLY' }).first()).resolution, 'ANSWERED');
    await act(no, 'pay', c, { payMethod: 'WALLET' });
    assert.equal((await post(t, `/admin/deals/${no}/finish`, { token: bt, body: { reason: 'काम हो गया' } })).status, 409, 'it has not started');
    await act(no, 'start', w);
    const guard = await createStaff(t.db, 'SUPERVISOR', { permissions: ['rides.verify'] } as never);
    const gt = (await issueToken(t.app, guard)).accessToken;
    const scoped = await get<{ total: number }>(t, '/admin/deals', { token: gt });
    if (scoped.status === 200 && !(await t.db('role_permissions').where({ role: 'SUPERVISOR', permission_code: 'delivery.assign' }).first())) assert.equal(scoped.body.data!.total, 0, 'rides only');
    assert.equal((await post(t, `/admin/deals/${no}/finish`, { token: bt, body: { reason: 'ग्राहक का फ़ोन बंद, काम देखा' } })).status, 200);
    assert.equal(await bal(w.id), '300.00');
    assert.equal((await post(t, `/admin/work/ads/${talk}/hide`, { token: bt, body: { reason: 'नाम ठीक लिखें' } })).status, 200);
    assert.equal((await seen()).length, 0);
    assert.equal((await get<WorkMine>(t, '/worker/ads', { token: w.token })).body.data!.ads[0]!.hiddenReason, 'नाम ठीक लिखें');
    assert.equal((await post(t, '/admin/work/types', { token: bt, body: { group: 'HOME', name: 'Gas stove repair', nameHi: 'गैस चूल्हा', active: true, sortOrder: 4 } })).status, 201);
    assert.equal((await put(t, `/admin/work/types/${typeId}`, { token: bt, body: { group: 'HOME', name: 'Electrician', nameHi: 'बिजली वाला', active: false, sortOrder: 1 } })).status, 200);
    assert.deepEqual((await get<WorkType[]>(t, '/work/types')).body.data!.map((x) => x.slug), ['gas-stove-repair', 'dhan-katai']);
    assert.equal((await get(t, '/admin/work/workers', { token: w.token })).status, 403);
  });
});
