import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { ChatView, DealView, RideVehicleCard } from '@fb/shared-types';
import { get, post, type TestApp, createTestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { DealsService } from '../../src/modules/deals/deals.service';
import { PaymentsService } from '../../src/modules/payments/payments.service';
import { STORE_CENTER, createCustomer, createStaff, createVillage, issueToken, setSetting } from '../helpers/fixtures';

/** v2 P14d (C192) — a vehicle for later: list → talk → the other side says yes → paid in full → code → share; all back on cancel. */
describe('book a vehicle for later (P14d)', () => {
  let t: TestApp;
  before(async () => {
    t = await createTestApp();
  });
  after(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
    await set('feature_rides_enabled', '1');
    await set('feature_support_chat_enabled', '1');
    await createVillage(t.db);
  });
  const set = (k: string, v: string): Promise<void> => setSetting(t.db, () => t.cache.delPrefix(''), k, v);
  const bal = async (id: number): Promise<string> => String((await t.db('wallets').where({ user_id: id }).first('balance'))?.balance ?? '0.00');
  const day = (n: number): string => new Date(Date.now() + 5.5 * 3600_000 + n * 86_400_000).toISOString().slice(0, 10);
  let seq = 0;
  async function rider(kind = 'BOLERO', papers = ['RC', 'INSURANCE', 'LICENCE', 'PERMIT', 'PAN', 'AADHAAR']): Promise<{ id: number; token: string; vehicleId: number }> {
    const r = await createStaff(t.db, 'DELIVERY_BOY');
    await t.db('staff_profiles').where({ user_id: r.id }).update({ is_available: 0 });
    const [vehicleId] = await t.db('ride_vehicles').insert({ rider_id: r.id, kind, reg_no: `UP72CD${1000 + ++seq}`, model: 'Bolero B6', seats: 7, status: 'APPROVED' });
    for (const k of papers) await t.db('ride_vehicle_docs').insert({ vehicle_id: vehicleId, rider_id: r.id, kind: k, file_path: 'x', file_mime: 'image/jpeg', file_size: 1, status: 'ACCEPTED' });
    return { id: r.id, token: (await issueToken(t.app, r)).accessToken, vehicleId: Number(vehicleId) };
  }
  async function customer(money = '5000.00'): Promise<{ id: number; token: string }> {
    const c = await createCustomer(t.db);
    await t.db('wallets').where({ user_id: c.id }).update({ balance: money });
    return { id: c.id, token: (await issueToken(t.app, c)).accessToken };
  }
  const offer = (o: Record<string, unknown> = {}): Record<string, unknown> => ({
    price: 1800, date: day(2), time: '06:30',
    pickup: { lat: STORE_CENTER.lat, lng: STORE_CENTER.lng, label: 'रामलाल का घर, फतनपुर' }, drop: { lat: 25.4358, lng: 81.8463, label: 'प्रयागराज जंक्शन' }, ...o,
  });
  const act = (no: string, what: string, token: string, body: unknown = {}) => post<DealView>(t, `/deals/${no}/${what}`, { token, body });

  test('DL-01 the list: only vehicles with good papers, off duty too; no number, no phone, first name only; off with the switch', async () => {
    const a = await rider();
    await rider('BIKE', ['RC']);
    await t.db('users').where({ id: a.id }).update({ name: 'Rakesh Kumar Patel' });
    const list = (await get<RideVehicleCard[]>(t, '/ride-later/vehicles')).body.data!;
    assert.deepEqual(list.map((x) => [x.vehicleId, x.kind, x.riderName, x.onDuty, x.trips]), [[a.vehicleId, 'BOLERO', 'Rakesh', false, 0]]);
    assert.doesNotMatch(JSON.stringify(list), /UP72|Patel|phone/i);
    assert.equal((await get<RideVehicleCard[]>(t, '/ride-later/vehicles?kind=BIKE')).body.data!.length, 0);
    await set('ride_later_enabled', '0');
    assert.equal((await get(t, '/ride-later/vehicles')).status, 404);
  });

  test('DL-02 talk → offer → counter-offer → yes to exactly that version → wallet → code → finish → his share; strangers 404', async () => {
    await set('ride_commission_pct', '10');
    const r = await rider();
    const c = await customer();
    const other = await customer();
    const [x, y] = await Promise.all([post<DealView>(t, '/deals', { token: c.token, body: { vehicleId: r.vehicleId } }), post<DealView>(t, '/deals', { token: c.token, body: { vehicleId: r.vehicleId } })]);
    assert.equal(x.status, 201, JSON.stringify(x.body));
    assert.equal(x.body.data!.dealNumber, y.body.data!.dealNumber, 'a double tap is one talk');
    const no = x.body.data!.dealNumber;
    assert.equal((await post(t, '/deals', { token: r.token, body: { vehicleId: r.vehicleId } })).status, 409, 'not his own vehicle');
    for (const [m, p] of [['get', ''], ['post', '/offer'], ['post', '/accept'], ['post', '/pay'], ['post', '/cancel']] as const) {
      const body = p === '/offer' ? offer() : p === '/accept' ? { version: 1 } : p === '/pay' ? { payMethod: 'WALLET' } : {};
      assert.equal((m === 'get' ? await get(t, `/deals/${no}`, { token: other.token }) : await post(t, `/deals/${no}${p}`, { token: other.token, body })).status, 404, `stranger ${p}`);
    }
    // they talk although neither is online
    const chat = (await post<ChatView>(t, `/chats/deal/${no}`, { token: c.token })).body.data!;
    assert.equal(chat.canSend, true);
    assert.equal((await post(t, `/chats/${chat.id}/messages`, { token: c.token, body: { body: 'परसों सुबह प्रयागराज जाना है, कितना लगेगा?' } })).status < 300, true);
    assert.equal((await post(t, `/chats/deal/${no}`, { token: other.token })).status, 404);
    assert.ok(await t.db('notifications').where({ user_id: r.id, type: 'chat.new', link_url: `/delivery/deals/${no}` }).first('id'));

    assert.equal((await act(no, 'pay', c.token, { payMethod: 'WALLET' })).status, 409, 'nothing agreed yet');
    assert.equal((await act(no, 'offer', c.token, offer({ price: 1500 }))).status, 200);
    assert.equal((await act(no, 'accept', c.token, { version: 1 })).status, 409, 'not his own offer');
    assert.equal((await act(no, 'offer', r.token, offer({ price: 1800 }))).status, 200, 'the rider asks for more');
    assert.equal((await act(no, 'accept', r.token, { version: 2 })).status, 409, 'nor the rider his own');
    assert.equal((await act(no, 'accept', c.token, { version: 1 })).status, 409, 'an old screen');
    const ok = (await act(no, 'accept', c.token, { version: 2 })).body.data!;
    assert.deepEqual([ok.status, ok.price, ok.canPay, ok.vehicle!.regNo, ok.otp], ['AGREED', '1800.00', true, null, undefined]);
    assert.equal((await act(no, 'pay', r.token, { payMethod: 'WALLET' })).status, 404, 'only the customer pays');
    const pays = await Promise.all([act(no, 'pay', c.token, { payMethod: 'WALLET' }), act(no, 'pay', c.token, { payMethod: 'WALLET' })]);
    assert.deepEqual(pays.map((p) => p.status).sort(), [200, 409]);
    assert.equal(await bal(c.id), '3200.00', 'paid once');
    const paid = (await get<DealView>(t, `/deals/${no}`, { token: c.token })).body.data!;
    assert.match(paid.vehicle!.regNo!, /^UP72CD/);
    assert.match(paid.otp!, /^\d{4}$/);
    const his = (await get<DealView>(t, `/deals/${no}`, { token: r.token })).body.data!;
    assert.deepEqual([his.side, his.otp, his.earning], ['PROVIDER', undefined, '1620.00']);
    assert.equal((await act(no, 'offer', r.token, offer({ price: 2500 }))).status, 409, 'no new price after the money');
    assert.equal((await act(no, 'finish', r.token)).status, 409);
    assert.equal((await act(no, 'start', r.token, { otp: paid.otp === '0000' ? '1111' : '0000' })).status, 422);
    assert.equal((await act(no, 'start', c.token, { otp: paid.otp })).status, 404, 'the customer cannot start it');
    assert.equal((await act(no, 'start', r.token, { otp: paid.otp })).status, 200);
    assert.equal((await act(no, 'cancel', c.token)).status, 409);
    await Promise.all([act(no, 'finish', r.token), act(no, 'finish', r.token)]);
    assert.equal(await bal(r.id), '1620.00', '10 % commission, credited once');
    assert.equal((await get<ChatView>(t, `/chats/${chat.id}`, { token: c.token })).body.data!.canSend, false, 'the talk is over');
  });

  test('DL-03 what an offer may be: price limit, time ahead, real date, pickup in our villages, drop in India', async () => {
    const r = await rider();
    const c = await customer();
    const no = (await post<DealView>(t, '/deals', { token: c.token, body: { vehicleId: r.vehicleId } })).body.data!.dealNumber;
    const now = new Date(Date.now() + 5.5 * 3600_000).toISOString();
    for (const [o, st] of [[{ price: 25000 }, 422], [{ price: 5 }, 400], [{ price: 99.5 }, 400], [{ date: now.slice(0, 10), time: now.slice(11, 16) }, 422], [{ date: '2027-02-31' }, 422], [{ date: day(90) }, 422], [{ time: '25:00' }, 400], [{ pickup: { lat: 26.85, lng: 80.95, label: 'Lucknow' } }, 422], [{ drop: { lat: 51.5, lng: -0.12, label: 'London' } }, 400]] as const)
      assert.equal((await act(no, 'offer', c.token, offer(o))).status, st, JSON.stringify(o));
  });

  test('DL-04 called off after the money: everything back to the customer; the rider must say why and the admin is told', async () => {
    const r = await rider();
    const c = await customer();
    const boss = await createStaff(t.db, 'ADMIN', { globalAdmin: true });
    const bt = (await issueToken(t.app, boss)).accessToken;
    const booked = async (): Promise<string> => {
      const no = (await post<DealView>(t, '/deals', { token: c.token, body: { vehicleId: r.vehicleId } })).body.data!.dealNumber;
      await act(no, 'offer', c.token, offer());
      await act(no, 'accept', r.token, { version: 1 });
      assert.equal((await act(no, 'pay', c.token, { payMethod: 'WALLET' })).status, 200);
      return no;
    };
    await act(await booked(), 'cancel', c.token);
    assert.equal(await bal(c.id), '5000.00');
    const no = await booked();
    assert.equal((await act(no, 'cancel', r.token)).status, 422, 'why?');
    assert.equal((await act(no, 'cancel', r.token, { reason: 'गाड़ी ख़राब हो गई' })).status, 200);
    assert.equal(await bal(c.id), '5000.00');
    assert.ok(await t.db('notifications').where({ user_id: boss.id, type: 'deal.admin' }).first('id'));
    const third = await booked();
    assert.equal((await post(t, `/admin/deals/${third}/cancel`, { token: c.token, body: { reason: 'xxx' } })).status, 403);
    assert.equal((await post(t, `/admin/deals/${third}/cancel`, { token: bt, body: { reason: 'राइडर नहीं पहुँचा' } })).status, 200);
    assert.equal((await post(t, `/admin/deals/${third}/cancel`, { token: bt, body: { reason: 'राइडर नहीं पहुँचा' } })).status, 409);
    assert.equal(await bal(c.id), '5000.00');
    assert.equal((await get<{ total: number }>(t, '/admin/deals', { token: bt })).body.data!.total, 3);
  });

  test('DL-05 online: exact → booked · price changed meanwhile → all back · the same payment twice counts once', async () => {
    const r = await rider();
    const c = await customer('0.00');
    const pay = t.app.get(PaymentsService) as unknown as { external: { prefix: string; captured: (ref: string, id: string | null, p: number | null) => Promise<void> }[] };
    const hook = pay.external.find((x) => x.prefix === 'DL-')!.captured;
    const no = (await post<DealView>(t, '/deals', { token: c.token, body: { vehicleId: r.vehicleId } })).body.data!.dealNumber;
    await act(no, 'offer', r.token, offer());
    await act(no, 'accept', c.token, { version: 1 });
    await act(no, 'offer', c.token, offer({ price: 1700 }));
    await hook(no, 'cf1', 180000);
    assert.equal(await bal(c.id), '1800.00', 'no agreement at that moment → back');
    await act(no, 'accept', r.token, { version: 2 });
    await hook(no, 'cf2', 170000);
    await hook(no, 'cf2', 170000);
    assert.equal(await bal(c.id), '1800.00');
    assert.equal((await get<DealView>(t, `/deals/${no}`, { token: c.token })).body.data!.status, 'PAID');
  });

  test('DL-06 the clock: reminder once, late alert once, an agreed time that passes unpaid is closed', async () => {
    const r = await rider();
    const c = await customer();
    const boss = await createStaff(t.db, 'ADMIN', { globalAdmin: true });
    const svc = t.app.get(DealsService);
    const no = (await post<DealView>(t, '/deals', { token: c.token, body: { vehicleId: r.vehicleId } })).body.data!.dealNumber;
    await act(no, 'offer', c.token, offer());
    await act(no, 'accept', r.token, { version: 1 });
    await act(no, 'pay', c.token, { payMethod: 'WALLET' });
    assert.equal(await svc.sweep(), 0, 'two days to go');
    await t.db('deals').update({ starts_at: t.db.raw('NOW() + INTERVAL 50 MINUTE') });
    await Promise.all([svc.sweep(), svc.sweep()]);
    const n = async (id: number, type: string): Promise<number> => Number((await t.db('notifications').where({ user_id: id, type }).count({ n: '*' }))[0]!.n);
    assert.deepEqual([await n(r.id, 'deal.soon'), await n(c.id, 'deal.soon'), await n(boss.id, 'deal.admin')], [1, 1, 0]);
    await t.db('deals').update({ starts_at: t.db.raw('NOW() - INTERVAL 20 MINUTE') });
    await svc.sweep();
    await svc.sweep();
    assert.equal(await n(boss.id, 'deal.admin'), 1);
    await t.db('deals').update({ status: 'AGREED' });
    await svc.sweep();
    assert.equal((await t.db('deals').first('status')).status, 'CANCELLED');
  });
});
