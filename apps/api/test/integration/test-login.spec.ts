import { TEST_LOGIN } from '../helpers/test-login-env';
import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createTestApp, get, post, type ApiResponse, type TestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { RideVehiclesService } from '../../src/modules/rides/ride-vehicles.service';
import { setupTestAccounts, TEST_ACCOUNTS } from '../../src/database/seeds/test-accounts';
import { createCategory, issueToken, uniquePhone, type FixtureUser } from '../helpers/fixtures';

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

  test('TL: one ready login for every role; a second run repairs, never doubles', async () => {
    const store = process.env.STORAGE_PATH as string;
    const all = TEST_ACCOUNTS.map((a) => a.phone);
    await createCategory(t.db, { name: 'नल का काम', itemType: 'SERVICE' });
    await t.db('categories').update({ worker_booking: 1 });
    await t.db('work_types').insert(['bijli-mistri', 'nal-mistri'].map((slug) => ({ slug, grp: 'HOME', name: slug, name_hi: slug }))).onConflict('slug').ignore();
    assert.equal((await setupTestAccounts(t.db, all, store)).length, all.length);
    await t.db('users').where({ phone: '916000000007' }).update({ role: 'CUSTOMER' });
    await setupTestAccounts(t.db, all, store);
    assert.equal((await setupTestAccounts(t.db, [], store)).length, 0, 'only numbers from the .env');
    const count = async (x: string): Promise<number> => Number(((await t.db(x).count({ n: '*' })) as { n: number }[])[0]!.n);
    assert.equal(await t.db('users').whereIn('phone', all.map((p) => `91${p}`)).count({ n: '*' }).then((r) => Number(r[0]!.n)), all.length);
    assert.deepEqual([await count('med_stores'), await count('care_centres'), await count('doctor_profiles'), await count('worker_profiles'), await count('ride_vehicles'), await count('med_items')], [1, 2, 1, 1, 2, 3]);
    await t.db('settings').where('key', 'like', 'feature_%').where({ type: 'bool' }).update({ value: '1' });
    t.cache.delPrefix('');
    // bookable straight away: both riders' papers are in order and the worker is on the customer's list
    const vehicles = t.app.get(RideVehiclesService);
    assert.equal((await vehicles.readyRiders('BIKE', undefined, t.db, true)).length, 1);
    assert.deepEqual((await vehicles.readyRiders('AUTO', undefined, t.db, true)).map((r) => r.rideOnly), [true]);
    assert.equal(Number((await t.db('work_ads').count({ n: '*' }))[0]!.n), 2);
    // each opens his own panel, and not another's
    const token = async (phone: string): Promise<string> => {
      const u = (await t.db('users').where({ phone: `91${phone}` }).first('id', 'role', 'name')) as { id: number; role: FixtureUser['role']; name: string };
      return (await issueToken(t.app, { id: u.id, role: u.role, phone, name: u.name })).accessToken;
    };
    const opens: [string, string, number][] = [
      ['6000000001', '/admin/settings', 200],
      ['6000000013', '/admin/settings', 403],
      ['6000000002', '/admin/orders', 200],
      ['6000000003', '/delivery/assignments', 200],
      ['6000000005', '/rider/ride-vehicles', 200],
      ['6000000006', '/seller/home', 200],
      ['6000000007', '/doctor/me', 200],
      ['6000000008', '/worker/home', 200],
      ['6000000004', '/seller/home', 403],
    ];
    for (const [phone, path, status] of opens) assert.equal((await get(t, path, { token: await token(phone) })).status, status, `${phone} ${path}`);
  });
});
