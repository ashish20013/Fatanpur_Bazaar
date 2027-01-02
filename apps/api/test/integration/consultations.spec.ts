import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { del, get, post, type TestApp, createTestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCustomer, createStaff, issueToken, setSetting } from '../helpers/fixtures';
import { ConsultationsService } from '../../src/modules/doctors/consultations.service';
import { PaymentsService } from '../../src/modules/payments/payments.service';

type Slot = { id: number; date: string; start: string };
type View = { number: string; status: string; canCancel: boolean; amountPaid: string; refunded: string };
const ymd = (days: number): string => new Date(Date.now() + 5.5 * 3_600_000 + days * 86_400_000).toISOString().slice(0, 10);

/** v2 P9d-2 (C158, A65) — slots, consent, paid first (wallet / online), doctor finishes → share; cancel → full refund; holds expire; overdue alerts. */
describe('doctor consultations (P9d-2)', () => {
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
  const set = (k: string, v: string) => setSetting(t.db, () => t.cache.delPrefix(''), k, v);

  async function world() {
    await set('feature_doctor_enabled', '1');
    const doc = await createCustomer(t.db, { name: 'Dr Asha' });
    await t.db('users').where({ id: doc.id }).update({ role: 'DOCTOR' });
    await t.db('doctor_profiles').insert({ user_id: doc.id, display_name: 'Dr Asha Verma', qualification: 'MBBS', speciality: 'General physician', reg_no: 'UPMC-1', council: 'UP Medical Council', fee: '300.00', is_listed: 1, is_available: 1, verified_at: t.db.fn.now() });
    const dt = (await issueToken(t.app, { ...doc, role: 'DOCTOR' } as never)).accessToken;
    const pat = await createCustomer(t.db, { name: 'Ramu' });
    const pt = (await issueToken(t.app, pat)).accessToken;
    const owner = await createStaff(t.db, 'ADMIN', { name: 'Owner' });
    const ot = (await issueToken(t.app, owner)).accessToken;
    assert.equal((await post(t, '/doctor/slots', { token: dt, body: { date: ymd(1), from: '10:00', to: '11:00' } })).status, 201);
    const slots = (await get<Slot[]>(t, `/doctors/${doc.id}/slots`)).body.data!;
    const book = (slotId: number, payMethod: 'WALLET' | 'ONLINE', token = pt) =>
      post<View>(t, '/consultations', { token, body: { doctorId: doc.id, slotId, patientName: 'Ramu', patientAge: 45, patientGender: 'M', problem: 'Teen din se bukhar', consent: true, payMethod } });
    return { doc, dt, pat, pt, owner, ot, slots, book };
  }

  test('CON-01 slots · consent · wallet pays first · one slot one patient · doctor sees the problem, the push does not · finish → share (commission) → payout list · patient cancel in time → full refund', async () => {
    const w = await world();
    assert.equal(w.slots.length, 4, '10:00–11:00 in 15 min slots');
    assert.equal((await post(t, '/doctor/slots', { token: w.dt, body: { date: ymd(20), from: '10:00', to: '11:00' } })).status, 422, 'more than 14 days ahead');
    assert.equal((await post(t, '/consultations', { token: w.pt, body: { doctorId: w.doc.id, slotId: w.slots[0]!.id, patientName: 'Ramu', patientAge: 45, patientGender: 'M', problem: 'Teen din se bukhar', consent: false, payMethod: 'WALLET' } })).status, 400, 'consent is required');
    assert.equal((await w.book(w.slots[0]!.id, 'WALLET')).status, 422, 'wallet too low');
    await t.db('wallets').where({ user_id: w.pat.id }).update({ balance: '1000.00' });
    await set('doctor_commission_pct', '10');
    const b = await w.book(w.slots[0]!.id, 'WALLET');
    assert.equal(b.status, 201, JSON.stringify(b.body));
    assert.equal(b.body.data!.status, 'CONFIRMED');
    assert.equal(String((await t.db('wallets').where({ user_id: w.pat.id }).first('balance')).balance), '700.00');
    assert.equal((await t.db('doctor_slots').where({ id: w.slots[0]!.id }).first('status')).status, 'BOOKED');
    const c = await t.db('consultations').where({ consult_number: b.body.data!.number }).first();
    assert.equal(String(c.doctor_share), '270.00', '300 − 10 %');
    assert.equal(c.consent_version, 'TPG2020-v1');
    const pushes = await t.db('notifications').where({ user_id: w.doc.id, type: 'consult.new' });
    assert.equal(pushes.length, 1);
    assert.doesNotMatch(JSON.stringify(pushes), /bukhar/i, 'no problem text in a notification');
    // the same slot again → taken
    const other = await createCustomer(t.db);
    await t.db('wallets').where({ user_id: other.id }).update({ balance: '1000.00' });
    const ot2 = (await issueToken(t.app, other)).accessToken;
    assert.equal((await w.book(w.slots[0]!.id, 'WALLET', ot2)).status, 409);
    assert.equal((await get(t, `/consultations/${b.body.data!.number}`, { token: ot2 })).status, 404, 'someone else’s consultation');
    assert.ok(!(await get<Slot[]>(t, `/doctors/${w.doc.id}/slots`)).body.data!.some((s) => s.id === w.slots[0]!.id), 'booked slot is gone from the list');
    const dl = (await get<{ number: string; problem: string; canFinish: boolean }[]>(t, '/doctor/consultations', { token: w.dt })).body.data!;
    assert.equal(dl[0]!.problem, 'Teen din se bukhar');
    assert.equal(dl[0]!.canFinish, false);
    assert.equal((await post(t, `/doctor/consultations/${b.body.data!.number}/complete`, { token: w.dt })).status, 422, 'not yet time');
    // the time comes
    await t.db('consultations').where({ id: c.id }).update({ slot_date: ymd(0), start_time: '00:00:00', end_time: '00:15:00' });
    assert.equal((await post(t, `/doctor/consultations/${b.body.data!.number}/complete`, { token: w.dt })).status, 200);
    assert.equal(String((await t.db('wallets').where({ user_id: w.doc.id }).first('balance')).balance), '270.00');
    const dues = (await get<{ partyId: number }[]>(t, '/admin/payouts/due', { token: w.ot })).body.data ?? [];
    assert.ok(dues.some((d) => d.partyId === w.doc.id), 'doctor in the payout list');
    // patient cancels a later one in time → whole fee back, slot open again
    const b2 = await w.book(w.slots[1]!.id, 'WALLET');
    assert.equal(b2.body.data!.canCancel, true);
    const cx = await post<View>(t, `/consultations/${b2.body.data!.number}/cancel`, { token: w.pt });
    assert.equal(cx.status, 200);
    assert.equal(cx.body.data!.status, 'CANCELLED');
    assert.equal(cx.body.data!.refunded, '300.00');
    assert.equal(String((await t.db('wallets').where({ user_id: w.pat.id }).first('balance')).balance), '700.00');
    assert.equal((await t.db('doctor_slots').where({ id: w.slots[1]!.id }).first('status')).status, 'OPEN');
    // doctor cannot remove a booked slot; can remove an open one
    assert.equal((await del(t, `/doctor/slots/${w.slots[0]!.id}`, { token: w.dt })).status, 404);
    assert.equal((await del(t, `/doctor/slots/${w.slots[3]!.id}`, { token: w.dt })).status, 200);
  });

  test('CON-02 online: slot held → paid in full → confirmed · short payment → all back · unpaid hold expires · overdue alerts the admin · doctor / admin cancel → full refund', async () => {
    const w = await world();
    assert.equal((await w.book(w.slots[0]!.id, 'ONLINE')).status, 422, 'online payment off');
    const pay = t.app.get(PaymentsService);
    const real = pay.gatewayReady.bind(pay);
    pay.gatewayReady = async () => ({ ready: true, mode: 'TEST' }) as never;
    try {
      const svc = t.app.get(ConsultationsService) as unknown as { captured: (no: string, id: string | null, paise: number | null) => Promise<void> };
      const a = await w.book(w.slots[0]!.id, 'ONLINE');
      assert.equal(a.body.data!.status, 'PENDING_PAYMENT');
      assert.equal((await t.db('doctor_slots').where({ id: w.slots[0]!.id }).first('status')).status, 'HELD');
      await svc.captured(a.body.data!.number, 'cf-1', 30500);
      await svc.captured(a.body.data!.number, 'cf-1', 30000); // webhook + reconcile: once
      assert.equal((await t.db('consultations').where({ consult_number: a.body.data!.number }).first('status')).status, 'CONFIRMED');
      assert.equal((await t.db('doctor_slots').where({ id: w.slots[0]!.id }).first('status')).status, 'BOOKED');

      // C165 — a second, different payment comes back whole, once; the consultation keeps its own money
      await svc.captured(a.body.data!.number, 'cf-1b', 30000);
      await svc.captured(a.body.data!.number, 'cf-1b', 30000);
      const ac = await t.db('consultations').where({ consult_number: a.body.data!.number }).first('amount_paid', 'refunded_amount', 'gateway_payment_id');
      assert.deepEqual([String(ac.amount_paid), String(ac.refunded_amount), ac.gateway_payment_id], ['300.00', '0.00', 'cf-1']);
      assert.equal(String((await t.db('wallets').where({ user_id: w.pat.id }).first('balance')).balance), '305.00', '₹5 too much + the whole second payment');
      await t.db('wallets').where({ user_id: w.pat.id }).update({ balance: '0.00' });

      const s = await w.book(w.slots[1]!.id, 'ONLINE');
      await svc.captured(s.body.data!.number, 'cf-2', 10000);
      const sc = await t.db('consultations').where({ consult_number: s.body.data!.number }).first('status', 'refunded_amount');
      assert.deepEqual([sc.status, String(sc.refunded_amount)], ['CANCELLED', '100.00']);
      assert.equal(String((await t.db('wallets').where({ user_id: w.pat.id }).first('balance')).balance), '100.00', 'short payment back to the wallet');
      assert.equal((await t.db('doctor_slots').where({ id: w.slots[1]!.id }).first('status')).status, 'OPEN');

      const e = await w.book(w.slots[2]!.id, 'ONLINE');
      await t.db('consultations').where({ consult_number: e.body.data!.number }).update({ created_at: t.db.raw('NOW() - INTERVAL 20 MINUTE') });
      await t.app.get(ConsultationsService).sweep();
      assert.equal((await t.db('consultations').where({ consult_number: e.body.data!.number }).first('status')).status, 'EXPIRED');
      assert.equal((await t.db('doctor_slots').where({ id: w.slots[2]!.id }).first('status')).status, 'OPEN');
    } finally {
      pay.gatewayReady = real;
    }
    // overdue: confirmed, slot long past → admin alerted once
    const no = (await t.db('consultations').where({ status: 'CONFIRMED' }).first('consult_number')).consult_number as string;
    await t.db('consultations').where({ consult_number: no }).update({ slot_date: ymd(-1), start_time: '10:00:00', end_time: '10:15:00' });
    await t.app.get(ConsultationsService).sweep();
    await t.app.get(ConsultationsService).sweep();
    assert.equal((await t.db('notifications').where({ type: 'consult.overdue' })).length, 1);
    const list = (await get<{ items: { number: string; overdue: boolean; patientName: string }[] }>(t, '/admin/consultations?status=CONFIRMED', { token: w.ot })).body.data!;
    assert.equal(list.items[0]!.overdue, true);
    assert.doesNotMatch(JSON.stringify(list), /bukhar/i, 'the admin list carries no problem text');
    // admin cancels → whole 300 back
    assert.equal((await post(t, `/admin/consultations/${no}/cancel`, { token: w.ot, body: { reason: 'Doctor nahi aaye' } })).status, 200);
    assert.equal(String((await t.db('wallets').where({ user_id: w.pat.id }).first('balance')).balance), '400.00');
    assert.equal((await post(t, `/admin/consultations/${no}/cancel`, { token: w.ot, body: { reason: 'dobara' } })).status, 409, 'once only');
    assert.equal((await get(t, '/admin/consultations', { token: w.pt })).status, 403);
  });
});
