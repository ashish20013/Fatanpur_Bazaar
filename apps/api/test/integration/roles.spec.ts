import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { ROLE_HEADER, type PersonWorks, type Role, type Work, type WorkState } from '@fb/shared-types';
import { createTestApp, get, post, put, type ApiResponse, type TestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCustomer, createStaff, grantPermission, issueToken, setSetting } from '../helpers/fixtures';
import { NotificationService } from '../../src/modules/notifications/notification.service';

/** C292 — one mobile number, several kinds of work; the Global Admin gives and takes them. */
describe('roles: several per person', () => {
  let t: TestApp;
  let owner: string;
  let ownerId: number;
  before(async () => {
    t = await createTestApp();
  });
  after(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
    const o = await createStaff(t.db, 'ADMIN');
    ownerId = o.id;
    owner = (await issueToken(t.app, o)).accessToken;
    await set('feature_partner_apply_enabled', '1');
  });
  const set = (k: string, v: string): Promise<void> => setSetting(t.db, () => t.cache.delPrefix(''), k, v);
  const give = (id: number, work: Work, on = true, token = owner): Promise<ApiResponse<PersonWorks>> => put<PersonWorks>(t, `/admin/people/${id}/works/${work}`, { token, body: { on, reason: 'test' } });
  const stateOf = (r: ApiResponse<PersonWorks>, w: Work): WorkState | undefined => r.body.data?.works.find((x) => x.work === w)?.state;
  const as = (role: Role): Record<string, string> => ({ [ROLE_HEADER]: role });
  const token = async (u: { id: number }): Promise<string> => (await issueToken(t.app, u as never)).accessToken;

  test('a customer becomes rider, worker and seller at once, and each panel answers', async () => {
    const c = await createCustomer(t.db);
    for (const w of ['DELIVERY_BOY', 'WORKER', 'SELLER'] as const) {
      const r = await give(c.id, w);
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal(stateOf(r, w), 'ON');
    }
    const tok = await token(c);
    const me = await get<{ role: Role; roles: Role[] }>(t, '/auth/me', { token: tok });
    assert.equal(me.body.data?.role, 'DELIVERY_BOY', 'the highest one is the main one');
    assert.deepEqual(me.body.data?.roles, ['DELIVERY_BOY', 'SELLER', 'WORKER']);
    assert.equal((await get(t, '/seller/orders', { token: tok })).status, 200, 'an app that names no role still reaches his shop');
    assert.equal((await get(t, '/delivery/assignments', { token: tok, headers: as('DELIVERY_BOY') })).status, 200);
    assert.equal((await get<{ role: Role }>(t, '/auth/me', { token: tok, headers: as('WORKER') })).body.data?.role, 'WORKER');
  });

  test('naming a role he does not hold gives him nothing', async () => {
    const c = await createCustomer(t.db);
    await give(c.id, 'WORKER');
    const tok = await token(c);
    const me = await get<{ role: Role }>(t, '/auth/me', { token: tok, headers: as('ADMIN') });
    assert.equal(me.body.data?.role, 'WORKER');
    assert.equal((await get(t, '/admin/people', { token: tok, headers: as('ADMIN') })).status, 403);
  });

  test('the owner working as a rider is a rider, not the Global Admin', async () => {
    assert.equal(stateOf(await give(ownerId, 'DELIVERY_BOY'), 'DELIVERY_BOY'), 'ON');
    const me = await get<{ role: Role; isGlobalAdmin: boolean }>(t, '/auth/me', { token: owner, headers: as('DELIVERY_BOY') });
    assert.equal(me.body.data?.role, 'DELIVERY_BOY');
    assert.equal(me.body.data?.isGlobalAdmin, false);
    assert.equal((await get<{ role: Role; isGlobalAdmin: boolean }>(t, '/auth/me', { token: owner })).body.data?.isGlobalAdmin, true);
    assert.equal((await give(ownerId, 'ADMIN', false)).status, 403, 'his own admin work cannot be taken');
  });

  test('only the Global Admin may look or change', async () => {
    const [scoped, c] = [await createStaff(t.db, 'ADMIN', { globalAdmin: false }), await createCustomer(t.db)];
    const tok = await token(scoped);
    assert.equal((await get(t, `/admin/people/${c.id}/works`, { token: tok })).status, 403);
    assert.equal((await give(c.id, 'ADMIN', true, tok)).status, 403);
    assert.equal((await give(scoped.id, 'SELLER', true, tok)).status, 403);
    assert.equal((await t.db('user_roles').count({ n: '*' }))[0]!.n, 0);
  });

  test('taken away: the next request is refused, the other work goes on', async () => {
    const c = await createCustomer(t.db);
    await give(c.id, 'DELIVERY_BOY');
    await give(c.id, 'WORKER');
    const tok = await token(c);
    assert.equal((await get(t, '/delivery/assignments', { token: tok })).status, 200);
    assert.equal(stateOf(await give(c.id, 'DELIVERY_BOY', false), 'DELIVERY_BOY'), 'OFF');
    assert.equal((await get(t, '/delivery/assignments', { token: tok, headers: as('DELIVERY_BOY') })).status, 403);
    assert.deepEqual((await get<{ roles: Role[] }>(t, '/auth/me', { token: tok })).body.data?.roles, ['WORKER']);
  });

  test('an admin is made only while the switch is on, starts with the small set, and signs in again', async () => {
    const c = await createCustomer(t.db);
    const tok = await token(c);
    await set('allow_admin_creation', '0');
    assert.equal((await give(c.id, 'ADMIN')).status, 403);
    await set('allow_admin_creation', '1');
    assert.equal(stateOf(await give(c.id, 'ADMIN'), 'ADMIN'), 'ON');
    const sessions = await t.db('auth_sessions').where({ user_id: c.id }).whereNull('revoked_at').count({ n: '*' });
    assert.equal(Number(sessions[0]!.n), 0);
    assert.equal((await get<{ isGlobalAdmin: boolean }>(t, '/auth/me', { token: await token(c) })).body.data?.isGlobalAdmin, false);
    assert.ok(tok);
  });

  test('a doctor needs his papers first; a worker may apply to be one', async () => {
    const c = await createCustomer(t.db);
    await give(c.id, 'WORKER');
    assert.equal((await give(c.id, 'DOCTOR')).status, 422);
    const res = await post(t, '/partners/applications', { token: await token(c), body: { requestedRole: 'DELIVERY_BOY', fullName: 'Ram Kumar', villageText: 'Fatanpur' } });
    assert.equal(res.status, 201, JSON.stringify(res.body));
  });

  test('his shop closes with the role and opens again as it was', async () => {
    const c = await createCustomer(t.db);
    await give(c.id, 'SELLER');
    const shop = await t.db('sellers').where({ user_id: c.id }).first('id', 'status');
    await give(c.id, 'SELLER', false);
    assert.equal((await t.db('sellers').where({ id: shop.id }).first('status')).status, 'PAUSED');
    assert.equal((await t.db('users').where({ id: c.id }).first('role')).role, 'CUSTOMER');
    await give(c.id, 'SELLER');
    const now = await t.db('sellers').where({ user_id: c.id }).select('id', 'status');
    assert.deepEqual(now.map((x) => [x.id, x.status]), [[shop.id, 'ACTIVE']]);
  });

  test('a manager who also delivers cannot sign off his own cash, pay or application; the owner can', async () => {
    const m = await createStaff(t.db, 'ADMIN', { globalAdmin: false });
    for (const p of ['delivery.settle_cod', 'payouts.manage', 'partners.review'] as const) await grantPermission(t.db, m.id, p, true, ownerId);
    const [mt, ct] = [await token(m), await createCustomer(t.db)];
    const cash = (riderId: number, tok: string): Promise<ApiResponse<unknown>> => post(t, '/admin/cod/settle', { token: tok, body: { riderId, amount: '50.00' } });
    for (const u of [m.id, ownerId, ct.id]) {
      assert.equal(stateOf(await give(u, 'DELIVERY_BOY'), 'DELIVERY_BOY'), 'ON');
      await t.db('staff_profiles').where({ user_id: u }).update({ cod_in_hand: '100.00' });
    }
    assert.equal((await cash(m.id, mt)).status, 403);
    assert.equal(Number((await t.db('staff_profiles').where({ user_id: m.id }).first('cod_in_hand')).cod_in_hand), 100);
    assert.ok((await cash(ct.id, mt)).status < 300, 'somebody else’s cash is his job');
    assert.ok((await cash(ownerId, owner)).status < 300, 'the owner has nobody above him');
    const today = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
    assert.equal((await post(t, '/admin/payouts', { token: mt, body: { party: 'RIDER', partyId: m.id, amount: '10.00', method: 'CASH', paidOn: today } })).status, 403);
    const id = (await post<{ id: number }>(t, '/partners/applications', { token: mt, body: { requestedRole: 'WORKER', fullName: 'Ram Kumar', villageText: 'Fatanpur' } })).body.data!.id;
    assert.equal((await post(t, `/admin/partners/${id}/approve`, { token: mt, body: {} })).status, 403);
    assert.equal((await post(t, `/admin/partners/${id}/approve`, { token: owner, body: {} })).status, 201);
  });

  test('C293 at night nothing goes to a phone and nobody can be called; the notice still waits in the list', async () => {
    const c = await createCustomer(t.db);
    await set('feature_support_chat_enabled', '1');
    await set('feature_voice_call_enabled', '1');
    await set('quiet_hours_enabled', '1');
    const hhmm = (min: number): string => new Date(Date.now() + (330 + min) * 60_000).toISOString().slice(11, 16);
    await set('quiet_hours_from', hhmm(-60));
    await set('quiet_hours_till', hhmm(60));
    const n = t.app.get(NotificationService);
    let sent = 0;
    (n as unknown as { fanOut: () => Promise<unknown> }).fanOut = async () => (sent++, { retry: false, phones: 1, browsers: 0, error: null });
    const push = async (type: string): Promise<void> => {
      const id = await n.send({ userId: c.id, type, title: 'x', body: 'y', channels: ['IN_APP', 'PUSH'] });
      await (n as unknown as { deliverPush: (p: { notificationId: number }) => Promise<void> }).deliverPush({ notificationId: id! });
    };
    await push('order.status');
    assert.equal(sent, 0);
    await push('ride.sos');
    assert.equal(sent, 1, 'an SOS wakes people up');
    assert.equal((await n.list(c.id, 1, 10)).total, 2);
    const call = await post(t, `/admin/support/users/${c.id}/call`, { token: owner });
    assert.equal(call.body.error?.data?.reason, 'NIGHT', JSON.stringify(call.body));
    await set('quiet_hours_enabled', '0');
    await push('order.status');
    assert.equal(sent, 2);
  });
});
