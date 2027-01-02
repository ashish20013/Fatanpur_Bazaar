import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { AuthResponse, MailConfirm, MeResponse, MfaChallenge, PersonRow } from '@fb/shared-types';
import { MailService, type Mail, type MailProblem } from '../../src/modules/mail/mail.service';
import { totpAt, totpStep } from '../../src/common/utils/totp';
import { del, get, idemKey, patch, post, put, type TestApp, createTestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCategory, createCustomer, createProduct, createServiceableAddress, createStaff, grantPermission, issueToken, readDevOtp, uniquePhone } from '../helpers/fixtures';

/** C305 — email is a second key to the same account. The letters are caught here instead of being sent. */
describe('login by email (C305)', () => {
  let t: TestApp;
  let box: Mail[] = [];
  let trouble: MailProblem | null = null;
  let broken = false;
  before(async () => {
    t = await createTestApp();
    const mail = t.app.get(MailService);
    mail.send = async (m) => {
      if (broken) throw new Error('451 try later');
      box.push(m);
    };
    mail.problem = async () => trouble;
  });
  after(() => t.close());
  beforeEach(async () => {
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
    box = [];
    trouble = null;
    broken = false;
    await t.db('settings').where({ key: 'feature_mail_login_enabled' }).update({ value: '1' });
    t.cache.delPrefix('');
  });

  const code = (to: string): string => /^\d{6}/.exec(box.filter((m) => m.to === to).at(-1)!.subject)![0];
  const later = () => t.db('mail_otps').update({ created_at: t.db.raw('NOW() - INTERVAL 2 MINUTE') });
  async function mailIn(email: string, extra: object = {}): Promise<AuthResponse> {
    await later();
    const s = await post(t, '/auth/mail/send', { body: { email } });
    assert.equal(s.status, 200, JSON.stringify(s.body));
    const r = await post<AuthResponse>(t, '/auth/mail/verify', { body: { email, otp: code(email.trim().toLowerCase()), ...extra } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body.data!;
  }
  async function phoneIn(phone: string, extra: object = {}): Promise<AuthResponse> {
    await t.db('otp_requests').delete();
    await post(t, '/auth/otp/send', { body: { phone } });
    const r = await post<AuthResponse>(t, '/auth/otp/verify', { body: { phone, otp: readDevOtp(process.env.STORAGE_PATH as string, phone), ...extra } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    return r.body.data!;
  }
  async function addPhone(token: string, phone: string) {
    await t.db('otp_requests').delete();
    assert.equal((await post(t, '/auth/link/phone/send', { token, body: { phone } })).status, 200);
    return post<{ switched: boolean; phone?: string } & Partial<AuthResponse>>(t, '/auth/link/phone/verify', { token, body: { phone, otp: readDevOtp(process.env.STORAGE_PATH as string, phone) } });
  }
  async function addMail(token: string, email: string) {
    await later();
    assert.equal((await post(t, '/auth/link/mail/send', { token, body: { email } })).status, 200);
    return post<{ email: string }>(t, '/auth/link/mail/verify', { token, body: { email, otp: code(email) } });
  }
  const me = async (token: string): Promise<MeResponse> => (await get<MeResponse>(t, '/auth/me', { token })).body.data!;

  test('ML-01 off → nothing there; on only when the mail server lets us in', async () => {
    await t.db('settings').where({ key: 'feature_mail_login_enabled' }).update({ value: '0' });
    t.cache.delPrefix('');
    assert.equal((await post(t, '/auth/mail/send', { body: { email: 'a@gmail.com' } })).status, 404);
    assert.equal((await post(t, '/auth/mail/verify', { body: { email: 'a@gmail.com', otp: '123456' } })).status, 404);
    const owner = (await issueToken(t.app, await createStaff(t.db, 'ADMIN', { globalAdmin: true }))).accessToken;
    trouble = { code: 'LOGIN', hi: 'लॉगिन नहीं माना', en: 'refused', detail: '535' };
    const no = await put(t, '/admin/settings', { token: owner, body: { changes: { feature_mail_login_enabled: '1' }, confirm: true } });
    assert.equal(no.status, 422, JSON.stringify(no.body));
    trouble = null;
    assert.equal((await put(t, '/admin/settings', { token: owner, body: { changes: { feature_mail_login_enabled: '1' }, confirm: true } })).status, 200);
    const mgr = (await issueToken(t.app, await createStaff(t.db, 'ADMIN', { globalAdmin: false }))).accessToken;
    assert.equal((await put(t, '/admin/settings', { token: mgr, body: { changes: { smtp_host: 'mail.evil.example' }, confirm: true } })).status, 403, 'only the owner decides where codes go');
  });

  test('ML-02 a new address opens a customer without a number; however the address is typed, it is the same account', async () => {
    const a = await mailIn('Ram.Kumar@Gmail.com ');
    assert.deepEqual([a.isNewUser, a.user.role, a.user.phone, 'ask' in a], [true, 'CUSTOMER', '', false]);
    const m = await me(a.accessToken);
    assert.deepEqual([m.phone, m.phoneVerified, m.email], ['', false, 'ram.kumar@gmail.com']);
    // Gmail: same mailbox however it is typed
    const b = await mailIn('ramkumar+shop@gmail.com');
    assert.deepEqual([b.user.id, b.isNewUser], [a.user.id, false]);
    const letter = box.at(-1)!;
    assert.match(letter.subject, /^\d{6} /);
    assert.ok(letter.text.includes('10 मिनट') && letter.html!.includes(code('ramkumar+shop@gmail.com')));
  });

  test('ML-03 codes: wrong five times → dead; a used, an old or a "link" code does not log in; the answer never tells who exists', async () => {
    const send = (email: string) => post(t, '/auth/mail/send', { body: { email } });
    const known = await mailIn('known@example.com');
    await later();
    const [x, y] = [await send('known@example.com'), await send('nobody@example.com')];
    assert.deepEqual(x.body, y.body);
    assert.ok(!JSON.stringify(x.body).includes(code('known@example.com')));
    assert.equal((await send('nobody@example.com')).status, 429);
    const tryIt = (email: string, otp: string) => post(t, '/auth/mail/verify', { body: { email, otp } });
    const right = code('nobody@example.com');
    const wrong = right === '111111' ? '222222' : '111111';
    const five = await Promise.all([1, 2, 3, 4, 5, 6, 7].map(() => tryIt('nobody@example.com', wrong)));
    assert.ok(five.every((r) => r.status === 400));
    assert.equal((await tryIt('nobody@example.com', right)).status, 400);
    assert.equal((await tryIt('known@example.com', code('nobody@example.com'))).status, 400);
    await later();
    await send('known@example.com');
    await t.db('mail_otps').update({ expires_at: t.db.raw('NOW() - INTERVAL 1 SECOND') });
    assert.equal((await tryIt('known@example.com', code('known@example.com'))).body.error!.code, 'OTP_EXPIRED');
    await post(t, '/auth/link/mail/send', { token: known.accessToken, body: { email: 'third@example.com' } });
    assert.equal((await tryIt('third@example.com', code('third@example.com'))).status, 400);
    for (const bad of ['x', 'a@b', 'a b@gmail.com', 'a@gmail.com\r\nBcc: z@z.com', 'a@@gmail.com', '<a@gmail.com>']) assert.equal((await send(bad)).status, 400, bad);
  });

  test('ML-04 mobile customer adds an email in his profile → both open the same account', async () => {
    const phone = uniquePhone().slice(-10);
    const a = await phoneIn(phone);
    assert.equal((await addMail(a.accessToken, 'sita@example.com')).status, 200);
    const b = await mailIn('sita@example.com');
    assert.deepEqual([b.user.id, b.user.phone, b.isNewUser], [a.user.id, phone, false]);
  });

  test('ML-05 old mobile customer comes in by email first, then gives his number → he is in his OLD account, with bag and address', async () => {
    const phone = uniquePhone().slice(-10);
    const old = await phoneIn(phone);
    const p = await createProduct(t.db, (await createCategory(t.db)).id, { stockQty: 20 });
    const fresh = await mailIn('mohan@example.com');
    assert.notEqual(fresh.user.id, old.user.id);
    await post(t, '/cart/items', { token: fresh.accessToken, body: { productId: p.id, quantity: 3 } });
    await createServiceableAddress(t.db, fresh.user.id);
    const r = await addPhone(fresh.accessToken, phone);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const d = r.body.data!;
    assert.deepEqual([d.switched, d.user!.id], [true, old.user.id]);
    const now = await me(d.accessToken!);
    assert.deepEqual([now.phone, now.email], [phone, 'mohan@example.com']);
    assert.equal((await get<{ items: unknown[] }>(t, '/cart', { token: d.accessToken })).body.data!.items.length, 1);
    assert.equal((await get<unknown[]>(t, '/users/me/addresses', { token: d.accessToken })).body.data!.length, 1);
    assert.notEqual((await get(t, '/auth/me', { token: fresh.accessToken })).status, 200, 'the empty account is closed');
    assert.equal((await mailIn('mohan@example.com')).user.id, old.user.id);
    // the other way round: an email he once used by itself is added from the old account
    const twin = await mailIn('mohan2@example.com');
    assert.equal((await addMail((await phoneIn(phone)).accessToken, 'mohan2@example.com')).status, 200);
    assert.equal((await t.db('users').where({ id: twin.user.id }).first('status')).status, 'DELETED');
    assert.ok(box.some((m) => m.to === 'mohan@example.com' && /हट गई/.test(m.subject)), 'the replaced address is told');
    assert.equal((await get(t, '/auth/me', { token: d.accessToken })).status, 401, 'whoever came in with the old address is out');
  });

  test('ML-06 two used accounts are never joined; somebody else’s email or number cannot be taken', async () => {
    const phone = uniquePhone().slice(-10);
    const old = await phoneIn(phone);
    const fresh = await mailIn('used@example.com');
    const p = await createProduct(t.db, (await createCategory(t.db)).id, { price: '100.00', stockQty: 20 });
    const addressId = await createServiceableAddress(t.db, fresh.user.id);
    const o = await post(t, '/orders', { token: fresh.accessToken, idempotencyKey: idemKey(), body: { addressId, items: [{ productId: p.id, quantity: 2 }], paymentMethod: 'COD' } });
    assert.equal(o.status, 201, JSON.stringify(o.body));
    assert.equal((await addPhone(fresh.accessToken, phone)).status, 409);
    assert.equal((await me(fresh.accessToken)).email, 'used@example.com');
    assert.equal((await addMail(old.accessToken, 'used@example.com')).status, 409);
    // no code, no email: a guess, or a code sent to somebody else's request
    await later();
    await post(t, '/auth/link/mail/send', { token: old.accessToken, body: { email: 'victim@example.com' } });
    const c = code('victim@example.com');
    assert.equal((await post(t, '/auth/link/mail/verify', { token: fresh.accessToken, body: { email: 'victim@example.com', otp: c } })).status, 400);
    assert.equal((await post(t, '/auth/link/mail/verify', { token: old.accessToken, body: { email: 'other@example.com', otp: c } })).status, 400);
    // an account that already has a number keeps it
    assert.equal((await post(t, '/auth/link/phone/send', { token: old.accessToken, body: { phone: uniquePhone().slice(-10) } })).status, 409);
    // the profile form cannot move the login email either
    await addMail(old.accessToken, 'old@example.com');
    await patch(t, '/users/me', { token: old.accessToken, body: { email: 'thief@example.com' } });
    assert.equal((await t.db('users').where({ id: old.user.id }).first('login_email')).login_email, 'old@example.com');
  });

  test('ML-07 an admin’s letter alone never opens the panel: the second lock must be on', async () => {
    const boss = await createStaff(t.db, 'ADMIN', { globalAdmin: true });
    await t.db('users').where({ id: boss.id }).update({ email: 'boss@example.com', login_email: 'boss@example.com' });
    const attempt = async () => {
      await later();
      await post(t, '/auth/mail/send', { body: { email: 'boss@example.com' } });
      return post<MfaChallenge>(t, '/auth/mail/verify', { body: { email: 'boss@example.com', otp: code('boss@example.com') } });
    };
    const no = await attempt();
    assert.deepEqual([no.status, no.body.error!.code], [403, 'MAIL_STAFF_LOCK']);
    // compulsory but not set up yet: whoever holds the letter must not be the one who sets it up
    await t.db('settings').where({ key: 'staff_mfa_required' }).update({ value: 'ADMIN' });
    t.cache.delPrefix('');
    assert.equal((await attempt()).status, 403);
    const tok = (await issueToken(t.app, boss)).accessToken;
    const { secret } = (await post<{ secret: string }>(t, '/auth/mfa/start', { token: tok, body: {} })).body.data!;
    assert.equal((await post(t, '/auth/mfa/enable', { token: tok, body: { code: totpAt(secret, totpStep()) } })).status, 200);
    const yes = await attempt();
    assert.equal(yes.body.data!.mfa, 'CODE');
    assert.ok(!('accessToken' in yes.body.data!));
  });

  test('ML-08 the admin gives an account its email: who may, for whom, what the person is told', async () => {
    const boss = await createStaff(t.db, 'ADMIN', { globalAdmin: true });
    const owner = (await issueToken(t.app, boss)).accessToken;
    const manager = await createStaff(t.db, 'ADMIN', { globalAdmin: false });
    const mgr = (await issueToken(t.app, manager)).accessToken;
    const sup = await createStaff(t.db, 'SUPERVISOR');
    const cust = await createCustomer(t.db);
    const set = (tok: string, id: number, email: string) => post(t, `/admin/people/${id}/email`, { token: tok, body: { email } });
    assert.equal((await set((await issueToken(t.app, cust)).accessToken, cust.id, 'c@example.com')).status, 403);
    assert.equal((await set((await issueToken(t.app, sup)).accessToken, cust.id, 'c@example.com')).status, 403);
    assert.equal((await set(mgr, cust.id, 'c@example.com')).status, 403, 'only with the right the owner ticked');
    for (const p of ['accounts.link_email', 'customers.view', 'customers.manage', 'staff.manage'] as const) await grantPermission(t.db, manager.id, p, true, boss.id);
    t.cache.delPrefix('');
    assert.equal((await set(mgr, cust.id, 'c@example.com')).status, 200);
    assert.equal((await set(mgr, sup.id, 's@example.com')).status, 403);
    assert.equal((await set(owner, sup.id, 's@example.com')).status, 200);
    assert.equal((await set(owner, sup.id, 'c@example.com')).status, 409);
    const row = async (): Promise<PersonRow> => (await get<PersonRow[]>(t, '/admin/people?q=c@example.com', { token: mgr })).body.data![0]!;
    assert.deepEqual([(await row()).id, (await row()).email, (await row()).emailProved, (await row()).canLinkEmail], [cust.id, 'c@example.com', false, true]);
    assert.ok(await t.db('notifications').where({ user_id: cust.id, type: 'account.email' }).first('id'));
    assert.ok(await t.db('audit_logs').where({ action: 'account.email_set', entity_id: String(cust.id) }).first('id'));
    assert.equal((await mailIn('c@example.com')).user.id, cust.id);
    assert.equal((await row()).emailProved, true);
    assert.equal((await del(t, `/admin/people/${cust.id}/email`, { token: mgr })).status, 200);
    assert.notEqual((await mailIn('c@example.com')).user.id, cust.id);
    const only = await mailIn('only@example.com');
    assert.equal((await del(t, `/admin/people/${only.user.id}/email`, { token: owner })).status, 409, 'nobody is locked out of an account without a number');
  });

  test('ML-09 removed and shut out: neither the email nor the number comes back through the other door', async () => {
    const owner = (await issueToken(t.app, await createStaff(t.db, 'ADMIN', { globalAdmin: true }))).accessToken;
    const phone = uniquePhone().slice(-10);
    const a = await phoneIn(phone);
    await addMail(a.accessToken, 'bad@example.com');
    assert.equal((await post(t, `/admin/people/${a.user.id}/remove`, { token: owner, body: { reason: 'fake orders', blockNumber: true, confirm: 'REMOVE' } })).status, 200);
    await later();
    await post(t, '/auth/mail/send', { body: { email: 'bad@example.com' } });
    assert.equal((await post(t, '/auth/mail/verify', { body: { email: 'bad@example.com', otp: code('bad@example.com') } })).status, 403);
    // a fresh email with the shut-out number on the parcel
    const b = await mailIn('new@example.com');
    const p = await createProduct(t.db, (await createCategory(t.db)).id, { price: '100.00', stockQty: 20 });
    const addressId = await createServiceableAddress(t.db, b.user.id);
    await t.db('addresses').where({ id: addressId }).update({ phone });
    assert.equal((await post(t, '/orders', { token: b.accessToken, idempotencyKey: idemKey(), body: { addressId, items: [{ productId: p.id, quantity: 2 }], paymentMethod: 'COD' } })).status, 403);
    assert.equal((await addPhone(b.accessToken, phone)).status, 403);
  });

  test('ML-10 the letter does not go, or the day’s limit is reached → use the number; the owner hears once', async () => {
    broken = true;
    const r = await post(t, '/auth/mail/send', { body: { email: 'a@example.com' } });
    assert.deepEqual([r.status, r.body.error!.code], [502, 'MAIL_SEND_FAILED']);
    broken = false;
    await createStaff(t.db, 'ADMIN', { globalAdmin: true });
    await t.db('settings').where({ key: 'mail_otp_daily_max' }).update({ value: '1' });
    t.cache.delPrefix('');
    for (const e of ['b@example.com', 'c@example.com']) assert.equal((await post(t, '/auth/mail/send', { body: { email: e } })).status, 502);
    assert.equal(box.length, 0);
    assert.equal((await t.db('notifications').where({ type: 'mail.daily_max' })).length, 1);
  });

  test('ML-12 one mailbox gets at most 12 letters a day; the records never hold a whole address', async () => {
    for (let i = 0; i < 12; i++) {
      await later();
      await t.db('rate_limits').where('bucket', 'like', 'mail:send:%').delete();
      assert.equal((await post(t, '/auth/mail/send', { body: { email: 'full@example.com' } })).status, 200);
    }
    await later();
    await t.db('rate_limits').where('bucket', 'like', 'mail:send:%').delete();
    assert.equal((await post(t, '/auth/mail/send', { body: { email: 'full@example.com' } })).status, 429);
    const owner = (await issueToken(t.app, await createStaff(t.db, 'ADMIN', { globalAdmin: true }))).accessToken;
    const c = await createCustomer(t.db);
    await post(t, `/admin/people/${c.id}/email`, { token: owner, body: { email: 'secret.name@example.com' } });
    await new Promise((r) => setTimeout(r, 200));
    for (const [table, column] of [['activity_logs', 'body_json'], ['audit_logs', 'after_json']] as const) assert.equal((await t.db(table).where(column, 'like', '%secret.name%')).length, 0, table);
  });

  test('ML-11 an account without a number: refer reward and partner work wait for one; its own email can go only after a number is there', async () => {
    const a = await mailIn('gopal@example.com');
    assert.equal((await del(t, '/auth/link/mail', { token: a.accessToken })).status, 409);
    assert.equal((await t.db('users').where({ id: a.user.id }).first('phone_verified')).phone_verified, 0);
    const phone = uniquePhone().slice(-10);
    const r = await addPhone(a.accessToken, phone);
    assert.deepEqual([r.body.data!.switched, r.body.data!.phone], [false, phone]);
    assert.equal((await phoneIn(phone)).user.id, a.user.id);
    assert.equal((await del(t, '/auth/link/mail', { token: a.accessToken })).status, 200);
    assert.equal((await me(a.accessToken)).email, null);
  });

  /** the letter, answered by a client that knows the second question (C315) */
  const ask = async (email: string) => {
    await later();
    await t.db('otp_requests').delete();
    await post(t, '/auth/mail/send', { body: { email } });
    return (await post<MailConfirm & Partial<AuthResponse>>(t, '/auth/mail/verify', { body: { email, otp: code(email), canConfirm: true } })).body.data!;
  };
  const answer = (b: object) => post<AuthResponse>(t, '/auth/mail/confirm', { body: b });
  const sms = (phone: string) => readDevOtp(process.env.STORAGE_PATH as string, phone);

  test('ML-20 an email only typed in the old profile: the number is asked once, then it is the same account, also after a stray one was made', async () => {
    const phone = uniquePhone().slice(-10);
    const real = await phoneIn(phone);
    await t.db('users').where({ id: real.user.id }).update({ email: 'mera@gmail.com' });
    const stray = await mailIn('mera@gmail.com'); // what happened to the owner: a new empty account
    assert.notEqual(stray.user.id, real.user.id);
    const q = await ask('mera@gmail.com');
    assert.deepEqual([q.confirm, q.phone, q.accessToken], ['LINK', `••••••${phone.slice(-4)}`, undefined]);
    assert.equal((await answer({ ticket: q.ticket, otp: '000000' })).status, 400, 'a wrong code');
    assert.equal((await answer({ ticket: `${q.ticket}x`, otp: sms(phone) })).status >= 400, true, 'a changed ticket');
    const r = await answer({ ticket: q.ticket, otp: sms(phone) });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.data!.user.id, real.user.id);
    assert.equal((await t.db('users').where({ id: stray.user.id }).first('status')).status, 'DELETED');
    assert.equal((await ask('mera@gmail.com')).user!.id, real.user.id, 'from now on the email alone');
  });

  test('ML-21 the address was typed by somebody else: "not mine" gives an account of his own and takes the address away there', async () => {
    const thief = await phoneIn(uniquePhone().slice(-10));
    await t.db('users').where({ id: thief.user.id }).update({ email: 'sach@gmail.com' });
    const q = await ask('sach@gmail.com');
    const r = await answer({ ticket: q.ticket, fresh: true });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.notEqual(r.body.data!.user.id, thief.user.id);
    assert.equal((await t.db('users').where({ id: thief.user.id }).first('email')).email, null);
    assert.equal((await ask('sach@gmail.com')).user!.id, r.body.data!.user.id);
  });

  test('ML-22 the owner without the second lock: letter and number together open the same account', async () => {
    const boss = await createStaff(t.db, 'ADMIN', { globalAdmin: true });
    await t.db('users').where({ id: boss.id }).update({ email: 'boss@example.com', login_email: 'boss@example.com' });
    const q = await ask('boss@example.com');
    assert.equal(q.confirm, 'STAFF');
    assert.equal((await answer({ ticket: q.ticket, fresh: true })).status, 403, 'no new account out of this one');
    const r = await answer({ ticket: q.ticket, otp: sms(boss.phone.slice(-10)) });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual([r.body.data!.user.id, r.body.data!.user.role], [boss.id, 'ADMIN']);
  });
});
