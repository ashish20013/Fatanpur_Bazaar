import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { CallSession } from '@fb/shared-types';
import { get, post, put, type TestApp, createTestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCustomer, createStaff, issueToken, setSetting } from '../helpers/fixtures';
import { PresenceService } from '../../src/modules/chat/presence.service';
import { CallService } from '../../src/modules/chat/call.service';

const ymd = (days: number): string => new Date(Date.now() + 5.5 * 3_600_000 + days * 86_400_000).toISOString().slice(0, 10);
/** IST date and HH:MM at now + offset (works across midnight). */
const ist = (offsetMin: number): { date: string; time: string } => {
  const s = new Date(Date.now() + 5.5 * 3_600_000 + offsetMin * 60_000).toISOString();
  return { date: s.slice(0, 10), time: `${s.slice(11, 16)}:00` };
};
/** Move a consultation so it starts `offsetMin` from now and lasts 15 min (end kept on the same day by starting earlier if needed). */
const slotAt = (offsetMin: number): Record<string, string> => {
  const a = ist(offsetMin);
  const b = ist(offsetMin + 15);
  return b.date === a.date ? { slot_date: a.date, start_time: a.time, end_time: b.time } : { slot_date: a.date, start_time: a.time, end_time: '23:59:00' };
};
type Rx = { diagnosis: string; medicines: { name: string }[]; version: number; doctor: { regNo: string } } | null;

/** v2 P9d-3 (C159, A66) — the consultation's video call (window, both online, 10 min, only the two) and the prescription (doctor writes, patient reads, nobody else). */
describe('consultation video + prescription (P9d-3)', () => {
  let t: TestApp;
  let presence: PresenceService;
  before(async () => {
    t = await createTestApp();
    presence = t.app.get(PresenceService);
  });
  after(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
    presence.reset();
  });
  const set = (k: string, v: string) => setSetting(t.db, () => t.cache.delPrefix(''), k, v);

  async function booked(startOffsetMin: number) {
    await set('feature_doctor_enabled', '1');
    await set('feature_voice_call_enabled', '0'); // the consultation call does not depend on the customer-care call switch
    const doc = await createCustomer(t.db, { name: 'Dr Asha' });
    await t.db('users').where({ id: doc.id }).update({ role: 'DOCTOR' });
    await t.db('doctor_profiles').insert({ user_id: doc.id, display_name: 'Dr Asha Verma', qualification: 'MBBS', speciality: 'GP', reg_no: 'UPMC-1', council: 'UP Medical Council', fee: '100.00', is_listed: 1, is_available: 1, verified_at: t.db.fn.now() });
    const dt = (await issueToken(t.app, { ...doc, role: 'DOCTOR' } as never)).accessToken;
    const pat = await createCustomer(t.db, { name: 'Ramu' });
    const pt = (await issueToken(t.app, pat)).accessToken;
    await t.db('wallets').where({ user_id: pat.id }).update({ balance: '500.00' });
    const [sid] = await t.db('doctor_slots').insert({ doctor_id: doc.id, slot_date: ymd(1), start_time: '10:00:00', end_time: '10:15:00' });
    const b = await post<{ number: string }>(t, '/consultations', { token: pt, body: { doctorId: doc.id, slotId: sid, patientName: 'Ramu', patientAge: 50, patientGender: 'M', problem: 'Khansi do hafte se', consent: true, payMethod: 'WALLET' } });
    assert.equal(b.status, 201, JSON.stringify(b.body));
    const no = b.body.data!.number;
    // move it to "now + offset" (IST wall clock)
    await t.db('consultations').where({ consult_number: no }).update(slotAt(startOffsetMin));
    return { doc, dt, pat, pt, no };
  }

  test('CON-03 video call: not before the window · other side offline → 409 · inside: rings with video, 10 min, only the two · strangers 404', async () => {
    const w = await booked(60);
    assert.equal((await post(t, `/consultations/${w.no}/call`, { token: w.pt })).status, 422, 'an hour early');
    const room = await get<{ open: boolean }>(t, `/consultations/${w.no}/room`, { token: w.pt });
    assert.equal(room.body.data!.open, false);
    await t.db('consultations').where({ consult_number: w.no }).update(slotAt(5)); // 5 min from now: inside the 10-min early window
    assert.equal((await get<{ open: boolean }>(t, `/consultations/${w.no}/room`, { token: w.dt })).body.data!.open, true);
    assert.equal((await post(t, `/consultations/${w.no}/call`, { token: w.pt })).status, 409, 'doctor not online');
    presence.ping(w.doc.id, true);
    const s = await post<CallSession>(t, `/consultations/${w.no}/call`, { token: w.pt });
    assert.equal(s.status, 200, JSON.stringify(s.body));
    assert.equal(s.body.data!.video, true);
    assert.equal(s.body.data!.maxSec, 600, 'doctor call 10 min');
    assert.equal(s.body.data!.peerName, 'Dr Asha Verma');
    const stranger = await createCustomer(t.db);
    const st = (await issueToken(t.app, stranger)).accessToken;
    assert.equal((await post(t, `/calls/${s.body.data!.callId}/answer`, { token: st })).status, 404);
    assert.equal((await post(t, `/consultations/${w.no}/call`, { token: st })).status, 404);
    const a = await post<CallSession>(t, `/calls/${s.body.data!.callId}/answer`, { token: w.dt });
    assert.equal(a.status, 200);
    assert.equal(a.body.data!.video, true);
    assert.ok(a.body.data!.endsAt);
    assert.equal((await post(t, `/calls/${s.body.data!.callId}/end`, { token: w.dt, body: { reason: 'HANGUP' } })).status, 200);
    const row = await t.db('calls').orderBy('id', 'desc').first('status');
    assert.equal(row.status, 'ENDED');
    // the support-chat call door cannot be used for a consultation conversation
    const conv = await t.db('conversations').where({ kind: 'CONSULT' }).first('id');
    await set('feature_voice_call_enabled', '1');
    await set('feature_support_chat_enabled', '1');
    assert.equal((await post(t, `/chats/${conv.id}/call`, { token: w.pt })).status, 404);
    void t.app.get(CallService);
  });

  test('CON-04 prescription: not before the time · doctor writes (restricted-drug check, no phone) · patient reads · admin and strangers cannot · edits versioned · patient told without medicine names', async () => {
    const w = await booked(60);
    const rx = { diagnosis: 'Viral cough', medicines: [{ name: 'Paracetamol 500', dose: '1 tab', when: 'subah-shaam khane ke baad', days: 3 }], advice: 'Garam paani', followUpDays: 5, noRestrictedDrugs: true };
    assert.equal((await put(t, `/doctor/consultations/${w.no}/prescription`, { token: w.dt, body: rx })).status, 422, 'before the time');
    await t.db('consultations').where({ consult_number: w.no }).update(slotAt(-30));
    assert.equal((await put(t, `/doctor/consultations/${w.no}/prescription`, { token: w.dt, body: { ...rx, noRestrictedDrugs: false } })).status, 400, 'must confirm no Schedule X / NDPS');
    assert.equal((await put(t, `/doctor/consultations/${w.no}/prescription`, { token: w.dt, body: { ...rx, advice: 'Call 9876543210' } })).status, 422, 'no phone numbers');
    const r1 = await put<Rx>(t, `/doctor/consultations/${w.no}/prescription`, { token: w.dt, body: rx });
    assert.equal(r1.status, 200, JSON.stringify(r1.body));
    assert.equal(r1.body.data!.version, 1);
    assert.equal(r1.body.data!.doctor.regNo, 'UPMC-1');
    const n = await t.db('notifications').where({ user_id: w.pat.id, type: 'consult.rx' });
    assert.equal(n.length, 1);
    assert.doesNotMatch(JSON.stringify(n), /Paracetamol|cough/i, 'no medicine or diagnosis in a notification');
    const audit = await t.db('audit_logs').where({ action: 'rx.write' }).first('after_json');
    assert.doesNotMatch(JSON.stringify(audit), /Paracetamol/i, 'audit keeps who/when, not the medicines');
    const pr = await get<Rx>(t, `/consultations/${w.no}/prescription`, { token: w.pt });
    assert.equal(pr.body.data!.medicines[0]!.name, 'Paracetamol 500');
    const owner = await createStaff(t.db, 'ADMIN', { name: 'Owner' });
    const ot = (await issueToken(t.app, owner)).accessToken;
    assert.equal((await get(t, `/consultations/${w.no}/prescription`, { token: ot })).status, 404, 'admin cannot read it');
    assert.equal((await put(t, `/doctor/consultations/${w.no}/prescription`, { token: w.pt, body: rx })).status, 403, 'patient cannot write');
    const r2 = await put<Rx>(t, `/doctor/consultations/${w.no}/prescription`, { token: w.dt, body: { ...rx, diagnosis: 'Viral cough, mild' } });
    assert.equal(r2.body.data!.version, 2);
    assert.equal((await t.db('notifications').where({ user_id: w.pat.id, type: 'consult.rx' })).length, 1, 'told once');
    // after the edit window
    await post(t, `/doctor/consultations/${w.no}/complete`, { token: w.dt });
    await t.db('consultations').where({ consult_number: w.no }).update({ completed_at: t.db.raw('NOW() - INTERVAL 30 HOUR') });
    assert.equal((await put(t, `/doctor/consultations/${w.no}/prescription`, { token: w.dt, body: rx })).status, 422, 'locked after 24 h');
    const list = (await get<{ items: { hasRx: boolean }[] }>(t, '/admin/consultations?status=COMPLETED', { token: ot })).body.data!;
    assert.equal(list.items[0]!.hasRx, true);
  });
});
