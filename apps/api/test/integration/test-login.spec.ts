import { TEST_LOGIN } from '../helpers/test-login-env';
import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createTestApp, post, type ApiResponse, type TestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { uniquePhone } from '../helpers/fixtures';

/**
 * Staging test logins (owner decision 7 Dec 2026): a fixed code for a few made-up numbers, so the
 * staging site can be tested without an SMS. What must still hold: the code works ONLY for those
 * numbers, staff login still never creates staff, and the code goes through the normal
 * hash / expiry / single-use path.
 */
describe('staging test login', () => {
  let t: TestApp;
  const [custPhone, staffPhone] = TEST_LOGIN.phones;
  const login = async (phone: string, purpose: 'LOGIN' | 'STAFF_LOGIN', otp: string): Promise<ApiResponse<{ user: { role: string } }>> => {
    const sent = await post<{ user: { role: string } }>(t, '/auth/otp/send', { body: { phone, purpose } });
    if (sent.status !== 200) return sent;
    return post<{ user: { role: string } }>(t, '/auth/otp/verify', { body: { phone, otp } });
  };

  before(async () => {
    t = await createTestApp();
  });
  after(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
  });

  test('TL: a test number logs in with the fixed code (as a CUSTOMER) and it is audited', async () => {
    const r = await login(custPhone, 'LOGIN', TEST_LOGIN.otp);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.data?.user.role, 'CUSTOMER');
    const a = await t.db('audit_logs').where({ action: 'login.staging_test_otp' }).first('id');
    assert.ok(a, 'audited');
  });

  test('TL: the fixed code is single-use (replay fails)', async () => {
    assert.equal((await login(custPhone, 'LOGIN', TEST_LOGIN.otp)).status, 200);
    const replay = await post(t, '/auth/otp/verify', { body: { phone: custPhone, otp: TEST_LOGIN.otp } });
    assert.equal(replay.status, 400);
  });

  test('TL: any other number does NOT accept the fixed code', async () => {
    const r = await login(uniquePhone(), 'LOGIN', TEST_LOGIN.otp);
    assert.equal(r.status, 400);
  });

  test('TL: staff login with a test number that is not staff → refused, nothing created', async () => {
    const r = await login(staffPhone, 'STAFF_LOGIN', TEST_LOGIN.otp);
    assert.equal(r.status, 401);
    assert.equal(await t.db('users').where({ phone: `91${staffPhone}` }).first('id'), undefined);
  });

  test('TL: a test number that IS staff gets into staff login with the fixed code', async () => {
    assert.equal((await login(staffPhone, 'LOGIN', TEST_LOGIN.otp)).status, 200);
    await t.db('users').where({ phone: `91${staffPhone}` }).update({ role: 'SUPERVISOR' });
    t.cache.delPrefix('');
    // cooldown between two sends to the same number
    await t.db('otp_requests').where({ phone: `91${staffPhone}` }).update({ created_at: t.db.raw('NOW() - INTERVAL 10 MINUTE') });
    const r = await login(staffPhone, 'STAFF_LOGIN', TEST_LOGIN.otp);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.data?.user.role, 'SUPERVISOR');
  });
});
