import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { ChatView, TalkAdminView, TalkCan, TalkRule, WorkAdCard } from '@fb/shared-types';
import { createTestApp, get, post, put, type TestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCategory, createCustomer, createProduct, createServiceableAddress, createStaff, grantPermission, issueToken, setSetting } from '../helpers/fixtures';
import { ChatService } from '../../src/modules/chat/chat.service';
import { PresenceService } from '../../src/modules/chat/presence.service';
import { TalkService } from '../../src/modules/chat/talk.service';

/** C301 (owner 31 Dec) — who talks to whom is the owner's choice: per service, per category, per person. */
describe('talk rules (C301)', { concurrency: false }, () => {
  let t: TestApp;
  before(async () => {
    t = await createTestApp();
  });
  after(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
    t.app.get(TalkService).forget();
    for (const k of ['feature_support_chat_enabled', 'feature_voice_call_enabled', 'chat_offline_send_enabled']) await setSetting(t.db, () => t.cache.delPrefix(''), k, '1');
  });

  type P = { id: number; token: string };
  const who = async (u: { id: number }): Promise<P> => ({ id: u.id, token: (await issueToken(t.app, u as never)).accessToken });
  const rule = (r: Partial<TalkRule> & Pick<TalkRule, 'service'>): TalkRule => ({ scope: 'ALL', refKey: '', chat: null, call: null, watch: null, handlerId: null, ...r });

  async function stage() {
    const boss = await who(await createStaff(t.db, 'ADMIN', { globalAdmin: true }));
    const [cus, other] = [await who(await createCustomer(t.db)), await who(await createCustomer(t.db))];
    const rider = await who(await createStaff(t.db, 'DELIVERY_BOY', { name: 'Sonu Yadav' }));
    const point = { pickup_lat: 25.74, pickup_lng: 81.95, pickup_label: 'घर', drop_lat: 25.75, drop_lng: 81.95, drop_label: 'बाज़ार' };
    await t.db('rides').insert({ ride_number: 'RD-20261231-0001', customer_id: cus.id, rider_id: rider.id, vehicle_kind: 'BIKE', ...point, pickup_source: 'MAP_PIN', distance_m: 1000, straight_m: 900, distance_kind: 'STRAIGHT', rate_per_km: '8.00', min_fare: '20.00', fare: '20.00', commission_pct: '0.00', rider_share: '20.00', pay_method: 'WALLET', amount_paid: '20.00', status: 'ACCEPTED', ride_otp: '1234' });
    const set = (r: TalkRule, token = boss.token) => put(t, '/admin/talk-rules', { token, body: r });
    const can = async (p: P, what = 'ride', ref = 'RD-20261231-0001'): Promise<TalkCan> => (await get<TalkCan>(t, `/chats/can/${what}/${ref}`, { token: p.token })).body.data!;
    const open = (p: P) => post<ChatView>(t, '/chats/ride/RD-20261231-0001', { token: p.token });
    const say = (p: P, id: number, body = 'नमस्ते') => post(t, `/chats/${id}/messages`, { token: p.token, body: { body } });
    return { boss, cus, other, rider, set, can, open, say };
  }

  test('TALK-01 service → category → person; the server refuses what the button does not show; a stranger learns nothing', async () => {
    const s = await stage();
    assert.deepEqual([await s.can(s.cus), await s.can(s.rider), await s.can(s.other)], [{ chat: true, call: true }, { chat: true, call: true }, { chat: false, call: false }]);
    assert.equal((await s.open(s.other)).status, 404);
    const id = (await s.open(s.cus)).body.data!.id;
    assert.equal((await s.say(s.cus, id)).status, 201);

    assert.equal((await s.set(rule({ service: 'RIDE', call: 'OFF' }))).status, 200);
    assert.deepEqual(await s.can(s.cus), { chat: true, call: false });
    assert.equal((await post(t, `/chats/${id}/call`, { token: s.cus.token, body: {} })).status, 409);

    assert.equal((await s.set(rule({ service: 'RIDE', scope: 'CATEGORY', refKey: 'BIKE', chat: 'OFF' }))).status, 200);
    assert.deepEqual(await s.can(s.cus), { chat: false, call: false });
    const v = (await get<ChatView>(t, `/chats/${id}`, { token: s.cus.token })).body.data!;
    assert.deepEqual([v.canSend, v.blocked], [false, 'OFF']);
    assert.equal((await s.say(s.cus, id)).status, 409, 'not only the button: the message too');

    assert.equal((await s.set(rule({ service: 'RIDE', scope: 'LISTING', refKey: String(s.rider.id), chat: 'BOTH', call: 'CUSTOMER' }))).status, 200);
    assert.deepEqual([await s.can(s.cus), await s.can(s.rider)], [{ chat: true, call: true }, { chat: true, call: false }], 'this rider has his own rule');

    // everything empty: the rule goes, the category counts again
    assert.equal((await s.set(rule({ service: 'RIDE', scope: 'LISTING', refKey: String(s.rider.id) }))).status, 200);
    assert.equal(await t.db('talk_rules').where({ scope: 'LISTING' }).first('id'), undefined);
    assert.deepEqual(await s.can(s.cus), { chat: false, call: false });
    assert.equal(Number((await t.db('audit_logs').where({ action: 'talk.rule' }).count({ n: '*' }))[0]!.n), 4);
  });

  test('TALK-02 only one side begins: the other may answer once he has been written to', async () => {
    const s = await stage();
    await s.set(rule({ service: 'RIDE', chat: 'CUSTOMER' }));
    assert.deepEqual([(await s.can(s.cus)).chat, (await s.can(s.rider)).chat], [true, false]);
    const r = await s.open(s.rider);
    assert.equal(r.body.data!.blocked, 'THEY_START');
    assert.equal((await s.say(s.rider, r.body.data!.id)).status, 409);
    assert.equal((await s.say(s.cus, r.body.data!.id)).status, 201);
    assert.equal((await s.say(s.rider, r.body.data!.id)).status, 201);
    assert.equal((await s.can(s.rider)).chat, true);
  });

  test('TALK-03 "always": customer care reads along and both are told; back to normal closes it at once; the chosen member of staff is told', async () => {
    const s = await stage();
    const care = await who(await createStaff(t.db, 'SUPERVISOR'));
    await t.db('user_permissions').insert({ user_id: care.id, permission_code: 'support.manage', granted: 1 });
    const id = (await s.open(s.cus)).body.data!.id;
    await s.say(s.cus, id);
    const seen = async (): Promise<number> => (await get(t, `/admin/support/threads/${id}`, { token: s.boss.token })).status;
    assert.equal(await seen(), 404, 'two people talking: nobody looks');
    await s.set(rule({ service: 'RIDE', watch: 'ALWAYS', handlerId: care.id }));
    assert.equal((await s.open(s.cus)).body.data!.watched, true);
    assert.equal(await seen(), 200);
    await s.set(rule({ service: 'RIDE', handlerId: care.id }));
    assert.equal(await seen(), 404);
    // nobody answers: it goes to him, not to everybody
    t.app.get(PresenceService).ping(s.rider.id, false);
    await t.db('conversations').where({ id }).update({ waiting_since: t.db.raw('NOW() - INTERVAL 11 MINUTE') });
    await t.app.get(ChatService).lookAtWaiting();
    const told = async (u: P): Promise<number> => Number((await t.db('notifications').where({ user_id: u.id, type: 'support.escalated' }).count({ n: '*' }))[0]!.n);
    assert.deepEqual([await told(care), await told(s.boss)], [1, 0]);
    assert.equal((await t.db('conversations').where({ id }).first('assigned_to')).assigned_to, care.id);
  });

  test('TALK-04 who may set it: the whole of it only the Global Admin; what makes no sense is refused', async () => {
    const s = await stage();
    const plain = await createStaff(t.db, 'ADMIN', { globalAdmin: false });
    await grantPermission(t.db, plain.id, 'partners.review', true, s.boss.id);
    const admin = await who(plain);
    const sup = await who(await createStaff(t.db, 'SUPERVISOR'));
    assert.equal((await get(t, '/admin/talk-rules', { token: admin.token })).status, 403);
    assert.equal((await s.set(rule({ service: 'RIDE', chat: 'OFF' }), admin.token)).status, 403);
    assert.equal((await s.set(rule({ service: 'RIDE', scope: 'LISTING', refKey: String(s.rider.id), chat: 'OFF' }), admin.token)).status, 200, 'he approves partners: one person');
    for (const p of [sup, s.cus, s.rider]) assert.equal((await s.set(rule({ service: 'RIDE', scope: 'LISTING', refKey: String(s.rider.id), chat: 'BOTH' }), p.token)).status, 403);
    for (const bad of [rule({ service: 'DOCTOR', call: 'BOTH' }), rule({ service: 'DOCTOR', watch: 'ALWAYS' }), rule({ service: 'MED', scope: 'CATEGORY', refKey: '1', chat: 'OFF' }), rule({ service: 'RIDE', refKey: 'BIKE', chat: 'OFF' }), rule({ service: 'RIDE', scope: 'LISTING', refKey: '999999', chat: 'OFF' }), rule({ service: 'RIDE', handlerId: s.cus.id })])
      assert.equal((await s.set(bad)).status, 422, JSON.stringify(bad));
    const v = (await get<TalkAdminView>(t, '/admin/talk-rules', { token: s.boss.token })).body.data!;
    assert.equal(v.people[String(s.rider.id)], 'Sonu Yadav');
    assert.ok(v.categories.RIDE!.length === 6 && v.categories.WORK && v.handlers.length >= 2);
  });

  test('TALK-05 shop ↔ customer: shut as before (C135) until the owner opens it, then only for the order’s own shop and customer', async () => {
    const s = await stage();
    const shop = await who(await createStaff(t.db, 'SELLER' as never, { name: 'Gupta ji' }));
    const other = await who(await createStaff(t.db, 'SELLER' as never, { name: 'Maurya ji' }));
    const [sid] = await t.db('sellers').insert({ name: 'गुप्ता किराना', slug: `g-${Date.now()}`, status: 'ACTIVE', user_id: shop.id, is_default: 0 });
    const [sid2] = await t.db('sellers').insert({ name: 'मौर्य किराना', slug: `m-${Date.now()}`, status: 'ACTIVE', user_id: other.id, is_default: 0 });
    const cat = (await createCategory(t.db)).id;
    const no = await order(s.cus.id, sid!, cat);
    const ref = `${no}.${sid}`;
    assert.deepEqual([await s.can(s.cus, 'shop', ref), await s.can(shop, 'shop', no)], [{ chat: false, call: false }, { chat: false, call: false }]);
    assert.equal((await post(t, `/chats/shop/${ref}`, { token: s.cus.token })).status, 409);
    await s.set(rule({ service: 'ORDER_SHOP', scope: 'CATEGORY', refKey: String(cat), chat: 'BOTH' }));
    assert.deepEqual([await s.can(s.cus, 'shop', ref), await s.can(shop, 'shop', no), await s.can(other, 'shop', no), await s.can(s.other, 'shop', ref), await s.can(s.cus, 'shop', `${no}.${sid2}`)], [{ chat: true, call: false }, { chat: true, call: false }, { chat: false, call: false }, { chat: false, call: false }, { chat: false, call: false }]);
    const c = await post<ChatView>(t, `/chats/shop/${ref}`, { token: s.cus.token });
    assert.equal(c.body.data!.peerName, 'गुप्ता किराना');
    assert.equal((await s.say(s.cus, c.body.data!.id)).status, 201);
    assert.equal((await post<ChatView>(t, `/chats/shop/${no}`, { token: shop.token })).body.data!.id, c.body.data!.id, 'the shop is in the same talk');
    assert.equal((await get(t, `/chats/${c.body.data!.id}`, { token: other.token })).status, 404);
    await t.db('orders').where({ order_number: no }).update({ status: 'DELIVERED' });
    assert.equal((await s.say(s.cus, c.body.data!.id)).status, 422, 'the order is over');
  });

  async function order(customerId: number, sellerId: number, categoryId: number): Promise<string> {
    const pid = (await createProduct(t.db, categoryId)).id;
    const no = 'FB-20261231-0901';
    const [oid] = await t.db('orders').insert({ order_number: no, address_id: await createServiceableAddress(t.db, customerId), customer_id: customerId, order_type: 'DELIVERY', status: 'CONFIRMED', payment_method: 'COD', items_total: '40.00', grand_total: '40.00', ship_name: 'x', ship_phone: '910000000000', ship_line1: 'x', placed_at: t.db.fn.now() });
    await t.db('order_items').insert({ order_id: oid, product_id: pid, product_name: 'Aata', unit: 'KG', unit_value: 1, quantity: 1, unit_price: '40.00', line_total: '40.00', seller_id: sellerId });
    return no;
  }

  test('TALK-06 the cards of the services list say which buttons they have', async () => {
    const s = await stage();
    const talk = t.app.get(TalkService);
    const cards = [{ workerId: 11 } as WorkAdCard, { workerId: s.rider.id } as WorkAdCard];
    const of = (c: WorkAdCard) => ({ partner: c.workerId, category: '7' });
    assert.deepEqual((await talk.buttons('WORK', cards, of)).map((c) => c.talk), [{ chat: true, call: true }, { chat: true, call: true }]);
    await s.set(rule({ service: 'WORK', scope: 'CATEGORY', refKey: '7', call: 'OFF' }));
    await s.set(rule({ service: 'WORK', scope: 'LISTING', refKey: String(s.rider.id), chat: 'PARTNER' }));
    assert.deepEqual((await talk.buttons('WORK', cards, of)).map((c) => c.talk), [{ chat: true, call: false }, { chat: false, call: false }]);
  });
});
