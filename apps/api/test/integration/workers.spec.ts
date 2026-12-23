import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { get, post, put, type TestApp, createTestApp, idemKey } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCategory, createCustomer, createProduct, createServiceableAddress, createStaff, issueToken, setSetting } from '../helpers/fixtures';
import { WorkersService } from '../../src/modules/workers/workers.service';
import { EscalationsService } from '../../src/modules/escalations/escalations.service';

type Offer = { orderNumber: string; earning: string };

/** v2 P9c-2 (C156, A49) — worker booking: prepaid, offered by skill, one worker takes it, completion code, share to wallet. */
describe('worker booking (P9c-2)', () => {
  let t: TestApp;
  before(async () => {
    t = await createTestApp();
  });
  after(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
  });

  async function world() {
    const cat = await createCategory(t.db, { itemType: 'SERVICE', vertical: 'SERVICE', name: 'Mazdoor' });
    await t.db('categories').where({ id: cat.id }).update({ worker_booking: 1 });
    const other = await createCategory(t.db, { itemType: 'SERVICE', vertical: 'SERVICE', name: 'Plumber' });
    await t.db('categories').where({ id: other.id }).update({ worker_booking: 1 });
    const svc = await createProduct(t.db, cat.id, { itemType: 'SERVICE', name: 'Mazdoor 1 din', price: '500.00', visitingCharge: '0.00' });
    const customer = await createCustomer(t.db);
    await t.db('wallets').where({ user_id: customer.id }).update({ balance: '2000.00' });
    const addressId = await createServiceableAddress(t.db, customer.id);
    const ct = (await issueToken(t.app, customer)).accessToken;
    const w1 = await createStaff(t.db, 'WORKER' as never, { name: 'Ramesh' });
    const w2 = await createStaff(t.db, 'WORKER' as never, { name: 'Suresh' });
    const w3 = await createStaff(t.db, 'WORKER' as never, { name: 'Plumber Pappu' });
    const tok = async (u: { id: number }) => (await issueToken(t.app, u as never)).accessToken;
    const [t1, t2, t3] = [await tok(w1), await tok(w2), await tok(w3)];
    for (const [tk, c] of [[t1, cat.id], [t2, cat.id], [t3, other.id]] as const) {
      assert.equal((await put(t, '/worker/skills', { token: tk, body: { categoryIds: [c] } })).status, 200);
      assert.equal((await post(t, '/worker/available', { token: tk, body: { on: true } })).status, 200);
    }
    const book = (pm: string) =>
      post<{ orderNumber: string }>(t, '/orders', { token: ct, idempotencyKey: idemKey(), body: { addressId, items: [{ productId: svc.id, quantity: 1 }], paymentMethod: pm, useWallet: true, orderType: 'SERVICE', slot: { date: '2027-01-15', start: '10:00' } } });
    return { cat, svc, customer, ct, w1, w2, w3, t1, t2, t3, book };
  }

  test('WRK-01 COD refused; wallet-paid booking → offered to skilled workers → one takes it → start → completion code → share to wallet', async () => {
    const w = await world();
    await setSetting(t.db, () => t.cache.delPrefix(''), 'worker_commission_pct', '10');
    const cod = await w.book('COD');
    assert.equal(cod.status, 422, 'worker bookings are paid first');
    const b = await w.book('UPI');
    assert.equal(b.status, 201, JSON.stringify(b.body));
    const no = b.body.data!.orderNumber;
    let o = await t.db('orders').where({ order_number: no }).first('id', 'status', 'payment_status');
    assert.equal(o.payment_status, 'PAID');
    assert.equal(o.status, 'SCHEDULED');
    for (let i = 0; i < 20 && !(await t.db('notifications').where({ user_id: w.w1.id, type: 'worker.offer' }).first('id')); i++) await new Promise((r) => setTimeout(r, 50));
    assert.ok(await t.db('notifications').where({ user_id: w.w1.id, type: 'worker.offer' }).first('id'), 'skilled worker rung');
    assert.equal(await t.db('notifications').where({ user_id: w.w3.id, type: 'worker.offer' }).first('id'), undefined, 'other skill not rung');

    const offers = (await get<Offer[]>(t, '/worker/offers', { token: w.t1 })).body.data!;
    assert.deepEqual(offers.map((x) => x.orderNumber), [no]);
    assert.equal(offers[0]!.earning, '450.00', '500 − 10%');
    assert.equal(((await get<Offer[]>(t, '/worker/offers', { token: w.t3 })).body.data ?? []).length, 0);
    assert.equal((await post(t, `/worker/offers/${no}/accept`, { token: w.t3 })).status, 404, 'no skill → not found');

    const [a1, a2] = await Promise.all([post(t, `/worker/offers/${no}/accept`, { token: w.t1 }), post(t, `/worker/offers/${no}/accept`, { token: w.t2 })]);
    assert.deepEqual([a1.status, a2.status].sort(), [200, 409], 'exactly one wins');
    const winTok = a1.status === 200 ? w.t1 : w.t2;
    const winner = a1.status === 200 ? w.w1 : w.w2;
    const loseTok = a1.status === 200 ? w.t2 : w.t1;
    o = await t.db('orders').where({ order_number: no }).first('id', 'status');
    assert.equal(o.status, 'ASSIGNED');
    assert.ok(await t.db('notifications').where({ user_id: w.customer.id, type: 'worker.assigned' }).first('id'));
    assert.equal((await post(t, `/worker/jobs/${no}/start`, { token: loseTok })).status, 404, 'not his job');
    assert.equal((await post(t, `/worker/jobs/${no}/start`, { token: winTok })).status, 200);
    const otp = (await t.db('service_bookings').where({ order_id: o.id }).first('completion_otp')).completion_otp as string;
    const wrong = otp === '0000' ? '1111' : '0000';
    assert.notEqual((await post(t, `/worker/jobs/${no}/complete`, { token: winTok, body: { otp: wrong } })).status, 200);
    const done = await post(t, `/worker/jobs/${no}/complete`, { token: winTok, body: { otp } });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal((await t.db('orders').where({ id: o.id }).first('status')).status, 'COMPLETED');
    assert.equal(String((await t.db('wallets').where({ user_id: winner.id }).first('balance')).balance), '450.00', 'share in the wallet');
    const jobs = (await get<{ orderNumber: string; done: boolean }[]>(t, '/worker/jobs', { token: winTok })).body.data!;
    assert.deepEqual(jobs.map((j) => [j.orderNumber, j.done]), [[no, true]]);
    const admin = await createStaff(t.db, 'ADMIN', { globalAdmin: true });
    const at = (await issueToken(t.app, admin)).accessToken;
    const dues = (await get<{ partyId: number; kind: string }[]>(t, '/admin/payouts/due', { token: at })).body.data ?? [];
    assert.ok(JSON.stringify(dues).includes(String(winner.id)), 'worker appears in payouts');
  });

  test('WRK-02 nobody takes it in time → admin alert + escalation record; give back → SCHEDULED + alert; admin can give it to a worker', async () => {
    const w = await world();
    await createStaff(t.db, 'ADMIN', { globalAdmin: true, name: 'Ops' });
    const no = (await w.book('UPI')).body.data!.orderNumber;
    const o = await t.db('orders').where({ order_number: no }).first('id');
    await t.db('orders').where({ id: o.id }).update({ confirmed_at: t.db.raw('NOW() - INTERVAL 45 MINUTE') });
    const ws = t.app.get(WorkersService);
    assert.match(await ws.escalate(), /^escalated 1/);
    assert.match(await ws.escalate(), /^escalated 0/, 'once');
    const esc = await t.db('escalations').where({ kind: 'WORKER_ACCEPT', ref_id: o.id }).first();
    assert.equal(esc.cause, 'NOT_ACCEPTED');
    assert.ok(Number(esc.wait_sec) >= 45 * 60 - 5);
    assert.ok(await t.db('notifications').where({ type: 'worker.unaccepted' }).first('id'));
    assert.equal((await post(t, `/worker/offers/${no}/accept`, { token: w.t1 })).status, 200);
    assert.equal((await t.db('escalations').where({ id: esc.id }).first()).resolution, 'ACCEPTED');
    // he cannot do it after all
    assert.equal((await post(t, `/worker/jobs/${no}/give-back`, { token: w.t1, body: { reason: 'बीमार हूँ' } })).status, 200);
    assert.equal((await t.db('orders').where({ id: o.id }).first('status')).status, 'SCHEDULED');
    const again = await t.db('escalations').where({ kind: 'WORKER_ACCEPT', ref_id: o.id, open_slot: 1 }).first();
    assert.equal(again.cause, 'WORKER_GAVE_BACK');
    assert.ok(((await get<Offer[]>(t, '/worker/offers', { token: w.t2 })).body.data ?? []).some((x) => x.orderNumber === no), 'back on offer');
    // the admin hands it to a worker directly
    const admin = await createStaff(t.db, 'ADMIN', { globalAdmin: true });
    const at = (await issueToken(t.app, admin)).accessToken;
    const as = await post(t, `/admin/orders/${no}/assign`, { token: at, body: { riderId: w.w2.id } });
    assert.equal(as.status, 201, JSON.stringify(as.body));
    assert.equal(await t.app.get(EscalationsService).sweep(), 'closed 1');
    const list = (await get<{ id: number; skillIds: number[] }[]>(t, '/admin/workers', { token: at })).body.data!;
    assert.equal(list.length, 3);
    assert.equal((await get(t, '/worker/home', { token: at })).status, 403, 'panel is for workers');
  });
});
