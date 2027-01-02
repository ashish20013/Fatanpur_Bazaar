import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { get, post, put, type TestApp, createTestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCustomer, createStaff, grantPermission, issueToken, setSetting } from '../helpers/fixtures';

type Hist = { oldFee: string | null; newFee: string; byRole: string; reason: string | null };

/** v2 P9d-1 (C157) — a doctor joins (council registration, own fee), is let in only by doctors.verify, edits his fee (audited history), the admin can too. */
describe('doctors join (P9d-1)', () => {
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
  const flag = (k: string, on: boolean) => setSetting(t.db, () => t.cache.delPrefix(''), k, on ? '1' : '0');
  const doctorBody = (fee: number) => ({ requestedRole: 'DOCTOR', fullName: 'Dr Asha Verma', villageText: 'Raniganj', about: 'Gaon me 10 saal', doctor: { regNo: 'UPMC-45812', council: 'UP Medical Council', qualification: 'MBBS', speciality: 'General physician', experienceYears: 10, fee } });

  async function joined() {
    await flag('feature_partner_apply_enabled', true);
    await flag('feature_doctor_enabled', true);
    const c = await createCustomer(t.db, { name: 'Asha' });
    const ct = (await issueToken(t.app, c)).accessToken;
    const app = await post<{ id: number }>(t, '/partners/applications', { token: ct, body: doctorBody(300) });
    assert.equal(app.status, 201, JSON.stringify(app.body).slice(0, 300));
    const owner = await createStaff(t.db, 'ADMIN', { name: 'Owner' });
    const ot = (await issueToken(t.app, owner)).accessToken;
    assert.equal((await post(t, `/admin/partners/${app.body.data!.id}/approve`, { token: ot, body: {} })).status, 201);
    await t.db('users').where({ id: c.id }).first('role');
    const dt = (await issueToken(t.app, { ...c, role: 'DOCTOR' } as never)).accessToken;
    return { c, ct, owner, ot, dt, appId: app.body.data!.id };
  }

  test('DOC-01 flag off → 404 · fee over the limit → 422 · scoped admin without doctors.verify cannot approve · approved → role, profile, first history row, public list without phone', async () => {
    await flag('feature_partner_apply_enabled', true);
    await flag('feature_doctor_enabled', false);
    const c = await createCustomer(t.db, { name: 'Asha' });
    const ct = (await issueToken(t.app, c)).accessToken;
    assert.equal((await post(t, '/partners/applications', { token: ct, body: doctorBody(300) })).status, 404, 'doctor feature off');
    await flag('feature_doctor_enabled', true);
    assert.equal((await post(t, '/partners/applications', { token: ct, body: { ...doctorBody(300), doctor: undefined } })).status, 400, 'doctor fields required');
    assert.equal((await post(t, '/partners/applications', { token: ct, body: doctorBody(5000) })).status, 422, 'over doctor_fee_max');
    const app = await post<{ id: number }>(t, '/partners/applications', { token: ct, body: doctorBody(300) });
    assert.equal(app.status, 201);
    const owner = await createStaff(t.db, 'ADMIN', { name: 'Owner' });
    const scoped = await createStaff(t.db, 'ADMIN', { globalAdmin: false, name: 'Scoped' });
    await grantPermission(t.db, scoped.id, 'partners.review', true, owner.id);
    await t.db('user_permissions').where({ user_id: scoped.id, permission_code: 'doctors.verify' }).delete();
    await grantPermission(t.db, scoped.id, 'doctors.verify', false, owner.id);
    const st = (await issueToken(t.app, scoped)).accessToken;
    const lr = await get<{ requestedRole: string; doctor: { regNo: string; fee: string } | null }[]
>(t, '/admin/partners?status=PENDING', { token: st });
    assert.equal(lr.status, 200, JSON.stringify(lr.body).slice(0, 300));
    const list = (lr.body.data as unknown as { items: { doctor: { regNo: string; fee: string } | null }[] }).items;
    assert.equal(list[0]!.doctor!.regNo, 'UPMC-45812');
    assert.equal(list[0]!.doctor!.fee, '300.00');
    assert.equal((await post(t, `/admin/partners/${app.body.data!.id}/approve`, { token: st, body: {} })).status, 403, 'needs doctors.verify');
    assert.equal((await t.db('users').where({ id: c.id }).first('role')).role, 'CUSTOMER');
    const ot = (await issueToken(t.app, owner)).accessToken;
    assert.equal((await post(t, `/admin/partners/${app.body.data!.id}/approve`, { token: ot, body: {} })).status, 201);
    assert.equal((await t.db('users').where({ id: c.id }).first('role')).role, 'DOCTOR');
    const p = await t.db('doctor_profiles').where({ user_id: c.id }).first();
    assert.equal(p.reg_no, 'UPMC-45812');
    assert.equal(String(p.fee), '300.00');
    assert.ok(p.verified_at);
    assert.equal((await t.db('doctor_fee_history').where({ doctor_id: c.id })).length, 1);
    const pub = await get<{ id: number; fee: string; regNo: string }[]>(t, '/doctors');
    assert.equal(pub.status, 200);
    assert.deepEqual(pub.body.data!.map((d) => [d.id, d.fee, d.regNo]), [[c.id, '300.00', 'UPMC-45812']]);
    assert.doesNotMatch(JSON.stringify(pub.body), /phone|\b[6-9]\d{9}\b/, 'no phone number in the public list');
    await flag('feature_doctor_enabled', false);
    assert.equal((await get(t, '/doctors')).status, 404);
  });

  test('DOC-02 doctor edits his fee (history + audit, limit, no phone) · admin changes it with a reason (doctor told) · hide · ownership', async () => {
    const w = await joined();
    assert.equal((await put(t, '/doctor/me', { token: w.dt, body: { fee: 9999 } })).status, 422, 'over the limit');
    assert.equal((await put(t, '/doctor/me', { token: w.dt, body: { about: 'Call me on 98765 43210' } })).status, 422, 'no phone numbers');
    const r = await put<{ fee: string; available: boolean; feeHistory: Hist[] }>(t, '/doctor/me', { token: w.dt, body: { fee: 250, reason: 'gaon ke liye kam', available: true } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.data!.fee, '250.00');
    assert.equal(r.body.data!.available, true);
    assert.deepEqual(r.body.data!.feeHistory.map((h) => [h.oldFee, h.newFee, h.byRole]), [['300.00', '250.00', 'DOCTOR'], [null, '300.00', 'DOCTOR']]);
    assert.ok(await t.db('audit_logs').where({ action: 'doctor.fee', entity_id: w.c.id }).first('id'));
    // same fee again → no new history row
    await put(t, '/doctor/me', { token: w.dt, body: { fee: 250 } });
    assert.equal((await t.db('doctor_fee_history').where({ doctor_id: w.c.id })).length, 2);

    assert.equal((await put(t, `/admin/doctors/${w.c.id}`, { token: w.ot, body: { fee: 200 } })).status, 400, 'reason required');
    const a = await put<{ history: Hist[] }>(t, `/admin/doctors/${w.c.id}`, { token: w.ot, body: { fee: 200, reason: 'Owner ne tay kiya' } });
    assert.equal(a.status, 200);
    assert.deepEqual([a.body.data!.history[0]!.oldFee, a.body.data!.history[0]!.newFee, a.body.data!.history[0]!.byRole], ['250.00', '200.00', 'ADMIN']);
    assert.ok(await t.db('notifications').where({ user_id: w.c.id, type: 'doctor.fee_changed' }).first('id'), 'doctor told');
    assert.ok(await t.db('audit_logs').where({ action: 'doctor.admin_edit', entity_id: w.c.id }).first('id'));

    await put(t, `/admin/doctors/${w.c.id}`, { token: w.ot, body: { listed: false, reason: 'Register me naam nahi mila' } });
    assert.deepEqual((await get<unknown[]>(t, '/doctors')).body.data, []);
    assert.equal((await get(t, `/doctors/${w.c.id}`)).status, 404);

    const other = await createCustomer(t.db);
    const ot2 = (await issueToken(t.app, other)).accessToken;
    assert.equal((await get(t, '/doctor/me', { token: ot2 })).status, 403, 'customer is not a doctor');
    assert.equal((await get(t, '/admin/doctors', { token: ot2 })).status, 403);
    assert.equal((await put(t, `/admin/doctors/${w.c.id}`, { token: w.dt, body: { fee: 1000, reason: 'khud badhao' } })).status, 403, 'a doctor cannot use the admin door');
  });

  test('DOC-03 departments: a small one counts in its broad one; papers first, then approval; the admin moves a doctor and adds a department', async () => {
    await t.db('doctor_depts').delete();
    const [skin] = (await t.db('doctor_depts').insert({ slug: 'skin', name: 'Skin', name_hi: 'त्वचा रोग', sort_order: 1 })) as [number];
    const [hair] = (await t.db('doctor_depts').insert({ slug: 'trichology', parent_id: skin, name: 'Hair loss', name_hi: 'बाल झड़ना' })) as [number];
    const [heart] = (await t.db('doctor_depts').insert({ slug: 'heart', name: 'Heart', name_hi: 'दिल', sort_order: 2 })) as [number];
    await flag('feature_partner_apply_enabled', true);
    await flag('feature_doctor_enabled', true);
    await setSetting(t.db, () => t.cache.delPrefix(''), 'doctor_docs_required', 'REGISTRATION,DEGREE');
    const c = await createCustomer(t.db, { name: 'Asha' });
    const ct = (await issueToken(t.app, c)).accessToken;
    const body = (deptIds: number[]) => ({ ...doctorBody(300), doctor: { ...doctorBody(300).doctor, speciality: undefined, deptIds } });
    assert.equal((await post(t, '/partners/applications', { token: ct, body: body([99999]) })).status, 422);
    const id = (await post<{ id: number }>(t, '/partners/applications', { token: ct, body: body([hair]) })).body.data!.id;
    const ot = (await issueToken(t.app, await createStaff(t.db, 'ADMIN', { globalAdmin: true }))).accessToken;
    const approve = () => post(t, `/admin/partners/${id}/approve`, { token: ot, body: {} });
    const paper = (kind: string, status: string) => t.db('kyc_documents').insert({ user_id: c.id, application_id: id, kind, doc_no: 'UPMC45812', file_path: 'x', file_mime: 'image/jpeg', file_size: 1, status });
    await paper('REGISTRATION', 'ACCEPTED');
    await paper('DEGREE', 'PENDING');
    assert.equal((await approve()).status, 422, 'the degree was not looked at');
    assert.equal((await t.db('users').where({ id: c.id }).first('role')).role, 'CUSTOMER');
    await t.db('kyc_documents').where({ kind: 'DEGREE' }).update({ status: 'ACCEPTED' });
    assert.equal((await approve()).status, 201);
    const count = async () => Object.fromEntries((await get<{ slug: string; doctors: number }[]>(t, '/doctors/depts')).body.data!.map((d) => [d.slug, d.doctors]));
    assert.deepEqual(await count(), { trichology: 1, skin: 1, heart: 0 });
    const of = async (dept: string) => (await get<{ id: number; speciality: string }[]>(t, `/doctors?dept=${dept}`)).body.data!;
    assert.deepEqual([(await of('skin')).length, (await of('trichology'))[0]!.speciality, (await of('heart')).length], [1, 'बाल झड़ना', 0]);
    assert.equal((await get(t, '/doctors?dept=nothing-here')).status, 404);
    assert.equal((await put(t, `/admin/doctors/${c.id}`, { token: ot, body: { deptIds: [heart], reason: 'असली विभाग' } })).status, 200);
    assert.deepEqual(await count(), { trichology: 0, skin: 0, heart: 1 });
    const d = { parentId: skin, name: 'Nail care', nameHi: 'नाखून', active: true, sortOrder: 3 };
    assert.equal((await post(t, '/admin/doctors/depts', { token: ot, body: d })).status, 201);
    assert.equal((await post(t, '/admin/doctors/depts', { token: ot, body: { ...d, name: 'Too deep', parentId: hair } })).status, 422, 'two levels only');
    const stranger = (await issueToken(t.app, await createCustomer(t.db))).accessToken;
    assert.equal((await post(t, '/admin/doctors/depts', { token: stranger, body: d })).status, 403);
    assert.equal((await put(t, `/admin/doctors/depts/${skin}`, { token: ot, body: { ...d, name: 'Skin', nameHi: 'त्वचा', parentId: null, active: false } })).status, 200);
    assert.deepEqual(Object.keys(await count()), ['heart'], 'a broad one off hides its small ones');
  });
});
