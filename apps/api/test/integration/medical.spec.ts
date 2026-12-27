import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import type { ChatView, MedItemCard, MedOrderListItem, MedOrderView, MedStoreCard, MedStoreMine } from '@fb/shared-types';
import { get, post, put, type TestApp, createTestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { MedOrdersService } from '../../src/modules/medical/med-orders.service';
import { PaymentsService } from '../../src/modules/payments/payments.service';
import { createCustomer, createServiceableAddress, createStaff, createVillage, issueToken, setSetting } from '../helpers/fixtures';

/** v2 P14g (C194, C203–C208) — medical stores: papers first; listed medicines or a prescription for the first store that says yes; paid first; batch and expiry on the bill. */
describe('medical stores (P14g)', () => {
  let t: TestApp;
  type P = { id: number; token: string };
  type C = P & { addressId: number };
  type S = P & { storeId: number };
  before(async () => {
    t = await createTestApp();
  });
  after(async () => {
    await t.close();
  });
  let villageId = 0;
  beforeEach(async () => {
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
    for (const f of ['medstore', 'partner_apply', 'support_chat']) await set(`feature_${f}_enabled`, '1');
    villageId = (await createVillage(t.db)).id;
    await t.db('categories').insert({ vertical: 'SERVICE', item_type: 'SERVICE', feature_key: 'medstore', join_role: 'SELLER', name: 'Medical store', name_hi: 'मेडिकल स्टोर', slug: 'medical-store' });
  });
  const set = (k: string, v: string): Promise<void> => setSetting(t.db, () => t.cache.delPrefix(''), k, v);
  const bal = async (id: number): Promise<number> => Number((await t.db('wallets').where({ user_id: id }).first('balance'))?.balance ?? 0);
  const month = (n: number): string => new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + n, 1)).toISOString().slice(0, 7);
  const sweep = (): Promise<number> => t.app.get(MedOrdersService).sweep();

  async function customer(money = '2000.00'): Promise<C> {
    const c = await createCustomer(t.db);
    await t.db('wallets').where({ user_id: c.id }).update({ balance: money });
    return { id: c.id, token: (await issueToken(t.app, c)).accessToken, addressId: await createServiceableAddress(t.db, c.id, { villageId }) };
  }
  async function store(name = 'जनता मेडिकल', o: Record<string, unknown> = {}): Promise<S> {
    const c = await createCustomer(t.db);
    await t.db('users').where({ id: c.id }).update({ role: 'SELLER' });
    const [storeId] = (await t.db('sellers').insert({ user_id: c.id, name, slug: `med-${c.id}`, address: 'रानीगंज बाज़ार', commission_pct: '0' })) as [number];
    await t.db('med_stores').insert({ seller_id: storeId, licence_no: `UP72/20B/${c.id}`, licence_till: `${month(20)}-01`, pharmacist: 'Dinesh Tiwari', pharmacist_reg: '45871', ...o });
    return { id: c.id, storeId, token: (await issueToken(t.app, { ...c, role: 'SELLER' as const })).accessToken };
  }
  const med = (o: Record<string, unknown> = {}): Record<string, unknown> => ({ name: 'Azithral 500', salt: 'Azithromycin 500mg', company: 'Alembic', form: 'TABLET', pack: '5 गोली', price: 118, stockQty: 10, rxRequired: true, expiry: month(12), consent: true, ...o });
  async function add(s: S, o: Record<string, unknown> = {}): Promise<number> {
    const r = await post<MedStoreMine>(t, '/seller/med/items', { token: s.token, body: med(o) });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    return Math.max(...r.body.data!.items.map((i) => i.id));
  }
  async function rx(c: P): Promise<number> {
    const fd = new FormData();
    fd.append('file', new Blob([new Uint8Array(await sharp({ create: { width: 300, height: 400, channels: 3, background: '#eee' } }).jpeg().toBuffer())], { type: 'image/jpeg' }), 'p.jpg');
    const r = await fetch(`${t.baseUrl}/v1/med/rx`, { method: 'POST', headers: { authorization: `Bearer ${c.token}` }, body: fd });
    return ((await r.json()) as { data: { rxId: number } }).data.rxId;
  }
  const place = (c: C, s: S, itemId: number, quantity = 2, o: Record<string, unknown> = {}) => post<MedOrderView>(t, '/med/orders', { token: c.token, body: { storeId: s.storeId, items: [{ itemId, quantity }], addressId: c.addressId, ...o } });
  const act = (no: string, what: string, u: P, body: unknown = {}) => post<MedOrderView>(t, `/med/orders/${no}/${what}`, { token: u.token, body });
  const shop = (no: string, what: string, u: P, body: unknown = {}) => post<MedOrderView>(t, `/seller/med/orders/${no}/${what}`, { token: u.token, body });
  const see = (no: string, u: P) => get<MedOrderView>(t, `/med/orders/${no}`, { token: u.token });
  const rowOf = (no: string) => t.db('med_orders').where({ med_number: no }).first();
  const file = async (url: string, u: P): Promise<number> => (await fetch(`${t.baseUrl}${url}`, { headers: { authorization: `Bearer ${u.token}` } })).status;
  /** a paid order of one medicine, delivered */
  async function delivered(c: C, s: S, itemId: number, quantity = 2): Promise<MedOrderView> {
    const no = (await place(c, s, itemId, quantity)).body.data!.medNumber;
    assert.equal((await act(no, 'pay', c, { method: 'WALLET' })).body.data!.status, 'PLACED');
    const v = (await shop(no, 'accept', s)).body.data!;
    assert.equal((await shop(no, 'out', s, { consent: true, lines: v.lines.map((l) => ({ id: l.id, batchNo: 'AB-123', expiry: month(10) })) })).status, 200);
    assert.equal((await shop(no, 'deliver', s, { otp: (await see(no, c)).body.data!.otp })).status, 200);
    return (await see(no, c)).body.data!;
  }

  test('MD-01 a store joins: licence in date, every paper accepted before approval, 404 with the switch off; its own commission', async () => {
    const shopKyc = { address: 'Station road', pin: { lat: 25.742, lng: 81.954 }, bank: { holder: 'A B', account: '123456789012', ifsc: 'SBIN0001234' } };
    const apply = { requestedRole: 'SELLER', fullName: 'Ramesh Gupta', businessName: 'Janta Medical', villageText: 'Raniganj', shop: shopKyc, categorySlug: 'medical-store' };
    const good = { licenceNo: 'UP72/20B/1234', licenceTill: `${month(14)}-01`, pharmacist: 'Dinesh Tiwari', pharmacistReg: '45871' };
    const c = await createCustomer(t.db);
    const token = (await issueToken(t.app, c)).accessToken;
    assert.equal((await post(t, '/partners/applications', { token, body: apply })).status, 400, 'a medical store must give its licence');
    assert.equal((await post(t, '/partners/applications', { token, body: { ...apply, med: { ...good, licenceTill: `${month(-1)}-01` } } })).status, 422, 'a licence that ran out');
    const ok = await post<{ id: number }>(t, '/partners/applications', { token, body: { ...apply, med: good } });
    assert.equal(ok.status, 201, JSON.stringify(ok.body));
    const admin = (await issueToken(t.app, await createStaff(t.db, 'ADMIN', { globalAdmin: true } as never))).accessToken;
    const yes = () => post(t, `/admin/partners/${ok.body.data!.id}/approve`, { token: admin, body: {} });
    const no = await yes();
    assert.equal(no.status, 422);
    assert.match(JSON.stringify(no.body), /DRUG_LICENCE/);
    for (const kind of ['DRUG_LICENCE', 'PHARMACIST', 'SHOP_PHOTO', 'PAN', 'AADHAAR']) await t.db('kyc_documents').insert({ user_id: c.id, application_id: ok.body.data!.id, kind, doc_no: '1', file_path: 'x', file_mime: 'image/jpeg', file_size: 1, status: 'ACCEPTED' });
    await set('med_commission_pct', '4');
    assert.ok((await yes()).status < 300);
    const s = await t.db('sellers').where({ user_id: c.id }).first();
    assert.equal(Number(s.commission_pct), 4);
    assert.equal((await t.db('med_stores').where({ seller_id: s.id }).first()).licence_no, 'UP72/20B/1234');
    assert.deepEqual((await get<MedStoreCard[]>(t, '/med/stores')).body.data!.map((x) => [x.name, x.licenceNo]), [['Janta Medical', 'UP72/20B/1234']]);
    await set('feature_medstore_enabled', '0');
    assert.equal((await get(t, '/med/stores')).status, 404);
    assert.equal((await get(t, '/med/items')).status, 404);
  });

  test('MD-02 what is shown: in date, from a running store; without-prescription medicines wait for the admin; banned salts never', async () => {
    const s = await store();
    await add(s);
    const cream = await add(s, { name: 'Boroline', salt: 'Boric acid, zinc oxide', company: 'GD', form: 'CREAM', pack: '20 ग्राम', price: 45, rxRequired: false });
    const seen = async (q = ''): Promise<string[]> => (await get<{ items: MedItemCard[] }>(t, `/med/items?q=${encodeURIComponent(q)}`)).body.data!.items.map((i) => i.name);
    assert.deepEqual(await seen(), ['Azithral 500'], 'the cream waits for a person to look at it');
    const admin = (await issueToken(t.app, await createStaff(t.db, 'ADMIN', { globalAdmin: true } as never))).accessToken;
    assert.equal((await post(t, `/admin/med/items/${cream}/decide`, { token: admin, body: { ok: true, reason: null } })).status, 200);
    assert.deepEqual(await seen(), ['Azithral 500', 'Boroline']);
    assert.deepEqual(await seen('zinc'), ['Boroline'], 'found by salt');
    assert.deepEqual(await seen('%'), [], 'a wildcard is only a character');
    // price change keeps it, another salt sends it back to the admin
    await put(t, `/seller/med/items/${cream}`, { token: s.token, body: med({ name: 'Boroline', salt: 'Boric acid, zinc oxide', company: 'GD', form: 'CREAM', pack: '20 ग्राम', price: 47, rxRequired: false }) });
    assert.equal((await seen()).length, 2);
    await put(t, `/seller/med/items/${cream}`, { token: s.token, body: med({ name: 'Boroline', salt: 'Steroid', price: 47, rxRequired: false }) });
    assert.deepEqual(await seen(), ['Azithral 500']);
    assert.equal((await post(t, '/seller/med/items', { token: s.token, body: med({ name: 'Cough syrup', salt: 'Codeine phosphate' }) })).status, 422);
    assert.equal((await post(t, '/seller/med/items', { token: s.token, body: med({ expiry: month(0) }) })).status, 422, 'about to expire');
    assert.equal((await post(t, '/seller/med/items', { token: s.token, body: med({ consent: false }) })).status, 400, 'the store gives its word');
    await t.db('med_stores').update({ licence_till: `${month(-1)}-01` });
    assert.deepEqual(await seen(), [], 'licence over: nothing is shown');
    assert.equal((await get<MedStoreMine>(t, '/seller/med/store', { token: s.token })).body.data!.stopped !== null, true);
    assert.equal((await post(t, '/seller/med/items', { token: s.token, body: med() })).status, 422);
    const plain = await createCustomer(t.db);
    await t.db('users').where({ id: plain.id }).update({ role: 'SELLER' });
    assert.equal((await get(t, '/seller/med/store', { token: (await issueToken(t.app, { ...plain, role: 'SELLER' as const })).accessToken })).status, 404, 'an ordinary shop has no medicine panel');
  });

  test('MD-03 from the list: prescription first, paid in full, store reads it, batch + expiry, code, bill, store’s money; strangers 404', async () => {
    const s = await store();
    await t.db('sellers').where({ id: s.storeId }).update({ commission_pct: '10' });
    const other = await store('शिव मेडिकल');
    const c = await customer();
    const item = await add(s);
    const none = await place(c, s, item);
    assert.equal(none.status, 422);
    assert.match(JSON.stringify(none.body), /PRESCRIPTION_REQUIRED/);
    assert.equal(Number((await t.db('med_items').where({ id: item }).first()).stock_qty), 10, 'a refused order holds nothing');
    const rxId = await rx(c);
    const v = (await place(c, s, item, 2, { rxId })).body.data!;
    assert.deepEqual([v.status, v.total, v.deliveryFee], ['UNPAID', '256.00', '20.00']);
    assert.equal(Number((await t.db('med_items').where({ id: item }).first()).stock_qty), 8);
    assert.equal((await place(c, s, item, 1, { rxId })).status, 409, 'one prescription, one order');
    assert.equal((await get<MedOrderListItem[]>(t, '/seller/med/orders', { token: s.token })).body.data!.length, 0, 'the store sees it only once it is paid');
    assert.equal((await act(v.medNumber, 'pay', c, { method: 'WALLET' })).body.data!.status, 'PLACED');
    assert.equal(await bal(c.id), 1744);
    assert.equal((await see(v.medNumber, other)).status, 404);
    assert.equal((await see(v.medNumber, await customer())).status, 404);
    const mine = (await see(v.medNumber, s)).body.data!;
    assert.equal(mine.side, 'STORE');
    assert.equal(mine.otp, undefined, 'the store never sees the code');
    assert.doesNotMatch(JSON.stringify(mine), /phone|\b[6-9]\d{9}\b/);
    assert.equal(await file(mine.rxUrl!, s), 200);
    assert.equal(await file(mine.rxUrl!, other), 403, 'the link is this store’s only');
    assert.equal((await shop(v.medNumber, 'accept', other, { rxSeen: true })).status, 404);
    assert.equal((await shop(v.medNumber, 'accept', s, {})).status, 422, 'the prescription must be read');
    assert.equal((await shop(v.medNumber, 'accept', s, { rxSeen: true })).body.data!.status, 'ACCEPTED');
    const line = v.lines[0]!.id;
    assert.equal((await shop(v.medNumber, 'out', s, { consent: true, lines: [{ id: line, batchNo: 'AZ-77', expiry: month(0) }] })).status, 422, 'about to expire');
    assert.equal((await shop(v.medNumber, 'out', s, { consent: true, lines: [{ id: 999999, batchNo: 'AZ-77', expiry: month(9) }] })).status, 422, 'every line needs its batch');
    assert.equal((await shop(v.medNumber, 'out', s, { lines: [{ id: line, batchNo: 'AZ-77', expiry: month(9) }] })).status, 400, 'and the store’s word');
    assert.equal((await shop(v.medNumber, 'out', s, { consent: true, lines: [{ id: line, batchNo: 'az-77', expiry: month(9) }] })).body.data!.status, 'OUT');
    assert.equal((await act(v.medNumber, 'cancel', c, { reason: 'मन बदल गया' })).status, 409, 'already on its way');
    const otp = (await see(v.medNumber, c)).body.data!.otp!;
    assert.equal((await shop(v.medNumber, 'deliver', s, { otp: otp === '1111' ? '2222' : '1111' })).status, 422);
    assert.equal((await shop(v.medNumber, 'deliver', s, { otp })).body.data!.status, 'DELIVERED');
    const bill = (await see(v.medNumber, c)).body.data!;
    assert.deepEqual([bill.lines[0]!.batchNo, bill.lines[0]!.expiry, bill.store!.name, bill.store!.licenceNo.startsWith('UP72/20B/')], ['AZ-77', month(9), 'जनता मेडिकल', true]);
    const l = await t.db('seller_ledger').where({ ref: v.medNumber }).first();
    assert.deepEqual([Number(l.gross), Number(l.commission), Number(l.net)], [256, 23.6, 232.4], '10% of the goods only; the whole delivery charge is the store’s');
    assert.match(JSON.stringify((await get(t, '/seller/money', { token: s.token })).body), new RegExp(v.medNumber));
  });

  test('MD-04 calling it off gives everything back and the stock too; last piece to one of two; closed store; unpaid ones are closed', async () => {
    const s = await store();
    const [a, b] = [await customer(), await customer()];
    const item = await add(s, { stockQty: 1 });
    const [r1, r2] = [await rx(a), await rx(b)];
    const got = await Promise.all([place(a, s, item, 1, { rxId: r1 }), place(b, s, item, 1, { rxId: r2 })]);
    assert.deepEqual(got.map((x) => x.status).sort(), [201, 409], 'the last piece goes to one');
    const w = got[0]!.status === 201 ? a : b;
    const no = got.find((x) => x.status === 201)!.body.data!.medNumber;
    await act(no, 'pay', w, { method: 'WALLET' });
    assert.equal((await act(no, 'cancel', s, { reason: 'पत्ती टूटी निकली' })).body.data!.status, 'CANCELLED');
    assert.equal(await bal(w.id), 2000, 'every rupee back');
    assert.equal(Number((await t.db('med_items').where({ id: item }).first()).stock_qty), 1);
    assert.equal((await act(no, 'pay', w, { method: 'WALLET' })).status, 409);
    // the same prescription may be used again after a cancelled order
    const again = (await place(w, s, item, 1, { rxId: w === a ? r1 : r2 })).body.data!.medNumber;
    await t.db('med_orders').where({ med_number: again }).update({ stage_at: t.db.raw('NOW() - INTERVAL 31 MINUTE') });
    await sweep();
    assert.equal((await rowOf(again)).status, 'CANCELLED');
    assert.equal(Number((await t.db('med_items').where({ id: item }).first()).stock_qty), 1);
    await put(t, '/seller/med/store', { token: s.token, body: { isOpen: false, deliveryFee: 20, deliveryMin: 60 } });
    assert.equal((await place(a, s, item, 1, { rxId: await rx(a) })).status, 409, 'closed');
    assert.equal((await put(t, '/seller/med/store', { token: s.token, body: { isOpen: true, deliveryFee: 500, deliveryMin: 60 } })).status, 422, 'above the panel’s limit');
  });

  test('MD-05 a prescription: every open store may read it, no name or house; first yes wins; bill → paid → on; nobody else sees it after', async () => {
    const [s1, s2, off] = [await store('जनता मेडिकल'), await store('शिव मेडिकल'), await store('बंद लाइसेंस', { licence_till: `${month(-1)}-01` })];
    const c = await customer();
    assert.equal((await post(t, '/med/parchi', { token: c.token, body: { rxId: await rx(c), addressId: c.addressId } })).status, 400, 'he must know the stores will see it');
    const v = (await post<MedOrderView>(t, '/med/parchi', { token: c.token, body: { rxId: await rx(c), addressId: c.addressId, note: '5 दिन की', consent: true } })).body.data!;
    assert.equal(v.status, 'OPEN');
    const rung = (await t.db('notifications').where({ type: 'med.parchi' }).pluck('user_id')).map(Number).sort();
    assert.deepEqual(rung, [s1.id, s2.id].sort());
    const l = (await get<MedOrderListItem[]>(t, '/seller/med/orders', { token: s2.token })).body.data!;
    assert.deepEqual([l[0]!.medNumber, l[0]!.customerName], [v.medNumber, null]);
    const open = (await see(v.medNumber, s2)).body.data!;
    assert.equal(open.ship, null);
    assert.equal(await file(open.rxUrl!, s2), 200);
    assert.equal((await see(v.medNumber, off)).status, 404, 'a store without a running licence sees nothing');
    const race = await Promise.all([shop(v.medNumber, 'take', s1), shop(v.medNumber, 'take', s2)]);
    assert.deepEqual(race.map((r) => r.status).sort(), [200, 409]);
    const [win, lose] = race[0]!.status === 200 ? [s1, s2] : [s2, s1];
    assert.equal((await see(v.medNumber, lose)).status, 404);
    assert.equal(await file(open.rxUrl!, s2), win === s2 ? 200 : 403, 'an old link stops working for the store that did not get it');
    const lines = [{ name: 'Pan 40', company: 'Alkem', pack: '15 गोली', quantity: 1, price: 155.5 }, { name: 'ORS', pack: '1 पैकेट', quantity: 4, price: 21 }];
    assert.equal((await shop(v.medNumber, 'bill', lose, { lines })).status, 404);
    assert.equal((await shop(v.medNumber, 'bill', win, { lines: [{ name: 'Tramadol 50', pack: '10', quantity: 1, price: 50 }] })).status, 422);
    const b = (await shop(v.medNumber, 'bill', win, { lines })).body.data!;
    assert.deepEqual([b.status, b.total], ['UNPAID', '259.50']);
    assert.equal((await see(v.medNumber, win)).body.data!.ship, null, 'the house only after it is paid');
    assert.equal((await act(v.medNumber, 'pay', c, { method: 'WALLET' })).body.data!.status, 'ACCEPTED');
    assert.equal((await see(v.medNumber, win)).body.data!.ship !== null, true);
    assert.equal((await shop(v.medNumber, 'bill', win, { lines })).status, 409, 'a paid bill never changes');
    const chat = await post<ChatView>(t, `/chats/med/${v.medNumber}`, { token: c.token, body: {} });
    assert.equal(chat.status, 200, JSON.stringify(chat.body));
    assert.equal((await post(t, `/chats/med/${v.medNumber}`, { token: lose.token, body: {} })).status, 404);
    assert.equal((await get<{ items: unknown[] }>(t, '/admin/prescriptions', { token: (await issueToken(t.app, await createStaff(t.db, 'ADMIN', { globalAdmin: true } as never))).accessToken })).body.data instanceof Array, true);
    assert.deepEqual((await get<unknown[]>(t, '/prescriptions', { token: c.token })).body.data, [], 'not in the shop’s own prescription list');
  });

  test('MD-06 the clock: ring again, admin + escalation, a store that takes and forgets loses it, nobody has it → closed', async () => {
    const [s1, s2] = [await store('जनता मेडिकल'), await store('शिव मेडिकल')];
    const admin = await createStaff(t.db, 'ADMIN', { globalAdmin: true } as never);
    const c = await customer();
    const no = (await post<MedOrderView>(t, '/med/parchi', { token: c.token, body: { rxId: await rx(c), addressId: c.addressId, consent: true } })).body.data!.medNumber;
    const back = (m: number): Promise<number> => t.db('med_orders').where({ med_number: no }).update({ stage_at: t.db.raw('NOW() - INTERVAL ? MINUTE', [m]) });
    await back(4);
    await sweep();
    await sweep();
    assert.equal((await t.db('notifications').where({ type: 'med.parchi', user_id: s1.id })).length, 2, 'rung again once');
    await back(11);
    await sweep();
    assert.equal((await t.db('notifications').where({ type: 'med.admin', user_id: admin.id })).length, 1);
    assert.equal((await t.db('escalations').where({ kind: 'MED_STORE', open_slot: 1 })).length, 1);
    assert.equal((await shop(no, 'take', s1)).status, 200);
    assert.equal((await t.db('escalations').where({ kind: 'MED_STORE', open_slot: 1 })).length, 0);
    await back(21);
    await sweep();
    assert.equal((await rowOf(no)).status, 'OPEN');
    assert.equal((await get<MedOrderListItem[]>(t, '/seller/med/orders', { token: s1.token })).body.data!.length, 0, 'it is not offered to him again');
    assert.equal((await shop(no, 'pass', s2)).status, 200);
    assert.equal((await get<MedOrderListItem[]>(t, '/seller/med/orders', { token: s2.token })).body.data!.length, 0);
    await t.db('med_orders').where({ med_number: no }).update({ created_at: t.db.raw('NOW() - INTERVAL 25 HOUR') });
    await sweep();
    assert.equal((await rowOf(no)).status, 'CANCELLED');
    // a licence that is ending tells the store and the admin, once
    await t.db('med_stores').where({ seller_id: s1.storeId }).update({ licence_till: t.db.raw('CURDATE() + INTERVAL 10 DAY') });
    await sweep();
    await sweep();
    assert.equal((await t.db('notifications').where({ type: 'med.licence', user_id: s1.id })).length, 1);
  });

  test('MD-07 return and replace: the first is free, from the second the trip is paid; store’s book follows; time over; admin overrules', async () => {
    const s = await store();
    const other = await store('शिव मेडिकल');
    const c = await customer();
    const item = await add(s, { name: 'Crocin', salt: 'Paracetamol 650', price: 30, stockQty: 50 });
    await t.db('med_items').update({ rx_required: 0 });
    const v = await delivered(c, s, item, 3); // 90 + 20
    assert.equal(await bal(c.id), 1890);
    assert.equal(v.returnFee, '0.00');
    const ask = (no: string, id: number, quantity: number, o: Record<string, unknown> = {}) => act(no, 'return', c, { kind: 'RETURN', reason: 'WRONG', items: [{ id, quantity }], ...o });
    const line = v.lines[0]!.id;
    assert.equal((await ask(v.medNumber, line, 4)).status, 400, 'more than he bought');
    const r1 = (await ask(v.medNumber, line, 1)).body.data!.returns[0]!;
    assert.deepEqual([r1.fee, r1.amount], ['0.00', '30.00']);
    assert.equal((await ask(v.medNumber, line, 1)).status, 409, 'one at a time');
    const ret = (id: number, what: string, u: P, body: unknown) => post(t, `/seller/med/returns/${id}/${what}`, { token: u.token, body });
    assert.equal((await ret(r1.id, 'decide', other, { ok: true })).status, 404);
    assert.equal((await ret(r1.id, 'done', s, {})).status, 409, 'first yes, then done');
    assert.equal((await ret(r1.id, 'decide', s, { ok: true })).status, 200);
    assert.equal((await ret(r1.id, 'done', s, {})).status, 200);
    assert.equal(await bal(c.id), 1920);
    assert.equal((await ret(r1.id, 'done', s, {})).status, 409, 'paid back once');
    assert.equal(await bal(c.id), 1920);
    const due = async (): Promise<number> => Number((await t.db('seller_ledger').where({ seller_id: s.storeId }).sum({ v: 'net' }).first())!.v);
    assert.equal(await due(), 80, '110 − 30');
    assert.equal((await ask(v.medNumber, line, 3)).status, 400, 'one is already back');
    // second: he pays the trip, now, because a replacement gives no money back
    const r2 = (await ask(v.medNumber, line, 1, { kind: 'REPLACE', reason: 'DAMAGED' })).body.data!.returns[1]!;
    assert.equal(r2.fee, '20.00');
    assert.equal(await bal(c.id), 1900);
    assert.equal((await ret(r2.id, 'decide', s, { ok: false })).status, 400, 'a no needs its reason');
    await ret(r2.id, 'decide', s, { ok: false, note: 'पत्ती ठीक थी' });
    assert.equal(await bal(c.id), 1920, 'refused → the charge comes back');
    const admin = (await issueToken(t.app, await createStaff(t.db, 'ADMIN', { globalAdmin: true } as never))).accessToken;
    assert.equal((await post(t, `/admin/med/returns/${r2.id}/decide`, { token: admin, body: { ok: true, waive: true, note: 'दुकान की गलती' } })).status, 200);
    assert.equal(await bal(c.id), 1920, 'the store’s mistake: no charge');
    assert.equal((await ret(r2.id, 'done', s, {})).status, 422, 'the new pack has a batch too');
    assert.equal((await ret(r2.id, 'done', s, { lines: [{ id: line, batchNo: 'CD-9', expiry: month(8) }] })).status, 200);
    assert.equal((await see(v.medNumber, c)).body.data!.lines[0]!.batchNo, 'AB-123, CD-9');
    // third, as money back: the trip comes out of the refund and goes to the store
    const r3 = (await ask(v.medNumber, line, 1, { reason: 'NOT_NEEDED' })).body.data!.returns[2]!;
    await ret(r3.id, 'decide', s, { ok: true });
    await ret(r3.id, 'done', s, {});
    assert.equal(await bal(c.id), 1930, '30 − 20');
    assert.equal(await due(), 70, '80 − 30 + 20');
    await t.db('med_orders').where({ med_number: v.medNumber }).update({ delivered_at: t.db.raw('NOW() - INTERVAL 25 HOUR') });
    assert.equal((await ask(v.medNumber, line, 1)).status, 409, 'too late');
  });

  test('MD-08 online money: exact bill → on; twice told → once; a closed order or too little → the wallet, whole', async () => {
    const s = await store();
    const c = await customer('0.00');
    const item = await add(s, { price: 100 });
    await t.db('med_items').update({ rx_required: 0 });
    const hook = (t.app.get(PaymentsService) as unknown as { external: { prefix: string; captured: (ref: string, id: string | null, p: number | null) => Promise<void> }[] }).external.find((h) => h.prefix === 'MD-')!.captured;
    const a = (await place(c, s, item, 1)).body.data!.medNumber;
    await hook(a, 'cf1', 12000);
    await hook(a, 'cf1', 12000);
    assert.equal((await rowOf(a)).status, 'PLACED');
    assert.equal(await bal(c.id), 0);
    const b = (await place(c, s, item, 1)).body.data!.medNumber;
    await hook(b, 'cf2', 5000);
    assert.equal((await rowOf(b)).status, 'UNPAID');
    assert.equal(await bal(c.id), 50);
    await act(b, 'cancel', c, { reason: 'नहीं चाहिए' });
    await hook(b, 'cf3', 12000);
    assert.equal((await rowOf(b)).status, 'CANCELLED');
    assert.equal(await bal(c.id), 170);
  });
});
