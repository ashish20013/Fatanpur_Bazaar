import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createTestApp, get, patch, post, put, type TestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCustomer, createStaff, grantPermission, issueToken, uniquePhone } from '../helpers/fixtures';
import { ActivityService } from '../../src/modules/activity/activity.service';

interface Row {
  actorId: number | null;
  actorRole: string | null;
  actorPhone: string | null;
  method: string;
  route: string;
  status: number;
  platform: string | null;
  body: Record<string, unknown> | null;
}

/**
 * v2 P2.3 — the activity trail. Every write by anyone lands in activity_logs; only the GLOBAL admin
 * reads it; secrets never reach it.
 */
describe('activity log', () => {
  let t: TestApp;
  let activity: ActivityService;
  const rows = async (): Promise<Array<Record<string, unknown>>> => {
    await activity.drain();
    return (await t.db('activity_logs').orderBy('id')) as Array<Record<string, unknown>>;
  };

  before(async () => {
    t = await createTestApp();
    activity = t.app.get(ActivityService);
  });
  after(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
  });

  test('ACT-01: a customer write is logged with actor, role, route pattern, status, platform; reads are not', async () => {
    const c = await createCustomer(t.db);
    const { accessToken } = await issueToken(t.app, c, 'ANDROID');
    await get(t, '/users/me', { token: accessToken });
    const r = await patch(t, '/users/me', { token: accessToken, body: { name: 'रमेश' }, headers: { 'x-platform': 'ANDROID' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const all = await rows();
    const mine = all.filter((x) => x.actor_id === c.id);
    assert.equal(mine.length, 1, JSON.stringify(all));
    const row = mine[0] as Record<string, unknown>;
    assert.equal(row.method, 'PATCH');
    assert.equal(row.route, '/v1/users/me');
    assert.equal(row.status, 200);
    assert.equal(row.actor_role, 'CUSTOMER');
    assert.equal(row.platform, 'android');
    assert.ok(row.ip_address);
    const body = typeof row.body_json === 'string' ? JSON.parse(row.body_json) : row.body_json;
    assert.deepEqual(body, { name: 'रमेश' });
  });

  test('ACT-02: OTP send/verify are logged without the code; phone is masked', async () => {
    const phone = uniquePhone();
    await post(t, '/auth/otp/send', { body: { phone, purpose: 'LOGIN' } });
    await post(t, '/auth/otp/verify', { body: { phone, otp: '123456' } });
    const all = await rows();
    const auth = all.filter((x) => String(x.route).startsWith('/v1/auth/'));
    assert.equal(auth.length, 2, JSON.stringify(all.map((x) => x.route)));
    for (const r of auth) {
      const text = JSON.stringify(r.body_json);
      assert.ok(!text.includes('123456'), 'OTP must never be stored');
      assert.ok(!text.includes(phone), 'full phone must never be stored');
      assert.ok(text.includes('XXXX'), text);
      assert.equal(r.actor_id, null);
    }
  });

  test('ACT-03: a refused request (guard 403) is logged too', async () => {
    const c = await createCustomer(t.db);
    const { accessToken } = await issueToken(t.app, c);
    const r = await put(t, '/admin/settings', { token: accessToken, body: { changes: { delivery_fee: '1.00' } } });
    assert.equal(r.status, 403);
    const row = (await rows()).find((x) => x.route === '/v1/admin/settings');
    assert.ok(row, 'refused admin write must be in the trail');
    assert.equal(row.status, 403);
    assert.equal(row.actor_id, c.id);
  });

  test('ACT-04: secrets in a body are dropped, long strings cut, phone fields masked', async () => {
    const owner = await createStaff(t.db, 'ADMIN', {});
    const { accessToken } = await issueToken(t.app, owner);
    // Endpoint result does not matter — the trail records whatever was sent.
    await post(t, '/admin/staff', {
      token: accessToken,
      body: { phone: '9876543210', role: 'SUPERVISOR', name: 'x', password: 'hunter2', token: 'abc', accountNumber: '123456789012', photo: 'A'.repeat(5000) },
    });
    const row = (await rows()).find((x) => x.route === '/v1/admin/staff');
    assert.ok(row);
    const text = JSON.stringify(row.body_json);
    for (const bad of ['hunter2', '"abc"', '123456789012', '9876543210', 'A'.repeat(300)]) assert.ok(!text.includes(bad), `${bad} leaked: ${text}`);
    assert.ok(text.includes('9876XXXX10'));
    assert.equal(row.actor_role, 'GLOBAL_ADMIN');
  });

  test('ACT-05: only the GLOBAL admin can read the trail — customer, supervisor, scoped admin (even with audit.view) → 403', async () => {
    const owner = await createStaff(t.db, 'ADMIN', {});
    const scoped = await createStaff(t.db, 'ADMIN', { globalAdmin: false });
    await grantPermission(t.db, scoped.id, 'audit.view', true, owner.id);
    const sup = await createStaff(t.db, 'SUPERVISOR', {});
    const c = await createCustomer(t.db);
    t.cache.delPrefix('');
    for (const u of [c, sup, scoped]) {
      const { accessToken } = await issueToken(t.app, u);
      const r = await get(t, '/admin/activity-logs', { token: accessToken });
      assert.equal(r.status, 403, `${u.role} → ${r.status}`);
    }
    const { accessToken } = await issueToken(t.app, owner);
    assert.equal((await get(t, '/admin/activity-logs', { token: accessToken })).status, 200);
  });

  test('ACT-06: search by phone digits, role, date range, method and status class', async () => {
    const owner = await createStaff(t.db, 'ADMIN', {});
    const a = await createCustomer(t.db);
    const b = await createCustomer(t.db);
    const ta = (await issueToken(t.app, a)).accessToken;
    const tb = (await issueToken(t.app, b)).accessToken;
    await patch(t, '/users/me', { token: ta, body: { name: 'A' } });
    await patch(t, '/users/me', { token: tb, body: { name: 'B' } });
    await put(t, '/admin/settings', { token: ta, body: { changes: {} } }); // 403
    await activity.drain();
    const tok = (await issueToken(t.app, owner)).accessToken;
    const q = async (qs: string): Promise<Row[]> => {
      const r = await get<Row[]>(t, `/admin/activity-logs?${qs}`, { token: tok });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      return r.body.data ?? [];
    };
    const byA = await q(`phone=${a.phone.slice(-6)}`);
    assert.equal(byA.length, 2);
    assert.ok(byA.every((x) => x.actorId === a.id));
    assert.ok(byA.every((x) => x.actorPhone?.includes('XXXX')), 'phone masked in the result');
    assert.equal((await q(`phone=${a.phone.slice(-6)}&status=4xx`)).length, 1);
    assert.equal((await q('role=CUSTOMER&method=PATCH')).length, 2);
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    assert.ok((await q(`from=${today}&to=${today}`)).length >= 3);
    assert.equal((await q('from=2001-01-01&to=2001-01-02')).length, 0);
    assert.equal((await q('route=users/me')).length, 2);
    assert.equal((await q('phone=12')).length, 0, 'fewer than 4 digits matches nobody');
  });

  test('ACT-07: retention purge removes only rows older than the window (min 30 days)', async () => {
    const base = { method: 'POST', route: '/v1/x', path: '/v1/x', status: 200 };
    await t.db('activity_logs').insert([
      { ...base, created_at: t.db.raw('NOW() - INTERVAL 200 DAY') },
      { ...base, created_at: t.db.raw('NOW() - INTERVAL 40 DAY') },
      { ...base, created_at: t.db.raw('NOW() - INTERVAL 1 DAY') },
    ]);
    assert.equal(await activity.purge(180), 1);
    assert.equal(await activity.purge(5), 1, 'a 5-day setting is clamped to 30 days');
    assert.equal(Number((await t.db('activity_logs').count({ n: '*' }).first())?.n), 1);
  });

  test('ACT-08: retention setting is owner-only; audit-log search accepts date + phone filters', async () => {
    const owner = await createStaff(t.db, 'ADMIN', {});
    const scoped = await createStaff(t.db, 'ADMIN', { globalAdmin: false });
    await grantPermission(t.db, scoped.id, 'settings.manage', true, owner.id);
    await grantPermission(t.db, scoped.id, 'audit.view', true, owner.id);
    t.cache.delPrefix('');
    const st = (await issueToken(t.app, scoped)).accessToken;
    assert.equal((await put(t, '/admin/settings', { token: st, body: { changes: { activity_log_retention_days: '30' } } })).status, 403);
    const ot = (await issueToken(t.app, owner)).accessToken;
    assert.equal((await put(t, '/admin/settings', { token: ot, body: { changes: { activity_log_retention_days: '90' } } })).status, 200);
    // the owner's settings change is in the business audit log, findable by the owner's phone + today
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    const r = await get<Array<{ action: string }>>(t, `/admin/audit-logs?phone=${owner.phone.slice(-10)}&from=${today}&to=${today}`, { token: st });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.ok((r.body.data ?? []).length >= 1, JSON.stringify(r.body));
    const none = await get<unknown[]>(t, `/admin/audit-logs?phone=${owner.phone.slice(-10)}&from=2001-01-01&to=2001-01-01`, { token: st });
    assert.equal((none.body.data ?? []).length, 0);
  });

  test('ACT-09: a body with half an emoji leaves its record like any other', async () => {
    const c = await createCustomer(t.db);
    const { accessToken } = await issueToken(t.app, c);
    await patch(t, '/users/me', { token: accessToken, body: { name: `${'र'.repeat(20)}\ud83d` } });
    await patch(t, '/users/me', { token: accessToken, body: { name: 'राम', note: `${'क'.repeat(299)}🙏` } });
    assert.equal((await rows()).filter((r) => r.route === '/v1/users/me').length, 2);
  });
});
