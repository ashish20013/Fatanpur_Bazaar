import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import type { CareBookingListItem, CareBookingView, CareCentreCard, CareCentreMine, CareServiceCard, SellerHome } from '@fb/shared-types';
import { get, post, put, type TestApp, createTestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { CareBookingsService } from '../../src/modules/care/care-bookings.service';
import { createCustomer, createServiceableAddress, createStaff, createVillage, issueToken, setSetting } from '../helpers/fixtures';

/** v2 P14i (C217–C222) — hospitals: papers and departments, a price list, beds by the day, an ambulance for now; late = the admin sends one. */
describe('hospitals (P14i)', () => {
  let t: TestApp;
  type P = { id: number; token: string };
  type C = P & { addressId: number };
  type H = P & { centreId: number };
  before(async () => {
    t = await createTestApp();
  });
  after(async () => {
    await t.close();
  });
  let villageId = 0;
  let depts: number[] = [];
  beforeEach(async () => {
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
    for (const f of ['hospital', 'partner_apply']) await set(`feature_${f}_enabled`, '1');
    villageId = (await createVillage(t.db)).id;
    await t.db('categories').insert({ vertical: 'SERVICE', item_type: 'SERVICE', feature_key: 'hospital', join_role: 'SELLER', name: 'Hospital', name_hi: 'अस्पताल', slug: 'aspatal' });
    await t.db('doctor_depts').delete();
    const [a] = (await t.db('doctor_depts').insert({ slug: 'haddi', name: 'Bones', name_hi: 'हड्डी' })) as [number];
    const [b] = (await t.db('doctor_depts').insert({ slug: 'ghutna', name: 'Knee', name_hi: 'घुटना', parent_id: a })) as [number];
    const [c] = (await t.db('doctor_depts').insert({ slug: 'aankh', name: 'Eyes', name_hi: 'आँख' })) as [number];
    depts = [a, b, c];
  });
  const set = (k: string, v: string): Promise<void> => setSetting(t.db, () => t.cache.delPrefix(''), k, v);
  const bal = async (id: number): Promise<number> => Number((await t.db('wallets').where({ user_id: id }).first('balance'))?.balance ?? 0);
  const day = (n: number): string => new Date(Date.now() + 330 * 60_000 + n * 86_400_000).toISOString().slice(0, 10);
  const sweep = (): Promise<number> => t.app.get(CareBookingsService).sweep();
  const admin = async (): Promise<string> => (await issueToken(t.app, await createStaff(t.db, 'ADMIN', { globalAdmin: true } as never))).accessToken;
  async function customer(money = '20000.00'): Promise<C> {
    const c = await createCustomer(t.db);
    await t.db('wallets').where({ user_id: c.id }).update({ balance: money });
    return { id: c.id, token: (await issueToken(t.app, c)).accessToken, addressId: await createServiceableAddress(t.db, c.id, { villageId }) };
  }
  async function hospital(o: Record<string, unknown> = {}, name = 'माँ शारदा अस्पताल', dept = depts[1]!): Promise<H> {
    const c = await createCustomer(t.db);
    await t.db('users').where({ id: c.id }).update({ role: 'SELLER' });
    const [centreId] = (await t.db('sellers').insert({ user_id: c.id, name, slug: `hos-${c.id}`, address: 'प्रतापगढ़ रोड', commission_pct: '0' })) as [number];
    await t.db('care_centres').insert({ seller_id: centreId, kind: 'HOSPITAL', reg_no: `CMO/${c.id}`, reg_till: day(400), doctor: 'Dr S N Singh', doctor_reg: 'UP22110', types: 'OPD,OPERATION,BED,ICU,LAB', emergency: 1, ambulance_on: 1, ambulance_fee: '800', slot_cap: 5, ...o });
    await t.db('care_centre_depts').insert({ seller_id: centreId, dept_id: dept });
    return { id: c.id, centreId, token: (await issueToken(t.app, { ...c, role: 'SELLER' as const })).accessToken };
  }
  async function add(h: H, o: Record<string, unknown> = {}): Promise<number> {
    const r = await post<CareCentreMine>(t, '/seller/care/services', { token: h.token, body: { type: 'OPD', name: 'हड्डी के डॉक्टर को दिखाना', doctor: 'डॉ. एस एन सिंह', price: 300, reportHours: 0, rxRequired: false, atHome: false, ...o } });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    return Math.max(...r.body.data!.services.map((i) => i.id));
  }
  const patient = { name: 'Ramdular', age: 62, sex: 'M' };
  const book = (c: C, h: H, serviceIds: number[], o: Record<string, unknown> = {}) => post<CareBookingView>(t, '/care/bookings', { token: c.token, body: { centreId: h.centreId, serviceIds, how: 'VISIT', date: day(1), time: '10:00', patient, ...o } });
  const act = (no: string, what: string, u: P, body: unknown = {}) => post<CareBookingView>(t, `/care/bookings/${no}/${what}`, { token: u.token, body });
  const desk = (no: string, what: string, u: P, body: unknown = {}) => post<CareBookingView>(t, `/seller/care/bookings/${no}/${what}`, { token: u.token, body });
  const see = async (no: string, u: P): Promise<CareBookingView> => (await get<CareBookingView>(t, `/care/bookings/${no}`, { token: u.token })).body.data!;
  async function paid(c: C, h: H, ids: number[], o: Record<string, unknown> = {}): Promise<string> {
    const r = await book(c, h, ids, o);
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal((await act(r.body.data!.bookingNo, 'pay', c, { method: 'WALLET' })).body.data!.status, 'BOOKED');
    return r.body.data!.bookingNo;
  }

  test('HS-01 a hospital joins: its own papers, its departments; a lab cannot pose as one; labs and hospitals have a switch each', async () => {
    const shop = { address: 'Pratapgarh road', pin: { lat: 25.742, lng: 81.954 }, bank: { holder: 'A B', account: '123456789012', ifsc: 'SBIN0001234' } };
    const apply = { requestedRole: 'SELLER', fullName: 'Shiv Narayan', businessName: 'Maa Sharda', villageText: 'Raniganj', shop, categorySlug: 'aspatal' };
    const good = { kind: 'HOSPITAL', regNo: 'CMO/PBH/H/77', regTill: day(300), doctor: 'Dr S N Singh', doctorReg: 'UP22110', types: ['OPD', 'ICU', 'BED'], deptIds: [depts[1], depts[2], 999999] };
    const c = await createCustomer(t.db);
    const token = (await issueToken(t.app, c)).accessToken;
    assert.equal((await post(t, '/partners/applications', { token, body: { ...apply, care: { ...good, kind: 'PATHOLOGY' } } })).status, 400);
    const ok = await post<{ id: number }>(t, '/partners/applications', { token, body: { ...apply, care: good } });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    const a = await admin();
    const paper = (kind: string) => t.db('kyc_documents').insert({ user_id: c.id, application_id: ok.body.data!.id, kind, doc_no: '1', file_path: 'x', file_mime: 'image/jpeg', file_size: 1, status: 'ACCEPTED' });
    for (const k of ['CLINIC_REG', 'REGISTRATION', 'SHOP_PHOTO', 'PAN', 'AADHAAR']) await paper(k);
    const yes = () => post(t, `/admin/partners/${ok.body.data!.id}/approve`, { token: a, body: {} });
    assert.match(JSON.stringify((await yes()).body), /FIRE_NOC, BMW/);
    await paper('FIRE_NOC');
    await paper('BMW');
    assert.ok((await yes()).status < 300);
    const list = (await get<CareCentreCard[]>(t, '/care/centres?kind=HOSPITAL')).body.data!;
    assert.deepEqual(list.map((x) => [x.name, x.depts.map((d) => d.id).sort((p, q) => p - q)]), [['Maa Sharda', [depts[1], depts[2]]]]);
    assert.equal((await get(t, '/care/centres')).status, 404, 'labs are off');
    const owner = { id: c.id, token: (await issueToken(t.app, { ...c, role: 'SELLER' as const })).accessToken };
    assert.equal((await get<SellerHome>(t, '/seller/home', { token: owner.token })).body.data!.care, 'HOSPITAL');
    const setup = { isOpen: true, openFrom: '09:00', openTo: '18:00', offDays: [], slotMin: 30, slotCap: 3, homeOn: false, homeFee: 0, rideOn: false, rideFee: 0, paperOn: false, paperFee: 0, ambulanceOn: true, ambulanceFee: 900, emergency: true, about: '20 बेड', deptIds: [depts[2]] };
    assert.equal((await put(t, '/seller/care/centre', { token: owner.token, body: setup })).status, 422, 'the ambulance’s paper first');
    await paper('AMBULANCE');
    assert.equal((await put(t, '/seller/care/centre', { token: owner.token, body: { ...setup, ambulanceFee: 9000 } })).status, 422, 'above the panel’s limit');
    const saved = (await put<CareCentreMine>(t, '/seller/care/centre', { token: owner.token, body: setup })).body.data!;
    assert.deepEqual([saved.ambulanceFee, saved.emergency, saved.depts.map((d) => d.id)], ['900.00', true, [depts[2]]]);
  });

  test('HS-02 found by department (broad finds small), by doctor and by service; its price list; stopped = gone', async () => {
    const h = await hospital();
    await hospital({}, 'नेत्र ज्योति अस्पताल', depts[2]);
    await add(h);
    await add(h, { type: 'BED', name: 'जनरल वार्ड का बेड', doctor: undefined, price: 500, freeNow: 4 });
    const names = async (q: string): Promise<string[]> => (await get<CareCentreCard[]>(t, `/care/centres?kind=HOSPITAL&${q}`)).body.data!.map((x) => x.name);
    assert.deepEqual(await names('dept=haddi'), ['माँ शारदा अस्पताल']);
    assert.deepEqual(await names('dept=aankh'), ['नेत्र ज्योति अस्पताल']);
    assert.deepEqual(await names(`q=${encodeURIComponent('एस एन')}`), ['माँ शारदा अस्पताल']);
    assert.deepEqual(await names('q=%25'), []);
    const items = (await get<{ items: CareServiceCard[] }>(t, `/care/services?kind=HOSPITAL&centre=${h.centreId}`)).body.data!.items;
    assert.deepEqual(items.map((i) => [i.type, i.doctor, i.freeNow]), [['OPD', 'डॉ. एस एन सिंह', null], ['BED', null, 4]]);
    await t.db('care_centres').where({ seller_id: h.centreId }).update({ blocked_reason: 'जाँच' });
    assert.equal((await get(t, `/care/centres/${h.centreId}`)).status, 404);
  });

  test('HS-03 seeing a doctor: a time, paid, the code ends it and pays the hospital; a paper can still be added; an operation needs a prescription', async () => {
    const h = await hospital();
    const c = await customer();
    const no = await paid(c, h, [await add(h)]);
    assert.equal((await see(no, c)).needsReport, false);
    await desk(no, 'accept', h);
    const code = (await see(no, c)).code!;
    const v = (await desk(no, 'done', h, { code })).body.data!;
    assert.deepEqual([v.status, v.reportBy], ['REPORTED', null]);
    assert.equal(Number((await t.db('seller_ledger').where({ seller_id: h.centreId }).first()).net), 300);
    const fd = new FormData();
    fd.append('file', new Blob([new Uint8Array(await sharp({ create: { width: 300, height: 400, channels: 3, background: '#eee' } }).jpeg().toBuffer())], { type: 'image/jpeg' }), 'p.jpg');
    assert.equal((await fetch(`${t.baseUrl}/v1/seller/care/bookings/${no}/report`, { method: 'POST', headers: { authorization: `Bearer ${h.token}` }, body: fd })).status, 200);
    assert.equal((await see(no, c)).reports.length, 1);
    assert.match(JSON.stringify((await book(c, h, [await add(h, { type: 'OPERATION', name: 'पथरी का ऑपरेशन', price: 18000 })])).body), /PRESCRIPTION_REQUIRED/);
    // with a test in it the report is still owed
    const both = await paid(c, h, [await add(h, { type: 'LAB', name: 'CBC', price: 250, doctor: undefined })], { time: '11:00' });
    await desk(both, 'accept', h);
    assert.equal((await desk(both, 'done', h, { code: (await see(both, c)).code })).body.data!.status, 'DONE');
  });

  test('HS-04 beds: by the day, the last one goes to one person, and is free again when called off', async () => {
    const h = await hospital();
    const icu = await add(h, { type: 'ICU', name: 'ICU बेड', doctor: undefined, price: 2500, freeNow: 1 });
    const free = async (): Promise<number> => Number((await t.db('care_services').where({ id: icu }).first()).free_now);
    const [a, b] = [await customer(), await customer()];
    const r = await Promise.all([book(a, h, [icu], { days: 3 }), book(b, h, [icu], { days: 3 })]);
    assert.deepEqual(r.map((x) => x.status).sort(), [201, 409]);
    const v = r.find((x) => x.status === 201)!.body.data!;
    assert.deepEqual([v.total, v.lines[0]!.quantity, await free()], ['7500.00', 3, 0]);
    const who = (await see(v.bookingNo, a)) ? a : b;
    assert.equal((await act(v.bookingNo, 'cancel', who, { reason: 'दूसरी जगह गए' })).status, 200);
    assert.equal(await free(), 1);
  });

  test('HS-05 the ambulance for now: rings, may leave at once; not sent → admin and chart, the admin sends one, the patient is told', async () => {
    const h = await hospital();
    const c = await customer();
    const opd = await add(h);
    const o = { how: 'AMBULANCE', now: true, addressId: c.addressId };
    assert.equal((await book(c, h, [opd], { now: true })).status, 400, 'now is for a vehicle');
    const no = await paid(c, h, [opd], o);
    const v = await see(no, c);
    assert.deepEqual([v.now, v.tripFee, v.total], [true, '800.00', '1100.00']);
    assert.equal((await desk(no, 'go', h)).body.data!.status, 'COMING', 'no extra step in a hurry');
    const two = await paid(await customer(), h, [opd], { ...o, addressId: c.addressId }).catch(() => null);
    assert.equal(two, null, 'somebody else’s address');
    const d = await customer();
    const late = await paid(d, h, [opd], { ...o, addressId: d.addressId });
    await t.db.raw('UPDATE care_bookings SET paid_at = NOW() - INTERVAL 6 MINUTE, slot_at = NOW() - INTERVAL 6 MINUTE WHERE booking_no = ?', [late]);
    await sweep();
    assert.equal((await see(late, d)).status, 'BOOKED', 'not dropped while somebody is waiting for it');
    const kinds = async (): Promise<string[]> => ((await t.db('escalations').orderBy('id')) as { kind: string; open_slot: number | null }[]).map((e) => `${e.kind}${e.open_slot ? '' : ':closed'}`);
    assert.deepEqual(await kinds(), ['CARE_GO']);
    const a = await admin();
    assert.equal((await get<{ items: CareBookingListItem[] }>(t, '/admin/care/bookings?status=LATE', { token: a })).body.data!.items[0]!.bookingNo, late);
    assert.equal((await post(t, `/admin/care/bookings/${late}/send`, { token: a, body: { reason: 'रानीगंज से दूसरी एम्बुलेंस आ रही है' } })).status, 200);
    assert.equal((await see(late, d)).status, 'COMING');
    assert.deepEqual(await kinds(), ['CARE_GO:closed']);
    assert.equal((await t.db('notifications').where({ user_id: d.id, type: 'care.coming' })).length, 1);
    await t.db('care_centres').update({ emergency: 0, open_from: '00:00', open_to: '00:01' });
    assert.equal((await book(d, h, [opd], { ...o, addressId: d.addressId })).status, 409, 'closed now');
    // nobody at all for an hour: the money goes back by itself
    const e = await customer();
    await t.db('care_centres').update({ emergency: 1 });
    const dead = await paid(e, h, [opd], { ...o, addressId: e.addressId });
    await t.db.raw('UPDATE care_bookings SET slot_at = NOW() - INTERVAL 61 MINUTE WHERE booking_no = ?', [dead]);
    await sweep();
    assert.deepEqual([(await see(dead, e)).status, await bal(e.id)], ['CANCELLED', 20000]);
  });
});
