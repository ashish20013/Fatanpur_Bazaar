import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import type { CareBookingListItem, CareBookingView, CareCentreCard, CareCentreMine, CareServiceCard, CareSlot, ChatView } from '@fb/shared-types';
import { get, post, put, type TestApp, createTestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { CareBookingsService } from '../../src/modules/care/care-bookings.service';
import { createCustomer, createServiceableAddress, createStaff, createVillage, issueToken, setSetting } from '../helpers/fixtures';

/** v2 P14h (C211–C216) — test centres: papers first, a time slot, paid first, code at the test, report on the phone; late = the admin knows. */
describe('test centres (P14h)', () => {
  let t: TestApp;
  type P = { id: number; token: string };
  type C = P & { addressId: number };
  type S = P & { centreId: number };
  before(async () => {
    t = await createTestApp();
  });
  after(async () => {
    await t.close();
  });
  let villageId = 0;
  beforeEach(async () => {
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
    for (const f of ['labs', 'partner_apply', 'support_chat']) await set(`feature_${f}_enabled`, '1');
    villageId = (await createVillage(t.db)).id;
    await t.db('categories').insert({ vertical: 'SERVICE', item_type: 'SERVICE', feature_key: 'labs', join_role: 'SELLER', name: 'Tests', name_hi: 'जाँच', slug: 'jaanch-kendra' });
  });
  const set = (k: string, v: string): Promise<void> => setSetting(t.db, () => t.cache.delPrefix(''), k, v);
  const bal = async (id: number): Promise<number> => Number((await t.db('wallets').where({ user_id: id }).first('balance'))?.balance ?? 0);
  const day = (n: number): string => new Date(Date.now() + 330 * 60_000 + n * 86_400_000).toISOString().slice(0, 10);
  const sweep = (): Promise<number> => t.app.get(CareBookingsService).sweep();
  const admin = async (): Promise<string> => (await issueToken(t.app, await createStaff(t.db, 'ADMIN', { globalAdmin: true } as never))).accessToken;

  async function customer(money = '3000.00'): Promise<C> {
    const c = await createCustomer(t.db);
    await t.db('wallets').where({ user_id: c.id }).update({ balance: money });
    return { id: c.id, token: (await issueToken(t.app, c)).accessToken, addressId: await createServiceableAddress(t.db, c.id, { villageId }) };
  }
  async function centre(o: Record<string, unknown> = {}, name = 'आरोग्य पैथोलॉजी'): Promise<S> {
    const c = await createCustomer(t.db);
    await t.db('users').where({ id: c.id }).update({ role: 'SELLER' });
    const [centreId] = (await t.db('sellers').insert({ user_id: c.id, name, slug: `lab-${c.id}`, address: 'रानीगंज बाज़ार', commission_pct: '0' })) as [number];
    await t.db('care_centres').insert({ seller_id: centreId, kind: 'DIAGNOSTIC', reg_no: `CMO/${c.id}`, reg_till: day(400), doctor: 'Dr R K Mishra', doctor_reg: 'UP45123', types: 'LAB,XRAY,ULTRASOUND', home_on: 1, home_fee: '50', ride_on: 1, ride_fee: '200', paper_on: 1, paper_fee: '30', ...o });
    return { id: c.id, centreId, token: (await issueToken(t.app, { ...c, role: 'SELLER' as const })).accessToken };
  }
  const cbc = (o: Record<string, unknown> = {}): Record<string, unknown> => ({ type: 'LAB', name: 'CBC (ख़ून की पूरी जाँच)', price: 250, reportHours: 6, rxRequired: false, atHome: true, ...o });
  async function add(s: S, o: Record<string, unknown> = {}): Promise<number> {
    const r = await post<CareCentreMine>(t, '/seller/care/services', { token: s.token, body: cbc(o) });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    return Math.max(...r.body.data!.services.map((i) => i.id));
  }
  const photo = async (path: string, u: P): Promise<Response> => {
    const fd = new FormData();
    fd.append('file', new Blob([new Uint8Array(await sharp({ create: { width: 300, height: 400, channels: 3, background: '#eee' } }).jpeg().toBuffer())], { type: 'image/jpeg' }), 'p.jpg');
    return fetch(`${t.baseUrl}/v1${path}`, { method: 'POST', headers: { authorization: `Bearer ${u.token}` }, body: fd });
  };
  const rx = async (u: P): Promise<number> => ((await (await photo('/care/rx', u)).json()) as { data: { rxId: number } }).data.rxId;
  const patient = { name: 'Savitri Devi', age: 46, sex: 'F' };
  const book = (c: C, s: S, serviceIds: number[], o: Record<string, unknown> = {}) => post<CareBookingView>(t, '/care/bookings', { token: c.token, body: { centreId: s.centreId, serviceIds, how: 'VISIT', date: day(1), time: '10:00', patient, ...o } });
  const act = (no: string, what: string, u: P, body: unknown = {}) => post<CareBookingView>(t, `/care/bookings/${no}/${what}`, { token: u.token, body });
  const desk = (no: string, what: string, u: P, body: unknown = {}) => post<CareBookingView>(t, `/seller/care/bookings/${no}/${what}`, { token: u.token, body });
  const see = async (no: string, u: P): Promise<CareBookingView> => (await get<CareBookingView>(t, `/care/bookings/${no}`, { token: u.token })).body.data!;
  const patch = (no: string, sql: string) => t.db.raw(`UPDATE care_bookings SET ${sql} WHERE booking_no = ?`, [no]);
  async function paid(c: C, s: S, ids: number[], o: Record<string, unknown> = {}): Promise<string> {
    const r = await book(c, s, ids, o);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal((await act(r.body.data!.bookingNo, 'pay', c, { method: 'WALLET' })).body.data!.status, 'BOOKED');
    return r.body.data!.bookingNo;
  }

  test('LAB-01 a centre joins: registration in date, every paper, and the law’s own paper for ultrasound and X-ray; off = 404', async () => {
    const shop = { address: 'Station road', pin: { lat: 25.742, lng: 81.954 }, bank: { holder: 'A B', account: '123456789012', ifsc: 'SBIN0001234' } };
    const apply = { requestedRole: 'SELLER', fullName: 'Ramesh Gupta', businessName: 'Arogya', villageText: 'Raniganj', shop, categorySlug: 'jaanch-kendra' };
    const good = { kind: 'DIAGNOSTIC', regNo: 'CMO/PBH/2024/118', regTill: day(300), doctor: 'Dr R K Mishra', doctorReg: 'UP45123', types: ['LAB', 'ULTRASOUND'] };
    const c = await createCustomer(t.db);
    const token = (await issueToken(t.app, c)).accessToken;
    assert.equal((await post(t, '/partners/applications', { token, body: apply })).status, 400);
    assert.equal((await post(t, '/partners/applications', { token, body: { ...apply, care: { ...good, regTill: day(-1) } } })).status, 422);
    const ok = await post<{ id: number }>(t, '/partners/applications', { token, body: { ...apply, care: good } });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    const a = await admin();
    const yes = () => post(t, `/admin/partners/${ok.body.data!.id}/approve`, { token: a, body: {} });
    const paper = (kind: string) => t.db('kyc_documents').insert({ user_id: c.id, application_id: ok.body.data!.id, kind, doc_no: '1', file_path: 'x', file_mime: 'image/jpeg', file_size: 1, status: 'ACCEPTED' });
    for (const k of ['CLINIC_REG', 'REGISTRATION', 'SHOP_PHOTO', 'PAN', 'AADHAAR']) await paper(k);
    const no = await yes();
    assert.equal(no.status, 422);
    assert.match(JSON.stringify(no.body), /PCPNDT/);
    await paper('PCPNDT');
    await set('care_commission_pct', '5');
    assert.ok((await yes()).status < 300);
    const s = await t.db('sellers').where({ user_id: c.id }).first();
    assert.equal(Number(s.commission_pct), 5);
    assert.deepEqual((await get<CareCentreCard[]>(t, '/care/centres')).body.data!.map((x) => [x.name, x.regNo, x.homeFee]), [['Arogya', 'CMO/PBH/2024/118', null]]);
    const row = { regNo: 'CMO/PBH/2024/118', regTill: day(300), doctor: 'Dr R K Mishra', doctorReg: 'UP45123', types: ['LAB', 'XRAY'], blockedReason: null, homeFee: 40, rideFee: 0, paperFee: 0, ambulanceFee: 0 };
    assert.equal((await put(t, `/admin/care/centres/${s.id}`, { token: a, body: row })).status, 422, 'X-ray needs the AERB paper');
    await paper('AERB');
    assert.equal((await put(t, `/admin/care/centres/${s.id}`, { token: a, body: row })).status, 200);
    assert.equal(Number((await t.db('care_centres').where({ seller_id: s.id }).first()).home_fee), 40, 'the admin may set the charge');
    await t.db('kyc_documents').where({ user_id: c.id, kind: 'AERB' }).update({ status: 'REJECTED' });
    assert.equal((await put(t, `/admin/care/centres/${s.id}`, { token: a, body: { ...row, blockedReason: 'AERB का काग़ज़ दोबारा दें' } })).status, 200, 'a centre can always be stopped');
    assert.equal((await get<CareCentreCard[]>(t, '/care/centres')).body.data!.length, 0);
    await set('feature_labs_enabled', '0');
    for (const p of ['/care/centres', '/care/services', `/care/centres/${s.id}/slots?date=${day(1)}`]) assert.equal((await get(t, p)).status, 404, p);
  });

  test('LAB-02 what may be listed and seen; ultrasound always with a prescription; the sex of a child never', async () => {
    const s = await centre();
    await add(s);
    await add(s, { type: 'ULTRASOUND', name: 'पेट का अल्ट्रासाउंड', price: 800, rxRequired: false, atHome: true });
    const all = async (q = ''): Promise<CareServiceCard[]> => (await get<{ items: CareServiceCard[] }>(t, `/care/services?${q}`)).body.data!.items;
    const usg = (await all('type=ULTRASOUND'))[0]!;
    assert.deepEqual([usg.rxRequired, usg.atHome, usg.centre.name], [true, false, 'आरोग्य पैथोलॉजी']);
    assert.equal((await all('q=%25')).length, 0, 'a wildcard is only a character');
    assert.equal((await post(t, '/seller/care/services', { token: s.token, body: cbc({ type: 'CT', name: 'CT scan' }) })).status, 422, 'no paper for CT');
    assert.equal((await post(t, '/seller/care/services', { token: s.token, body: cbc({ type: 'ULTRASOUND', name: 'Gender test' }) })).status, 422);
    const a = await admin();
    assert.equal((await post(t, `/admin/care/services/${usg.id}/stop`, { token: a, body: { reason: 'दाम जाँचें' } })).status, 200);
    assert.equal((await all()).length, 1);
    await t.db('care_centres').update({ reg_till: day(-1) });
    assert.equal((await all()).length, 0, 'registration over: nothing is shown');
    assert.equal((await post(t, '/seller/care/services', { token: s.token, body: cbc() })).status, 422);
    const plain = await createCustomer(t.db);
    await t.db('users').where({ id: plain.id }).update({ role: 'SELLER' });
    assert.equal((await get(t, '/seller/care/centre', { token: (await issueToken(t.app, { ...plain, role: 'SELLER' as const })).accessToken })).status, 404);
  });

  test('LAB-03 times: steps, capacity, day off, too early; two people cannot both have the last place', async () => {
    const s = await centre({ slot_cap: 1, open_from: '09:00', open_to: '11:00' });
    const id = await add(s);
    const free = async (d = day(1)): Promise<string[]> => (await get<CareSlot[]>(t, `/care/centres/${s.centreId}/slots?date=${d}`)).body.data!.map((x) => x.time);
    assert.deepEqual(await free(), ['09:00', '09:30', '10:00', '10:30']);
    assert.deepEqual([await free(day(-1)), await free(day(9))], [[], []]);
    const [a, b] = [await customer(), await customer()];
    assert.deepEqual((await Promise.all([book(a, s, [id]), book(b, s, [id])])).map((r) => r.status).sort(), [201, 409]);
    assert.deepEqual(await free(), ['09:00', '09:30', '10:30']);
    assert.equal((await book(b, s, [id], { time: '09:10' })).status, 409, 'not one of its times');
    await t.db('care_centres').update({ off_days: String(new Date(`${day(1)}T00:00:00Z`).getUTCDay()) });
    assert.deepEqual(await free(), []);
    await t.db.raw('UPDATE care_bookings SET created_at = NOW() - INTERVAL 16 MINUTE');
    await sweep();
    await t.db('care_centres').update({ off_days: '' });
    assert.equal((await free()).length, 4, 'an unpaid booking gives its place back');
  });

  test('LAB-04 sample at home: charge shown, paid in full, code, report file, the centre earns; strangers 404', async () => {
    const s = await centre();
    await t.db('sellers').where({ id: s.centreId }).update({ commission_pct: '10' });
    const c = await customer();
    const id = await add(s, { prep: 'ख़ाली पेट' });
    assert.equal((await book(c, s, [id], { how: 'HOME' })).status, 400, 'an address is needed');
    const v = (await book(c, s, [id], { how: 'HOME', addressId: c.addressId, wantPaper: true })).body.data!;
    assert.deepEqual([v.itemsTotal, v.tripFee, v.paperFee, v.total, v.status], ['250.00', '50.00', '30.00', '330.00', 'UNPAID']);
    assert.equal((await get(t, `/care/bookings/${v.bookingNo}`, { token: s.token })).status, 404, 'the centre sees it once it is paid');
    await act(v.bookingNo, 'pay', c, { method: 'WALLET' });
    assert.equal(await bal(c.id), 2670);
    const other = await centre({}, 'शिव डायग्नोस्टिक');
    for (const u of [other, await customer()]) assert.equal((await get(t, `/care/bookings/${v.bookingNo}`, { token: u.token })).status, 404);
    assert.equal((await desk(v.bookingNo, 'accept', other)).status, 404);
    assert.equal((await see(v.bookingNo, s)).ship !== null, true);
    assert.equal((await desk(v.bookingNo, 'accept', s)).body.data!.status, 'ACCEPTED');
    assert.equal((await see(v.bookingNo, c)).code, undefined, 'no code before they set out');
    assert.equal((await desk(v.bookingNo, 'go', s)).status, 422, 'a day too early');
    await patch(v.bookingNo, 'slot_at = NOW() + INTERVAL 30 MINUTE');
    assert.equal((await desk(v.bookingNo, 'go', s)).body.data!.status, 'COMING');
    assert.equal((await act(v.bookingNo, 'cancel', c, { reason: 'मन बदल गया' })).status, 409, 'they are on the way');
    const code = (await see(v.bookingNo, c)).code!;
    assert.equal((await see(v.bookingNo, s)).code, undefined, 'the centre never sees the code');
    assert.equal((await desk(v.bookingNo, 'done', s, { code: code === '1111' ? '2222' : '1111' })).status, 422);
    assert.equal((await desk(v.bookingNo, 'done', s, { code })).body.data!.status, 'DONE');
    assert.equal((await desk(v.bookingNo, 'reported', s)).status, 422, 'no file yet');
    assert.equal((await t.db('seller_ledger').where({ seller_id: s.centreId })).length, 0);
    assert.equal((await photo(`/seller/care/bookings/${v.bookingNo}/report`, other)).status, 404);
    assert.equal((await photo(`/seller/care/bookings/${v.bookingNo}/report`, s)).status, 200);
    assert.equal((await desk(v.bookingNo, 'reported', s)).body.data!.status, 'REPORTED');
    const led = await t.db('seller_ledger').where({ seller_id: s.centreId });
    assert.deepEqual(led.map((l: Record<string, unknown>) => [l.ref, String(l.commission), String(l.net)]), [[v.bookingNo, '25.00', '305.00']], 'commission on the test alone');
    const mine = await see(v.bookingNo, c);
    const open = async (u: P, url = mine.reports[0]!.url): Promise<number> => (await fetch(`${t.baseUrl}${url}`, { headers: { authorization: `Bearer ${u.token}` } })).status;
    assert.deepEqual([await open(c), await open(other), await open(s)], [200, 403, 403], 'a link belongs to one person');
    assert.equal(await open(s, (await see(v.bookingNo, s)).reports[0]!.url), 200);
    assert.equal((await desk(v.bookingNo, 'paper', s)).body.data!.paperGiven, true);
    assert.equal((await desk(v.bookingNo, 'paper', s)).status, 409);
    assert.equal((await see(v.bookingNo, s)).ship, null, 'the address goes when the work is over');
  });

  test('LAB-05 ultrasound: prescription, his word about the sex of the child, never at home; brought and dropped by the centre', async () => {
    const s = await centre();
    const c = await customer();
    const id = await add(s, { type: 'ULTRASOUND', name: 'पेट का अल्ट्रासाउंड', price: 800 });
    const o = { how: 'RIDE', addressId: c.addressId };
    assert.match(JSON.stringify((await book(c, s, [id], o)).body), /PRESCRIPTION_REQUIRED/);
    const rxId = await rx(c);
    assert.equal((await book(c, s, [id], { ...o, rxId })).status, 422, 'the word is missing');
    assert.equal((await book(c, s, [id], { ...o, how: 'HOME', rxId, noSexTest: true })).status, 422);
    assert.equal((await book(await customer(), s, [id], { rxId, noSexTest: true })).status, 400, 'somebody else’s prescription');
    const no = await paid(c, s, [id], { ...o, rxId, noSexTest: true });
    const file = async (u: P): Promise<number> => (await fetch(`${t.baseUrl}${(await see(no, u)).rxUrl}`, { headers: { authorization: `Bearer ${u.token}` } })).status;
    assert.equal(await file(s), 200, 'the centre reads the prescription');
    assert.equal((await see(no, c)).total, '1000.00');
    await t.db('care_centres').update({ ride_on: 0 });
    assert.equal((await book(c, s, [id], { ...o, rxId, noSexTest: true, time: '11:00' })).status, 409);
  });

  test('LAB-06 calling it off: all the money back — by him, by the centre, by nobody answering, by the admin even after the test', async () => {
    const s = await centre();
    const c = await customer();
    const id = await add(s);
    const one = await paid(c, s, [id]);
    assert.equal((await act(one, 'cancel', c, { reason: 'आज नहीं आ पाऊँगा' })).body.data!.refunded, '250.00');
    const two = await paid(c, s, [id]);
    await desk(two, 'accept', s);
    assert.equal((await act(two, 'cancel', s, { reason: 'मशीन ख़राब है' })).body.data!.status, 'CANCELLED');
    const three = await paid(c, s, [id]);
    await patch(three, 'slot_at = NOW() - INTERVAL 1 MINUTE');
    await sweep();
    assert.equal((await see(three, c)).status, 'CANCELLED');
    const four = await paid(c, s, [id]);
    await desk(four, 'accept', s);
    await patch(four, 'slot_at = NOW() - INTERVAL 1 HOUR');
    assert.equal((await act(four, 'cancel', c, { reason: 'नहीं गया' })).status, 409, 'his time has passed');
    const a = await admin();
    assert.equal((await post(t, `/admin/care/bookings/${four}/finish`, { token: a, body: { reason: 'कोड नहीं बता पाए' } })).status, 200);
    assert.equal((await see(four, c)).status, 'DONE');
    assert.equal((await post(t, `/admin/care/bookings/${four}/cancel`, { token: a, body: { reason: 'रिपोर्ट नहीं मिली' } })).status, 200);
    assert.equal(await bal(c.id), 3000);
    assert.equal((await t.db('seller_ledger').where({ seller_id: s.centreId })).length, 0);
    assert.equal((await post(t, `/admin/care/bookings/${four}/cancel`, { token: a, body: { reason: 'दोबारा' } })).status, 409, 'never twice');
  });

  test('LAB-07 the clocks: no answer, not set out, report late → admin and chart, each once, and closed by the real step', async () => {
    const s = await centre();
    const c = await customer();
    const id = await add(s);
    const no = await paid(c, s, [id], { how: 'HOME', addressId: c.addressId });
    const esc = async (): Promise<string[]> => ((await t.db('escalations').orderBy('id')) as { kind: string; open_slot: number | null }[]).map((e) => `${e.kind}${e.open_slot ? '' : ':closed'}`);
    await patch(no, 'paid_at = NOW() - INTERVAL 20 MINUTE');
    await sweep();
    await sweep();
    assert.deepEqual(await esc(), ['CARE_ACCEPT']);
    assert.equal((await get<{ items: CareBookingListItem[] }>(t, '/admin/care/bookings?status=LATE', { token: await admin() })).body.data!.items.length, 1);
    await desk(no, 'accept', s);
    await patch(no, 'slot_at = NOW() - INTERVAL 15 MINUTE');
    await sweep();
    await desk(no, 'go', s);
    await desk(no, 'done', s, { code: (await see(no, c)).code });
    await patch(no, 'done_at = NOW() - INTERVAL 7 HOUR');
    await sweep();
    assert.deepEqual(await esc(), ['CARE_ACCEPT:closed', 'CARE_GO:closed', 'CARE_REPORT']);
    await photo(`/seller/care/bookings/${no}/report`, s);
    await desk(no, 'reported', s);
    assert.equal((await esc())[2], 'CARE_REPORT:closed');
  });

  test('LAB-08 the gateway: paid once, a late payment goes to the wallet; chat while it runs; the account closes clean', async () => {
    const s = await centre();
    const c = await customer('0.00');
    const id = await add(s);
    const cap = (no: string, pid: string, p: number): Promise<void> => (t.app.get(CareBookingsService) as unknown as { captured: (a: string, b: string, c: number) => Promise<void> }).captured(no, pid, p);
    const no = (await book(c, s, [id])).body.data!.bookingNo;
    assert.equal((await act(no, 'pay', c, { method: 'WALLET' })).status, 422, 'an empty wallet');
    await cap(no, 'cf_1', 25000);
    await cap(no, 'cf_1', 25000);
    assert.deepEqual([(await see(no, c)).status, await bal(c.id)], ['BOOKED', 0]);
    const chat = await post<ChatView>(t, `/chats/care/${no}`, { token: c.token, body: {} });
    assert.equal(chat.status, 200, JSON.stringify(chat.body));
    assert.equal((await post(t, `/chats/care/${no}`, { token: (await customer()).token, body: {} })).status, 404);
    const late = (await book(c, s, [id], { time: '11:00' })).body.data!.bookingNo;
    await act(late, 'cancel', c, { reason: 'नहीं चाहिए' });
    await cap(late, 'cf_2', 25000);
    assert.equal(await bal(c.id), 250);
    const list = (await get<CareBookingListItem[]>(t, '/seller/care/bookings', { token: s.token })).body.data!;
    assert.deepEqual(list.map((x) => x.bookingNo), [no], 'unpaid ones never reach the centre');
  });
});
