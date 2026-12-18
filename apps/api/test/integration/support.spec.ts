import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { SupportMessage, SupportThreadRow, SupportThreadView } from '@fb/shared-types';
import { get, patch, post, type TestApp, createTestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCustomer, createStaff, issueToken, setSetting } from '../helpers/fixtures';
import { cleanBody } from '../../src/modules/support/support.service';

/** v2 P6a — customer care chat (MASTER §9.1, C127). */
describe('support chat (P6a)', () => {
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
  const on = (): Promise<void> => setSetting(t.db, () => t.cache.delPrefix(''), 'feature_support_chat_enabled', '1');

  async function people(): Promise<{ adminTok: string; supTok: string; custTok: string; otherTok: string; riderTok: string; custId: number; riderId: number; adminId: number }> {
    const admin = await createStaff(t.db, 'ADMIN', { globalAdmin: true, name: 'Care Didi' });
    const sup = await createStaff(t.db, 'SUPERVISOR');
    const cust = await createCustomer(t.db);
    const other = await createCustomer(t.db);
    const rider = await createStaff(t.db, 'DELIVERY_BOY', { name: 'Sonu' });
    const [adminTok, supTok, custTok, otherTok, riderTok] = await Promise.all([admin, sup, cust, other, rider].map(async (u) => (await issueToken(t.app, u)).accessToken));
    return { adminTok, supTok, custTok, otherTok, riderTok, custId: cust.id, riderId: rider.id, adminId: admin.id };
  }

  test('CHAT-01 flag off → 404; customer writes, customer care sees it (newest + unread), answers; customer sees the answer', async () => {
    const p = await people();
    assert.equal((await post(t, '/support/messages', { token: p.custTok, body: { body: 'namaste' } })).status, 404);
    await on();
    const m1 = await post<SupportMessage>(t, '/support/messages', { token: p.custTok, body: { body: '  aloo kharab nikla\u0000\u202E  ' } });
    assert.equal(m1.status, 201, JSON.stringify(m1.body));
    assert.equal(m1.body.data!.body, 'aloo kharab nikla', 'control and direction characters stripped');
    await post(t, '/support/messages', { token: p.custTok, body: { body: 'photo bhej du?' } });
    const list = await get<SupportThreadRow[]>(t, '/admin/support/threads', { token: p.adminTok });
    assert.equal(list.status, 200);
    const row = list.body.data![0]!;
    assert.equal(row.unreadStaff, 2);
    assert.equal(row.lastPreview, 'photo bhej du?');
    assert.ok(!JSON.stringify(list.body).match(/\b\d{10}\b/), 'no phone number in the hub');
    const th = await get<{ messages: SupportMessage[]; unreadStaff: number }>(t, `/admin/support/threads/${row.id}`, { token: p.adminTok });
    assert.equal(th.body.data!.messages.length, 2);
    const r = await post<SupportMessage>(t, `/admin/support/threads/${row.id}/messages`, { token: p.adminTok, body: { body: 'Ji, badal denge.' } });
    assert.equal(r.status, 201);
    const mine = await get<SupportThreadView>(t, '/support/thread', { token: p.custTok });
    assert.deepEqual(mine.body.data!.messages.map((m) => m.side), ['USER', 'USER', 'STAFF']);
    assert.equal(mine.body.data!.messages[2]!.senderName, undefined, "the customer does not get the staff member's account details");
    assert.equal((await get<{ unread: number }>(t, '/support/unread', { token: p.custTok })).body.data!.unread, 0, 'read on open');
    const n = await t.db('notifications').where({ user_id: p.custId, type: 'support.reply' }).count({ c: '*' });
    assert.equal(Number(n[0]!.c), 1);
  });

  test('CHAT-02 only customer care opens the hub; a customer never sees another thread', async () => {
    const p = await people();
    await on();
    await post(t, '/support/messages', { token: p.custTok, body: { body: 'hello' } });
    const tid = (await t.db('support_threads').first('id')).id as number;
    assert.equal((await get(t, '/admin/support/threads', { token: p.custTok })).status, 403);
    assert.equal((await get(t, `/admin/support/threads/${tid}`, { token: p.supTok })).status, 403, 'supervisor without support.manage');
    await t.db('user_permissions').insert({ user_id: (await t.db('users').where({ role: 'SUPERVISOR' }).first('id')).id, permission_code: 'support.manage', granted: 1 }).catch(() => undefined);
    const other = await get<SupportThreadView>(t, '/support/thread', { token: p.otherTok });
    assert.equal(other.body.data!.messages.length, 0, "another customer's thread is not theirs");
    assert.equal((await post(t, '/support/messages', { token: p.custTok, body: { body: ' \n ' } })).status, 422, 'empty');
    assert.equal(cleanBody('a\n\n\n\nb'), 'a\n\nb');
  });

  test('CHAT-03 customer care starts a chat with a rider; close and assign are audited; rider can answer', async () => {
    const p = await people();
    await on();
    const s = await post<SupportMessage>(t, `/admin/support/users/${p.riderId}/messages`, { token: p.adminTok, body: { body: 'Sonu, FB-1 ka pata dekh lo' } });
    assert.equal(s.status, 201, JSON.stringify(s.body));
    const th = (await get<SupportThreadView>(t, '/support/thread', { token: p.riderTok })).body.data!;
    assert.equal(th.messages[0]!.side, 'STAFF');
    await post(t, '/support/messages', { token: p.riderTok, body: { body: 'ji dekh liya' } });
    const u = await patch<SupportThreadRow>(t, `/admin/support/threads/${th.id}`, { token: p.adminTok, body: { status: 'CLOSED', assignedTo: p.adminId } });
    assert.equal(u.status, 200, JSON.stringify(u.body));
    assert.equal(u.body.data!.status, 'CLOSED');
    assert.equal(u.body.data!.assignedName, 'Care Didi');
    assert.equal(Number((await t.db('audit_logs').where({ action: 'support.update' }).count({ c: '*' }))[0]!.c), 1);
    await post(t, '/support/messages', { token: p.riderTok, body: { body: 'ek aur baat' } });
    assert.equal((await t.db('support_threads').where({ id: th.id }).first('status')).status, 'OPEN', 'a new line reopens it');
    assert.equal((await patch(t, `/admin/support/threads/${th.id}`, { token: p.adminTok, body: { assignedTo: p.custId } })).status, 422, 'assign only to staff');
  });
});
