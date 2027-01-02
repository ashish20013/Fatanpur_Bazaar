import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { get, patch, post, type TestApp, createTestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCustomer, createStaff, grantPermission, issueToken, setSetting } from '../helpers/fixtures';

/**
 * v2 P2.1 — SELLER / WORKER / rider applications. The invariant under test: an application never
 * sets a role; only an admin approval does, with an audit row, and the applicant's old tokens die.
 */
describe('partners', () => {
  let t: TestApp;
  // v2 P7c — a shop applies with its KYC (pin + bank); the other roles ignore `shop`.
  const shop = { address: 'Main road, Fatanpur Bazaar', pin: { lat: 25.742, lng: 81.954 }, bank: { holder: 'Ram Kumar', account: '123456789012', ifsc: 'SBIN0001234' } };
  const body = { requestedRole: 'SELLER', fullName: 'Ram Kirana', businessName: 'Ram General Store', villageText: 'Fatanpur', shop };
  const turnOn = async (on = true): Promise<void> => setSetting(t.db, () => t.cache.delPrefix(''), 'feature_partner_apply_enabled', on ? '1' : '0');

  before(async () => {
    t = await createTestApp();
  });
  after(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
  });

  test('PART: while the feature is OFF the apply endpoint does not exist (404)', async () => {
    await turnOn(false); // settings are seed rows — resetDb keeps them, so state it explicitly
    const c = await createCustomer(t.db);
    const { accessToken } = await issueToken(t.app, c);
    const res = await post(t, '/partners/applications', { token: accessToken, body });
    assert.equal(res.status, 404);
  });

  test('PART: applying creates a PENDING row and does NOT change the role — even with a smuggled role field', async () => {
    await turnOn();
    const c = await createCustomer(t.db);
    const { accessToken } = await issueToken(t.app, c);
    const res = await post(t, '/partners/applications', { token: accessToken, body: { ...body, role: 'ADMIN', userId: 1 } });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const u = await t.db('users').where({ id: c.id }).first('role');
    assert.equal(u.role, 'CUSTOMER');
    const rows = await t.db('partner_applications').where({ user_id: c.id });
    assert.equal(rows.length, 1);
    assert.equal(rows[0].status, 'PENDING');
    assert.equal(rows[0].requested_role, 'SELLER');
  });

  test('PART: a second PENDING application from the same customer is refused (409)', async () => {
    await turnOn();
    const c = await createCustomer(t.db);
    const { accessToken } = await issueToken(t.app, c);
    assert.equal((await post(t, '/partners/applications', { token: accessToken, body })).status, 201);
    const again = await post(t, '/partners/applications', { token: accessToken, body: { ...body, requestedRole: 'WORKER' } });
    assert.equal(again.status, 409);
  });

  test('PART: requesting ADMIN / SUPERVISOR through the form is rejected by validation', async () => {
    await turnOn();
    const c = await createCustomer(t.db);
    const { accessToken } = await issueToken(t.app, c);
    for (const r of ['ADMIN', 'SUPERVISOR', 'CUSTOMER']) {
      const res = await post(t, '/partners/applications', { token: accessToken, body: { ...body, requestedRole: r } });
      assert.equal(res.status, 400, `${r} → ${res.status}`);
    }
    assert.equal(await t.db('partner_applications').count({ n: '*' }).first().then((x) => Number(x?.n)), 0);
  });

  test('PART: C292 — a rider may open a shop too, but not become a rider twice', async () => {
    await turnOn();
    const rider = await createStaff(t.db, 'DELIVERY_BOY');
    const { accessToken } = await issueToken(t.app, rider);
    assert.equal((await post(t, '/partners/applications', { token: accessToken, body: { ...body, requestedRole: 'DELIVERY_BOY' } })).status, 409);
    assert.equal((await post(t, '/partners/applications', { token: accessToken, body })).status, 201);
  });

  test('PART: a customer cannot approve applications', async () => {
    await turnOn();
    const c = await createCustomer(t.db);
    const { accessToken } = await issueToken(t.app, c);
    await post(t, '/partners/applications', { token: accessToken, body });
    const app = await t.db('partner_applications').first('id');
    const res = await post(t, `/admin/partners/${app.id}/approve`, { token: accessToken, body: {} });
    assert.equal(res.status, 403);
    assert.equal((await t.db('users').where({ id: c.id }).first('role')).role, 'CUSTOMER');
  });

  test('PART: a scoped admin without partners.review is refused; with it, allowed', async () => {
    await turnOn();
    const c = await createCustomer(t.db);
    const { accessToken: ct } = await issueToken(t.app, c);
    await post(t, '/partners/applications', { token: ct, body });
    const app = await t.db('partner_applications').first('id');
    const scoped = await createStaff(t.db, 'ADMIN', { globalAdmin: false });
    const { accessToken: st } = await issueToken(t.app, scoped);
    assert.equal((await get(t, '/admin/partners', { token: st })).status, 403);
    const owner = await createStaff(t.db, 'ADMIN', {});
    await grantPermission(t.db, scoped.id, 'partners.review', true, owner.id);
    t.cache.delPrefix('');
    const list = await get<{ items: { id: number; status: string }[] }>(t, '/admin/partners', { token: st });
    assert.equal(list.status, 200);
    assert.equal(list.body.data?.items[0]?.id, app.id);
  });

  test('PART: C237 — a rider is approved only after the papers the panel asks for; then he may ask for a second kind of work', async () => {
    await turnOn();
    await setSetting(t.db, () => t.cache.delPrefix(''), 'rider_docs_required', 'AADHAAR');
    const c = await createCustomer(t.db);
    const ct = (await issueToken(t.app, c)).accessToken;
    const id = (await post<{ id: number }>(t, '/partners/applications', { token: ct, body: { ...body, requestedRole: 'DELIVERY_BOY' } })).body.data!.id;
    const ot = (await issueToken(t.app, await createStaff(t.db, 'ADMIN', { globalAdmin: true }))).accessToken;
    const approve = () => post(t, `/admin/partners/${id}/approve`, { token: ot, body: {} });
    assert.equal((await approve()).status, 422, 'no paper');
    const [doc] = (await t.db('kyc_documents').insert({ user_id: c.id, kind: 'AADHAAR', doc_no: '4381', file_path: 'x', file_mime: 'image/jpeg', file_size: 1, status: 'PENDING' })) as [number];
    assert.equal((await approve()).status, 422, 'sent but not looked at');
    await t.db('kyc_documents').where({ id: doc }).update({ status: 'ACCEPTED' });
    await t.db('users').where({ id: c.id }).update({ name: null });
    assert.equal((await approve()).status, 201);
    assert.equal((await t.db('users').where({ id: c.id }).first('name')).name, body.fullName, 'the name on his form becomes his name');
    const now = (await issueToken(t.app, { ...c, role: 'DELIVERY_BOY' } as typeof c)).accessToken;
    const again = await post(t, '/partners/applications', { token: now, body: { ...body, requestedRole: 'WORKER' } });
    assert.equal(again.status, 201, JSON.stringify(again.body));
    const twice = await post(t, '/partners/applications', { token: now, body: { ...body, requestedRole: 'DELIVERY_BOY' } });
    assert.equal(twice.status, 409, 'he is a rider already');
  });

  test('PART: approval changes the role, writes audit, revokes old sessions, and is final', async () => {
    await turnOn();
    const c = await createCustomer(t.db);
    const { accessToken: ct, refreshToken } = await issueToken(t.app, c);
    await post(t, '/partners/applications', { token: ct, body: { ...body, requestedRole: 'DELIVERY_BOY' } });
    const app = await t.db('partner_applications').first('id');
    const owner = await createStaff(t.db, 'ADMIN', {});
    const { accessToken: ot } = await issueToken(t.app, owner);

    const res = await post(t, `/admin/partners/${app.id}/approve`, { token: ot, body: { note: 'docs ok' } });
    assert.equal(res.status, 201, JSON.stringify(res.body));

    assert.equal((await t.db('users').where({ id: c.id }).first('role')).role, 'DELIVERY_BOY');
    assert.ok(await t.db('staff_profiles').where({ user_id: c.id }).first('user_id'), 'rider gets a staff profile');
    const audit = await t.db('audit_logs').where({ action: 'partner.approve', entity_id: String(c.id) }).first('actor_id');
    assert.equal(audit?.actor_id, owner.id);
    const live = await t.db('auth_sessions').where({ user_id: c.id }).whereNull('revoked_at').count({ n: '*' }).first();
    assert.equal(Number(live?.n), 0, 'every old session revoked');
    const refresh = await post(t, '/auth/refresh', { body: { refreshToken } });
    assert.ok(refresh.status === 401 || refresh.status === 403, `old refresh token must die, got ${refresh.status}`);

    const twice = await post(t, `/admin/partners/${app.id}/approve`, { token: ot, body: {} });
    assert.equal(twice.status, 409);
  });

  test('PART: rejection keeps the customer a customer and records the reason', async () => {
    await turnOn();
    const c = await createCustomer(t.db);
    const { accessToken: ct } = await issueToken(t.app, c);
    await post(t, '/partners/applications', { token: ct, body });
    const app = await t.db('partner_applications').first('id');
    const owner = await createStaff(t.db, 'ADMIN', {});
    const { accessToken: ot } = await issueToken(t.app, owner);
    assert.equal((await post(t, `/admin/partners/${app.id}/reject`, { token: ot, body: { note: 'FSSAI nahi' } })).status, 201);
    assert.equal((await t.db('users').where({ id: c.id }).first('role')).role, 'CUSTOMER');
    const mine = await get<{ status: string; reviewNote: string }[]>(t, '/partners/applications/mine', { token: ct });
    assert.equal(mine.body.data?.[0]?.status, 'REJECTED');
    assert.equal(mine.body.data?.[0]?.reviewNote, 'FSSAI nahi');
    // A new application is allowed after a decision.
    assert.equal((await post(t, '/partners/applications', { token: ct, body })).status, 201);
  });

  test("PART: a customer can withdraw only their own PENDING application", async () => {
    await turnOn();
    const a = await createCustomer(t.db);
    const b = await createCustomer(t.db);
    const { accessToken: at } = await issueToken(t.app, a);
    const { accessToken: bt } = await issueToken(t.app, b);
    await post(t, '/partners/applications', { token: at, body });
    const app = await t.db('partner_applications').first('id');
    assert.equal((await patch(t, `/partners/applications/${app.id}/withdraw`, { token: bt })).status, 404);
    assert.equal((await patch(t, `/partners/applications/${app.id}/withdraw`, { token: at })).status, 200);
    assert.equal((await t.db('partner_applications').where({ id: app.id }).first('status')).status, 'WITHDRAWN');
  });

  test('PART: C292 — an old form for work he has been given meanwhile is refused; a form for other work adds to what he has', async () => {
    await turnOn();
    const c = await createCustomer(t.db);
    const { accessToken: ct } = await issueToken(t.app, c);
    await post(t, '/partners/applications', { token: ct, body: { ...body, requestedRole: 'DELIVERY_BOY' } });
    const app = await t.db('partner_applications').first('id');
    await t.db('users').where({ id: c.id }).update({ role: 'DELIVERY_BOY' }); // given in between
    t.cache.delPrefix('');
    const owner = await createStaff(t.db, 'ADMIN', {});
    const { accessToken: ot } = await issueToken(t.app, owner);
    const res = await post(t, `/admin/partners/${app.id}/approve`, { token: ot, body: {} });
    assert.equal(res.status, 409);
    await t.db('users').where({ id: c.id }).update({ role: 'SUPERVISOR' });
    t.cache.delPrefix('');
    assert.equal((await post(t, `/admin/partners/${app.id}/approve`, { token: ot, body: {} })).status, 201);
    assert.equal((await t.db('users').where({ id: c.id }).first('role')).role, 'SUPERVISOR', 'the higher work stays his main one');
    assert.deepEqual(await t.db('user_roles').where({ user_id: c.id }).pluck('role'), ['DELIVERY_BOY']);
  });
});
