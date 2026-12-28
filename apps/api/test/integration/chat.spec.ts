import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { ChatListItem, ChatView, SupportMessage, SupportThreadRow } from '@fb/shared-types';
import { get, patch, post, type TestApp, createTestApp, idemKey, toReadyForPickup } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCategory, createCustomer, createProduct, createServiceableAddress, createStaff, issueToken, setSetting } from '../helpers/fixtures';
import { cleanBody } from '../../src/modules/chat/chat.service';
import { PresenceService } from '../../src/modules/chat/presence.service';

/** v2 P6a / P6a-2 — chat rules (owner 19 Dec, C127–C133). */
describe('chat (P6a-2)', () => {
  let t: TestApp;
  let presence: PresenceService;
  before(async () => {
    t = await createTestApp();
    presence = t.app.get(PresenceService);
  });
  after(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
    presence.reset();
  });
  const setS = (k: string, v: string): Promise<void> => setSetting(t.db, () => t.cache.delPrefix(''), k, v);
  const on = async (): Promise<void> => {
    await setS('feature_support_chat_enabled', '1');
    await setS('feature_voice_call_enabled', '1');
  };

  async function people(): Promise<{ adminTok: string; supTok: string; custTok: string; otherTok: string; riderTok: string; rider2Tok: string; sellerTok: string; custId: number; riderId: number; adminId: number; sellerUserId: number }> {
    const admin = await createStaff(t.db, 'ADMIN', { globalAdmin: true, name: 'Care Didi' });
    const sup = await createStaff(t.db, 'SUPERVISOR');
    const cust = await createCustomer(t.db);
    const other = await createCustomer(t.db);
    const rider = await createStaff(t.db, 'DELIVERY_BOY', { name: 'Sonu' });
    const rider2 = await createStaff(t.db, 'DELIVERY_BOY', { name: 'Monu' });
    const seller = await createStaff(t.db, 'SELLER' as never, { name: 'Gupta ji' });
    const toks = await Promise.all([admin, sup, cust, other, rider, rider2, seller].map(async (u) => (await issueToken(t.app, u)).accessToken));
    return { adminTok: toks[0]!, supTok: toks[1]!, custTok: toks[2]!, otherTok: toks[3]!, riderTok: toks[4]!, rider2Tok: toks[5]!, sellerTok: toks[6]!, custId: cust.id, riderId: rider.id, adminId: admin.id, sellerUserId: seller.id };
  }

  test('CHAT-01 customer care: online-only, ticks ✓ → ✓✓ → blue, no phone in the hub', async () => {
    const p = await people();
    assert.equal((await get(t, '/chats/support', { token: p.custTok })).status, 404, 'flag off');
    await on();
    const conv = (await get<ChatView>(t, '/chats/support', { token: p.custTok })).body.data!;
    assert.equal(conv.peerName, 'कस्टमर केयर');
    assert.equal(conv.canSend, false, 'customer care offline');
    assert.equal(conv.blocked, 'OFFLINE');
    assert.equal((await post(t, `/chats/${conv.id}/messages`, { token: p.custTok, body: { body: 'namaste' } })).status, 409, 'nothing goes while nobody is online');
    presence.ping(p.adminId, true); // customer care opened the dashboard
    const v = (await get<ChatView>(t, '/chats/support', { token: p.custTok })).body.data!;
    assert.equal(v.peerOnline, true);
    assert.equal(v.canCall, false, 'nobody rings customer care (C240)');
    assert.equal(v.callMe, 'ASK');
    const m = await post<SupportMessage>(t, `/chats/${conv.id}/messages`, { token: p.custTok, body: { body: '  aloo kharab nikla\u0000\u202E ' } });
    assert.equal(m.status, 201, JSON.stringify(m.body));
    assert.equal(m.body.data!.body, 'aloo kharab nikla');
    assert.equal(m.body.data!.mine, true);
    assert.equal(m.body.data!.delivered, false, '✓ only');
    const list = await get<SupportThreadRow[]>(t, '/admin/support/threads', { token: p.adminTok });
    assert.equal(list.body.data![0]!.unreadStaff, 1);
    assert.ok(!JSON.stringify(list.body).match(/\b\d{10}\b/), 'no phone number in the hub');
    await get(t, `/admin/support/threads/${conv.id}`, { token: p.adminTok }); // opened = read
    const after1 = (await get<ChatView>(t, '/chats/support', { token: p.custTok })).body.data!;
    assert.equal(after1.messages[0]!.read, true, 'blue ✓✓');
    // the answer needs the customer online
    assert.equal((await post(t, `/admin/support/threads/${conv.id}/messages`, { token: p.adminTok, body: { body: 'Ji' } })).status, 409, 'customer left the app');
    presence.ping(p.custId, false);
    assert.equal((await post(t, `/admin/support/threads/${conv.id}/messages`, { token: p.adminTok, body: { body: 'Ji' } })).status, 201);
  });

  test('CHAT-02 rider ↔ customer only while his delivery is on; other riders and customers get nothing', async () => {
    const p = await people();
    await on();
    const addressId = await createServiceableAddress(t.db, p.custId);
    const cat = await createCategory(t.db, { vertical: 'GROCERY' });
    const pr = await createProduct(t.db, cat.id, { price: '150.00', stockQty: 5 });
    const o = await post<{ orderNumber: string }>(t, '/orders', { token: p.custTok, idempotencyKey: idemKey(), body: { addressId, items: [{ productId: pr.id, quantity: 1 }], paymentMethod: 'COD' } });
    const no = o.body.data!.orderNumber;
    assert.equal((await post(t, `/chats/order/${no}/rider`, { token: p.riderTok })).status, 404, 'not his order yet');
    await toReadyForPickup(t, p.adminTok, no);
    await post(t, `/admin/orders/${no}/assign`, { token: p.adminTok, body: { riderId: p.riderId } });
    await t.db('delivery_assignments').where({ rider_id: p.riderId }).update({ status: 'ACCEPTED' });
    presence.ping(p.custId, false);
    const c = await post<ChatView>(t, `/chats/order/${no}/rider`, { token: p.riderTok });
    assert.equal(c.status, 200, JSON.stringify(c.body));
    assert.equal(c.body.data!.canCall, true, 'rider → customer call');
    assert.equal((await post(t, `/chats/order/${no}/rider`, { token: p.rider2Tok })).status, 404, 'another rider');
    assert.equal((await post(t, `/chats/order/${no}/rider`, { token: p.otherTok })).status, 404, 'another customer');
    assert.equal((await post(t, `/chats/${c.body.data!.id}/messages`, { token: p.riderTok, body: { body: 'gate par hoon' } })).status, 201);
    assert.equal((await get(t, `/chats/${c.body.data!.id}`, { token: p.otherTok })).status, 404, "a stranger can't read it");
    const mine = await get<ChatListItem[]>(t, `/chats/order/${no}`, { token: p.custTok });
    assert.equal(mine.body.data!.length, 1);
    assert.match(mine.body.data![0]!.peerName, /Sonu/);
    const cv = (await get<ChatView>(t, `/chats/${c.body.data!.id}`, { token: p.custTok })).body.data!;
    assert.equal(cv.canSend, false, 'rider offline');
    assert.equal(cv.canCall, false, 'no call while the rider is offline');
    presence.ping(p.riderId, false);
    assert.equal((await post(t, `/chats/${c.body.data!.id}/messages`, { token: p.custTok, body: { body: 'aa raha hoon' } })).status, 201, 'customer answers');
    // the customer may start it too (owner 19 Dec, C135) — same conversation, and may call
    const fromCustomer = await post<ChatView>(t, `/chats/order/${no}/rider`, { token: p.custTok });
    assert.equal(fromCustomer.status, 200, JSON.stringify(fromCustomer.body));
    assert.equal(fromCustomer.body.data!.id, c.body.data!.id);
    assert.equal(fromCustomer.body.data!.canCall, true, 'customer → rider call while his delivery is on');
    // delivered → the chat ends
    await t.db('orders').where({ order_number: no }).update({ status: 'DELIVERED' });
    const r = await post<unknown>(t, `/chats/${c.body.data!.id}/messages`, { token: p.riderTok, body: { body: 'ek baat' } });
    assert.equal(r.status, 422, 'order over');
    assert.equal((await get<ChatView>(t, `/chats/${c.body.data!.id}`, { token: p.riderTok })).body.data!.blocked, 'ORDER_OVER');
  });

  test('CHAT-03 no seller ↔ customer chat (customer care handles the shop); customer care starts with anyone; close/assign audited', async () => {
    const p = await people();
    await on();
    const addressId = await createServiceableAddress(t.db, p.custId);
    const cat = await createCategory(t.db, { vertical: 'GROCERY' });
    const pr = await createProduct(t.db, cat.id, { price: '150.00', stockQty: 5 });
    const o = await post<{ orderNumber: string }>(t, '/orders', { token: p.custTok, idempotencyKey: idemKey(), body: { addressId, items: [{ productId: pr.id, quantity: 1 }], paymentMethod: 'COD' } });
    const no = o.body.data!.orderNumber;
    const [sid] = await t.db('sellers').insert({ user_id: p.sellerUserId, name: 'Gupta Kirana', slug: 'gupta-kirana-t', is_default: 0, commission_pct: 0, cod_enabled: 1, rating_avg: 0 });
    await t.db('order_items').whereIn('order_id', t.db('orders').where({ order_number: no }).select('id')).update({ seller_id: sid });
    assert.equal((await post(t, `/chats/order/${no}/seller`, { token: p.sellerTok })).status, 404, 'no seller ↔ customer chat (C135)');
    assert.equal((await post(t, `/chats/order/${no}/rider`, { token: p.sellerTok })).status, 404, 'a seller is not the rider');
    // customer care → a rider, any time
    presence.ping(p.riderId, false);
    const s = await post<SupportMessage>(t, `/admin/support/users/${p.riderId}/messages`, { token: p.adminTok, body: { body: 'Sonu, FB-1 dekh lo' } });
    assert.equal(s.status, 201, JSON.stringify(s.body));
    const th = (await get<ChatView>(t, '/chats/support', { token: p.riderTok })).body.data!;
    assert.equal(th.messages[0]!.side, 'STAFF');
    assert.equal(th.messages[0]!.senderName, undefined, "riders/customers don't get staff account details");
    const u = await patch<SupportThreadRow>(t, `/admin/support/threads/${th.id}`, { token: p.adminTok, body: { status: 'CLOSED', assignedTo: p.adminId } });
    assert.equal(u.status, 200, JSON.stringify(u.body));
    assert.equal(u.body.data!.assignedName, 'Care Didi');
    assert.equal(Number((await t.db('audit_logs').where({ action: 'support.update' }).count({ c: '*' }))[0]!.c), 1);
    assert.equal((await get(t, `/admin/support/threads/${th.id}`, { token: p.supTok })).status, 403, 'supervisor without support.manage');
    const [osId] = await t.db('conversations').insert({ kind: 'ORDER_SELLER', ukey: `OS:x:${sid}`, user_id: p.custId, partner_id: p.sellerUserId, seller_id: sid });
    presence.ping(p.custId, false);
    assert.equal((await post(t, `/chats/${osId}/messages`, { token: p.sellerTok, body: { body: 'hello' } })).status, 422, 'an old shop chat stays shut');
    assert.equal((await get(t, `/admin/support/threads/${osId}`, { token: p.adminTok })).status, 404, 'customer care hub = support chats only');
  });

  test('CHAT-04 Global Admin can allow offline chat; calls still need online; text is cleaned', async () => {
    const p = await people();
    await on();
    await setS('chat_offline_send_enabled', '1');
    const conv = (await get<ChatView>(t, '/chats/support', { token: p.custTok })).body.data!;
    assert.equal(conv.canSend, true);
    assert.equal(conv.canCall, false);
    assert.equal((await post(t, `/chats/${conv.id}/messages`, { token: p.custTok, body: { body: 'raat ko likha' } })).status, 201);
    assert.equal((await post(t, `/chats/${conv.id}/messages`, { token: p.custTok, body: { body: ' \n ' } })).status, 422, 'empty');
    assert.equal(cleanBody('a\n\n\n\nb'), 'a\n\nb');
    assert.equal((await post(t, '/presence/ping', { token: p.custTok })).status, 200);
  });
});
