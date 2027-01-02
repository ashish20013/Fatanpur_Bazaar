import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { AccountActionResult, BlockedNumber, PersonRow } from '@fb/shared-types';
import { createTestApp, del, get, idemKey, post, type TestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCategory, createCustomer, createProduct, createServiceableAddress, createStaff, createVillage, grantPermission, issueToken, readDevOtp } from '../helpers/fixtures';
import { PeopleService } from '../../src/modules/people/people.service';

/** C267 — block or remove anybody at any time; it holds at once, and other people's money and parcels are not lost. */
describe('people: block and remove', () => {
  let t: TestApp;
  let owner: string;
  before(async () => {
    t = await createTestApp();
  });
  after(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
    owner = (await issueToken(t.app, await createStaff(t.db, 'ADMIN'))).accessToken;
  });
  const act = (id: number, what: 'block' | 'unblock' | 'remove', body: object = {}, token = owner): ReturnType<typeof post<AccountActionResult>> => post<AccountActionResult>(t, `/admin/people/${id}/${what}`, { token, body });
  const statusOf = async (id: number): Promise<string> => (await t.db('users').where({ id }).first('status')).status;

  async function order(customerId: number, token: string): Promise<string> {
    const village = await createVillage(t.db, { isActive: true, distanceKm: 2 });
    const addressId = await createServiceableAddress(t.db, customerId, { villageId: village.id });
    const p = await createProduct(t.db, (await createCategory(t.db)).id, { price: '100.00', mrp: '100.00', stockQty: 10 });
    const res = await post<{ orderNumber: string }>(t, '/orders', { token, idempotencyKey: idemKey(), body: { addressId, items: [{ productId: p.id, quantity: 2 }], paymentMethod: 'COD' } });
    assert.equal(res.status, 201, JSON.stringify(res.body.error));
    return res.body.data!.orderNumber;
  }

  test('a blocked customer is out on the very next request, and the OTP does not let him back in', async () => {
    const c = await createCustomer(t.db);
    const { accessToken } = await issueToken(t.app, c);
    assert.equal((await get(t, '/users/me', { token: accessToken })).status, 200);
    await t.db('device_tokens').insert({ user_id: c.id, token: 'phone-1', token_hash: 'a'.repeat(64), platform: 'ANDROID' });

    const res = await act(c.id, 'block', { reason: 'fake orders' });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal((await get(t, '/users/me', { token: accessToken })).body.error?.code, 'ACCOUNT_DISABLED');
    assert.equal(Number((await t.db('device_tokens').where({ user_id: c.id }).first('is_active')).is_active), 0);

    const phone = c.phone.slice(2);
    await post(t, '/auth/otp/send', { body: { phone, purpose: 'LOGIN' } });
    const otp = readDevOtp(process.env.STORAGE_PATH as string, c.phone);
    assert.equal((await post(t, '/auth/otp/verify', { body: { phone, otp } })).body.error?.code, 'ACCOUNT_DISABLED');

    assert.equal((await act(c.id, 'unblock')).status, 200);
    assert.equal(await statusOf(c.id), 'ACTIVE');
  });

  test('a rider blocked in the middle of a job: the order goes back to the others', async () => {
    const c = await createCustomer(t.db);
    const no = await order(c.id, (await issueToken(t.app, c)).accessToken);
    const rider = await createStaff(t.db, 'DELIVERY_BOY', { isAvailable: true });
    assert.equal((await post(t, `/delivery/claim/${no}`, { token: (await issueToken(t.app, rider)).accessToken })).status, 200);

    const res = await act(rider.id, 'block', { reason: 'left the shop' });
    assert.equal(res.body.data?.handedBack, 1, JSON.stringify(res.body));
    assert.deepEqual(res.body.data?.holds, []);
    const other = await createStaff(t.db, 'DELIVERY_BOY', { isAvailable: true });
    assert.equal((await post(t, `/delivery/claim/${no}`, { token: (await issueToken(t.app, other)).accessToken })).status, 200);
  });

  test('a shop closes and opens with its owner’s account; one that was already paused stays paused', async () => {
    const [open, paused] = [await createCustomer(t.db), await createCustomer(t.db)];
    await t.db('users').whereIn('id', [open.id, paused.id]).update({ role: 'SELLER' });
    await t.db('sellers').insert([
      { user_id: open.id, name: 'Open shop', slug: 'open-shop', status: 'ACTIVE' },
      { user_id: paused.id, name: 'Paused shop', slug: 'paused-shop', status: 'PAUSED' },
    ]);
    const shop = async (id: number): Promise<string> => (await t.db('sellers').where({ user_id: id }).first('status')).status;
    for (const u of [open, paused]) await act(u.id, 'block', { reason: 'complaints' });
    assert.equal(await shop(open.id), 'PAUSED');
    for (const u of [open, paused]) await act(u.id, 'unblock');
    assert.equal(await shop(open.id), 'ACTIVE');
    assert.equal(await shop(paused.id), 'PAUSED');
  });

  test('removing takes the person out and keeps the order; a blocked number cannot come back', async () => {
    const c = await createCustomer(t.db, { name: 'Ramesh Kumar' });
    const no = await order(c.id, (await issueToken(t.app, c)).accessToken);
    await t.db('orders').where({ order_number: no }).update({ status: 'DELIVERED' });

    const res = await act(c.id, 'remove', { reason: 'abuse', blockNumber: true, confirm: 'REMOVE' });
    assert.equal(res.body.data?.status, 'DELETED', JSON.stringify(res.body));
    const row = await t.db('users').where({ id: c.id }).first('phone', 'name', 'status');
    assert.deepEqual({ ...row }, { phone: `DEL${c.id}`, name: null, status: 'DELETED' });
    assert.equal((await t.db('orders').where({ order_number: no }).first('ship_name')).ship_name, '-');

    const phone = c.phone.slice(2);
    await post(t, '/auth/otp/send', { body: { phone, purpose: 'LOGIN' } });
    const otp = readDevOtp(process.env.STORAGE_PATH as string, c.phone);
    assert.equal((await post(t, '/auth/otp/verify', { body: { phone, otp } })).body.error?.code, 'ACCOUNT_DISABLED');
    assert.equal((await post(t, '/admin/staff', { token: owner, body: { phone, name: 'Ramesh', role: 'DELIVERY_BOY' } })).status, 409);

    const numbers = await get<BlockedNumber[]>(t, '/admin/people/blocked-numbers', { token: owner });
    assert.ok(!JSON.stringify(numbers.body).includes(phone), 'the list shows a hint, never the number');
    assert.equal((await del(t, `/admin/people/blocked-numbers/${numbers.body.data![0]!.id}`, { token: owner })).status, 200);
    assert.equal((await t.db('blocked_numbers').select()).length, 0);
  });

  test('money still owed: blocked now, removed by the hourly job once it is settled', async () => {
    const c = await createCustomer(t.db);
    await t.db('wallets').where({ user_id: c.id }).update({ balance: '40.00' });
    const res = await act(c.id, 'remove', { reason: 'asked by phone', confirm: 'REMOVE' });
    assert.equal(res.body.data?.status, 'DISABLED');
    assert.deepEqual(res.body.data?.holds, ['WALLET']);
    const people = t.app.get(PeopleService);
    assert.equal(await people.removeWaiting(), 0);
    await t.db('wallets').where({ user_id: c.id }).update({ balance: '0.00' });
    assert.equal(await people.removeWaiting(), 1);
    assert.equal(await statusOf(c.id), 'DELETED');
  });

  test('who may do it: the owner is untouchable, an admin needs the tick, a supervisor only riders', async () => {
    const boss = await t.db('users').where({ is_global_admin: 1 }).first('id');
    const manager = await createStaff(t.db, 'ADMIN', { globalAdmin: false });
    const second = await createStaff(t.db, 'ADMIN', { globalAdmin: false });
    const sup = await createStaff(t.db, 'SUPERVISOR');
    const rider = await createStaff(t.db, 'DELIVERY_BOY');
    const c = await createCustomer(t.db);
    const why = { reason: 'trying it' };
    const m1 = (await issueToken(t.app, manager)).accessToken;
    assert.equal((await act(c.id, 'block', why, m1)).status, 403, 'no permission ticked');
    for (const p of ['customers.manage', 'staff.manage'] as const) await grantPermission(t.db, manager.id, p, true, boss.id);
    t.cache.delPrefix('');
    assert.equal((await act(c.id, 'block', why, m1)).status, 200);
    assert.equal((await act(boss.id, 'block', why, m1)).status, 403);
    assert.equal((await act(second.id, 'block', why, m1)).status, 403);
    assert.equal((await act(manager.id, 'block', why, m1)).status, 403, 'not himself');
    assert.equal((await act(rider.id, 'remove', { ...why, confirm: 'REMOVE' }, m1)).status, 403, 'removing is a permission of its own');
    const s1 = (await issueToken(t.app, sup)).accessToken;
    assert.equal((await act(rider.id, 'block', why, s1)).status, 200);
    assert.equal((await act(manager.id, 'block', why, s1)).status, 403);
    assert.equal((await act(c.id, 'block', why, (await issueToken(t.app, await createCustomer(t.db))).accessToken)).status, 403);
    assert.equal((await act(c.id, 'remove', why)).status, 400, 'needs the confirm word');
  });

  test('one list for everybody, searched by name or number', async () => {
    const c = await createCustomer(t.db, { name: 'Sunita Devi' });
    await createStaff(t.db, 'DELIVERY_BOY', { name: 'Raju Rider' });
    const all = await get<PersonRow[]>(t, '/admin/people?q=Sunita', { token: owner });
    assert.deepEqual(all.body.data?.map((r) => r.id), [c.id]);
    const riders = await get<PersonRow[]>(t, '/admin/people?role=DELIVERY_BOY', { token: owner });
    assert.deepEqual(riders.body.data?.map((r) => r.name), ['Raju Rider']);
    assert.equal((await get(t, '/admin/people?role=NOBODY', { token: owner })).status, 400);
  });
});
