import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { AuthResponse, MfaChallenge, MfaSetup, MfaStatus } from '@fb/shared-types';
import { totpAt, totpStep } from '../../src/common/utils/totp';
import { createTestApp, get, post, type TestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCustomer, createStaff, issueToken, readDevOtp, setSetting, type FixtureUser } from '../helpers/fixtures';

/** C268 — the panel's second lock. The OTP step stays as it was; for a person with the lock on it no longer gives a session. */
describe('staff second lock', () => {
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

  async function otpLogin(u: FixtureUser): Promise<AuthResponse & MfaChallenge> {
    await t.db('otp_requests').where({ phone: u.phone }).delete();
    const phone = u.phone.slice(2);
    await post(t, '/auth/otp/send', { body: { phone, purpose: 'LOGIN' } });
    const res = await post<AuthResponse & MfaChallenge>(t, '/auth/otp/verify', { body: { phone, otp: readDevOtp(process.env.STORAGE_PATH as string, u.phone) } });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body.data!;
  }
  async function lockOn(u: FixtureUser): Promise<{ secret: string; codes: string[]; token: string }> {
    const token = (await issueToken(t.app, u)).accessToken;
    const { secret, qrSvg } = (await post<MfaSetup>(t, '/auth/mfa/start', { token })).body.data!;
    assert.match(qrSvg, /<svg/);
    assert.equal((await post(t, '/auth/mfa/enable', { token, body: { code: '000000' } })).body.error?.code, 'MFA_INVALID');
    const on = await post<{ backupCodes: string[] }>(t, '/auth/mfa/enable', { token, body: { code: totpAt(secret, totpStep() - 1) } });
    assert.equal(on.status, 200, JSON.stringify(on.body));
    await t.db('rate_limits').delete();
    return { secret, codes: on.body.data!.backupCodes, token };
  }

  test('OTP alone no longer opens the panel; OTP and the app code do, and each code works once', async () => {
    const admin = await createStaff(t.db, 'ADMIN');
    const { secret } = await lockOn(admin);
    const step1 = await otpLogin(admin);
    assert.equal(step1.mfa, 'CODE');
    assert.equal(step1.accessToken, undefined);
    assert.equal((await get(t, '/admin/dashboard', { token: step1.ticket })).status, 401, 'the ticket is not a session');

    const code = totpAt(secret, totpStep());
    const ok = await post<AuthResponse>(t, '/auth/mfa/verify', { body: { ticket: step1.ticket, code } });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal((await get(t, '/admin/dashboard', { token: ok.body.data!.accessToken })).status, 200);
    assert.equal((await post(t, '/auth/mfa/verify', { body: { ticket: step1.ticket, code } })).body.error?.code, 'MFA_INVALID', 'replay');
  });

  test('guessing stops after five tries, also with new tickets', async () => {
    const admin = await createStaff(t.db, 'ADMIN');
    const { secret } = await lockOn(admin);
    const [first, second] = [(await otpLogin(admin)).ticket, (await otpLogin(admin)).ticket];
    for (const ticket of [first, first, first, second, second]) assert.equal((await post(t, '/auth/mfa/verify', { body: { ticket, code: '123456' } })).status, 400);
    const late = await post(t, '/auth/mfa/verify', { body: { ticket: second, code: totpAt(secret, totpStep()) } });
    assert.equal(late.status, 429);
  });

  test('a paper code opens the door once; a made-up ticket never', async () => {
    const admin = await createStaff(t.db, 'ADMIN');
    const { codes, token } = await lockOn(admin);
    assert.equal(codes.length, 8);
    const { ticket } = await otpLogin(admin);
    assert.equal((await post(t, '/auth/mfa/verify', { body: { ticket, code: codes[0]!.toLowerCase() } })).status, 200);
    assert.equal((await post(t, '/auth/mfa/verify', { body: { ticket, code: codes[0] } })).status, 400);
    assert.equal((await get<MfaStatus>(t, '/auth/mfa', { token })).body.data?.backupLeft, 7);
    const forged = `${Buffer.from(JSON.stringify({ uid: admin.id, use: 'mfa', exp: Date.now() + 9e5 })).toString('base64url')}.${'x'.repeat(43)}`;
    assert.equal((await post(t, '/auth/mfa/verify', { body: { ticket: forged, code: codes[1] } })).body.error?.code, 'MFA_TICKET_EXPIRED');
    assert.ok(!JSON.stringify(await t.db('staff_mfa_backup_codes').select()).includes(codes[1]!.replace('-', '')), 'only hashes are kept');
  });

  test('made compulsory: the next login sets it up before the panel opens; customers and riders are not asked', async () => {
    const admin = await createStaff(t.db, 'ADMIN');
    await setSetting(t.db, () => t.cache.delPrefix(''), 'staff_mfa_required', 'ADMIN');
    const step1 = await otpLogin(admin);
    assert.equal(step1.mfa, 'SETUP');
    const { secret } = (await post<MfaSetup>(t, '/auth/mfa/setup', { body: { ticket: step1.ticket } })).body.data!;
    const done = await post<AuthResponse & { backupCodes: string[] }>(t, '/auth/mfa/setup/confirm', { body: { ticket: step1.ticket, code: totpAt(secret, totpStep()) } });
    assert.equal(done.status, 200, JSON.stringify(done.body));
    assert.equal(done.body.data!.backupCodes.length, 8);
    const off = await post(t, '/auth/mfa/disable', { token: done.body.data!.accessToken, body: { code: done.body.data!.backupCodes[0] } });
    assert.equal(off.status, 422, 'cannot be turned off while it is compulsory');
    for (const u of [await createCustomer(t.db), await createStaff(t.db, 'DELIVERY_BOY'), await createStaff(t.db, 'SUPERVISOR')]) assert.ok((await otpLogin(u)).accessToken);
  });

  test('lost phone: the owner clears it for a supervisor; nobody clears the owner’s from the web', async () => {
    const owner = await createStaff(t.db, 'ADMIN');
    const sup = await createStaff(t.db, 'SUPERVISOR');
    await lockOn(sup);
    const token = (await issueToken(t.app, owner)).accessToken;
    assert.equal((await post(t, `/admin/staff/${owner.id}/mfa-reset`, { token })).status, 403);
    assert.ok([200, 201].includes((await post(t, `/admin/staff/${sup.id}/mfa-reset`, { token })).status));
    assert.ok((await otpLogin(sup)).accessToken);
  });
});
