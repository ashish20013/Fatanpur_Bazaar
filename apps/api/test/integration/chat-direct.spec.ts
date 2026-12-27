import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { ChatView, SupportMessage, SupportThreadRow } from '@fb/shared-types';
import { get, post, type TestApp, createTestApp, idemKey } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCategory, createCustomer, createProduct, createServiceableAddress, createStaff, issueToken, setSetting } from '../helpers/fixtures';
import { ChatService } from '../../src/modules/chat/chat.service';
import { PresenceService } from '../../src/modules/chat/presence.service';

/** C229–C232 (owner 27 Dec) — talk to whoever serves you; silence goes to customer care with the whole talk; visitors may write too. */
describe('direct chat, escalation, visitors', () => {
  let t: TestApp;
  before(async () => {
    t = await createTestApp();
  });
  after(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
    t.app.get(PresenceService).reset();
    for (const [k, v] of [['feature_support_chat_enabled', '1'], ['chat_offline_send_enabled', '1']] as const) await setSetting(t.db, () => t.cache.delPrefix(''), k, v);
  });
  const tok = async (u: Parameters<typeof issueToken>[1]): Promise<string> => (await issueToken(t.app, u)).accessToken;
  const look = (): Promise<number> => t.app.get(ChatService).lookAtWaiting();
  const wait = (id: number, min: number) => t.db.raw('UPDATE conversations SET waiting_since = NOW() - INTERVAL ? MINUTE WHERE id = ?', [min, id]);
  async function order(role: 'DELIVERY_BOY' | 'WORKER' = 'DELIVERY_BOY') {
    const c = await createCustomer(t.db);
    const r = await createStaff(t.db, role as never, { name: 'Sonu Yadav' });
    const admin = await createStaff(t.db, 'ADMIN', { globalAdmin: true, name: 'Care Didi' });
    const p = await createProduct(t.db, (await createCategory(t.db, { vertical: 'GROCERY' })).id, { price: '150.00', stockQty: 5 });
    const token = await tok(c);
    const o = await post<{ orderNumber: string }>(t, '/orders', { token, idempotencyKey: idemKey(), body: { addressId: await createServiceableAddress(t.db, c.id), items: [{ productId: p.id, quantity: 1 }], paymentMethod: 'COD' } });
    const no = o.body.data!.orderNumber;
    const id = Number((await t.db('orders').where({ order_number: no }).first('id')).id);
    const assign = () => t.db('delivery_assignments').insert({ order_id: id, rider_id: r.id, status: 'ACCEPTED', offered_at: t.db.fn.now(), accepted_at: t.db.fn.now() });
    return { c: { id: c.id, token }, r: { id: r.id, token: await tok(r) }, admin: { id: admin.id, token: await tok(admin) }, no, id, assign };
  }
  const say = (id: number, token: string, body: string) => post<SupportMessage>(t, `/chats/${id}/messages`, { token, body: { body } });
  const hub = async (token: string, q = ''): Promise<SupportThreadRow[]> => (await get<SupportThreadRow[]>(t, `/admin/support/threads${q}`, { token })).body.data!;

  test('DC-01 customer ↔ the person who took the order (rider or worker); before that a plain sentence, strangers 404', async () => {
    const x = await order('WORKER');
    const early = await post(t, `/chats/order/${x.no}/rider`, { token: x.c.token });
    assert.equal(early.status, 409);
    assert.match(JSON.stringify(early.body), /अभी किसी ने/);
    await x.assign();
    const a = await post<ChatView>(t, `/chats/order/${x.no}/rider`, { token: x.c.token });
    assert.equal(a.status, 200, JSON.stringify(a.body));
    assert.equal((await say(a.body.data!.id, x.c.token, 'भैया कब आओगे?')).status, 201, 'he need not be online');
    const b = await post<ChatView>(t, `/chats/order/${x.no}/rider`, { token: x.r.token });
    assert.deepEqual([b.body.data!.id, b.body.data!.messages.map((m) => [m.side, m.mine])], [a.body.data!.id, [['USER', false]]]);
    const seen = (await get<ChatView>(t, `/chats/${a.body.data!.id}`, { token: x.c.token })).body.data!;
    assert.equal(seen.messages[0]!.read, true, 'blue ticks once he opened it');
    const s = await createCustomer(t.db);
    assert.equal((await get(t, `/chats/${a.body.data!.id}`, { token: await tok(s) })).status, 404);
    assert.equal((await get(t, `/admin/support/threads/${a.body.data!.id}`, { token: x.admin.token })).status, 404, 'two people’s talk is not customer care’s business yet');
    assert.deepEqual(await hub(x.admin.token), []);
  });

  test('DC-02 no answer: 5 minutes → he is reminded once; 10 → customer care has the whole talk, named; care answers in it', async () => {
    const x = await order();
    await x.assign();
    const id = (await post<ChatView>(t, `/chats/order/${x.no}/rider`, { token: x.c.token })).body.data!.id;
    await say(id, x.c.token, 'कहाँ पहुँचे?');
    assert.equal(await look(), 0, 'just asked');
    await wait(id, 6);
    assert.equal(await look(), 1);
    assert.equal(await look(), 0, 'one reminder');
    assert.equal((await t.db('notifications').where({ user_id: x.r.id, type: 'chat.new' })).length, 2, 'the message and the reminder');
    await wait(id, 11);
    assert.equal(await look(), 1);
    assert.equal(await look(), 0);
    const [row] = await hub(x.admin.token, '?status=LATE');
    assert.deepEqual([row!.id, row!.kind, row!.escalated!.who, row!.escalated!.role, row!.escalated!.about, row!.escalated!.open], [id, 'ORDER_RIDER', 'Sonu Yadav', 'Rider', x.no, true]);
    assert.equal((await t.db('escalations').where({ kind: 'CHAT_REPLY', ref_id: id, open_slot: 1 })).length, 1, 'on the chart');
    const th = (await get<SupportThreadRow & ChatView>(t, `/admin/support/threads/${id}`, { token: x.admin.token })).body.data!;
    assert.deepEqual(th.messages.map((m) => m.side), ['USER', 'SYSTEM']);
    assert.equal((await t.db('audit_logs').where({ action: 'support.read_escalated' })).length, 1);
    assert.equal((await t.db('conversation_messages').where({ conversation_id: id, side: 'USER' }).first()).read_at, null, 'care looking on turns no tick blue');
    assert.equal((await post(t, `/admin/support/threads/${id}/messages`, { token: x.admin.token, body: { body: 'सोनू रास्ते में है, 5 मिनट' } })).status, 201);
    for (const u of [x.c, x.r]) assert.equal((await get<ChatView>(t, `/chats/${id}`, { token: u.token })).body.data!.messages.at(-1)!.side, 'STAFF', 'both see it');
    assert.deepEqual(await hub(x.admin.token, '?status=LATE'), []);
    assert.equal((await t.db('escalations').where({ kind: 'CHAT_REPLY', ref_id: id }).first()).resolution, 'CARE_ANSWERED');
  });

  test('DC-03 answered in time → nothing; the order over → nobody is waiting; customer care itself silent → its own alert', async () => {
    const x = await order();
    await x.assign();
    const id = (await post<ChatView>(t, `/chats/order/${x.no}/rider`, { token: x.c.token })).body.data!.id;
    await say(id, x.c.token, 'भैया?');
    await say(id, x.r.token, 'जी, बस 2 मिनट');
    assert.equal((await t.db('conversations').where({ id }).first()).waiting_since, null);
    await say(id, x.c.token, 'ठीक है');
    await wait(id, 30);
    await t.db('orders').where({ id: x.id }).update({ status: 'DELIVERED' });
    assert.equal(await look(), 0);
    assert.equal((await t.db('escalations').where({ kind: 'CHAT_REPLY' })).length, 0);
    const care = (await get<ChatView>(t, '/chats/support', { token: x.c.token })).body.data!.id;
    await say(care, x.c.token, 'पैसा नहीं लौटा');
    await wait(care, 12);
    assert.equal(await look(), 1);
    const [row] = await hub(x.admin.token, '?status=LATE');
    assert.deepEqual([row!.id, row!.escalated!.role, row!.unreadStaff], [care, 'Customer care', 1]);
    assert.equal((await get<ChatView>(t, `/chats/${care}`, { token: x.c.token })).body.data!.messages.length, 1, 'no note about ourselves');
  });

  test('DC-04 a visitor writes under a name; only his own key reads it; care answers; signing in brings it along', async () => {
    const x = await order();
    const key = randomUUID();
    const g = (path: string, init: RequestInit = {}) => fetch(`${t.baseUrl}/v1${path}`, { ...init, headers: { 'content-type': 'application/json', 'x-guest-key': key, ...(init.headers ?? {}) } });
    const data = async <T = { chat: ChatView | null }>(r: Response | Promise<Response>): Promise<T> => ((await (await r).json()) as { data: T }).data;
    const body = (b: unknown) => ({ method: 'POST', body: JSON.stringify(b) });
    assert.deepEqual(await data(g('/chats/guest')), { chat: null });
    assert.equal((await g('/chats/guest', body({ name: '', body: 'नमस्ते' }))).status, 422, 'a name first');
    const r = await g('/chats/guest', body({ name: 'राधेश्याम', body: 'सुवंसा में डिलीवरी है क्या?' }));
    assert.equal(r.status, 200);
    const [row] = await hub(x.admin.token);
    assert.deepEqual([row!.userName, row!.userId, row!.userRole, row!.unreadStaff], ['राधेश्याम', null, 'GUEST', 1]);
    assert.equal(JSON.stringify(await t.db('conversations').where({ id: row!.id }).first()).includes(key), false, 'the key itself is not kept');
    assert.equal((await post(t, `/admin/support/threads/${row!.id}/messages`, { token: x.admin.token, body: { body: 'जी हाँ, 45 मिनट में' } })).status, 201);
    const seen = (await data(g('/chats/guest'))).chat!;
    assert.deepEqual(seen.messages.map((m) => [m.side, m.mine]), [['USER', true], ['STAFF', false]]);
    const other = await fetch(`${t.baseUrl}/v1/chats/guest`, { headers: { 'x-guest-key': randomUUID() } });
    assert.deepEqual(await data(other), { chat: null });
const app = await data<{ chat: ChatView; key?: string }>(fetch(`${t.baseUrl}/v1/chats/guest`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'कमला', body: 'दुकान कब खुलेगी?' }) }));
    assert.match(app.key ?? '', /^[0-9a-f-]{36}$/, 'the app is given a key of its own');
    assert.equal(app.chat.messages.length, 1);
    const mine = await data<ChatView>(g('/chats/support', { headers: { authorization: `Bearer ${x.c.token}` } }));
    assert.deepEqual(mine.messages.map((m) => m.side), ['USER', 'STAFF']);
    assert.deepEqual(await data(g('/chats/guest')), { chat: null }, 'it is his account’s now');
  });

  test('DC-05 patient ↔ doctor while the consultation is confirmed; nobody else, and not after it', async () => {
    const [pat, doc, other] = [await createCustomer(t.db), await createStaff(t.db, 'DOCTOR' as never, { name: 'Dr Asha Verma' }), await createCustomer(t.db)];
    await t.db('doctor_profiles').insert({ user_id: doc.id, display_name: 'Dr Asha Verma', qualification: 'MBBS', speciality: 'GP', reg_no: 'UPMC-1', council: 'UP Medical Council', fee: '100.00', is_listed: 1, is_available: 1, verified_at: t.db.fn.now() });
    const [slot] = await t.db('doctor_slots').insert({ doctor_id: doc.id, slot_date: '2030-01-05', start_time: '10:00:00', end_time: '10:15:00' });
    const no = 'DC-20300105-0001';
    await t.db('consultations').insert({ consult_number: no, patient_id: pat.id, doctor_id: doc.id, slot_id: slot, slot_date: '2030-01-05', start_time: '10:00:00', end_time: '10:15:00', status: 'CONFIRMED', patient_name: 'Ramu', patient_age: 40, patient_gender: 'M', problem_text: 'bukhar', consent_at: t.db.fn.now(), consent_version: 'v1', fee: '100.00', commission_pct: '0.00', doctor_share: '100.00', pay_method: 'WALLET', amount_paid: '100.00' });
    const [pt, dt, ot] = [await tok(pat), await tok(doc), await tok(other)];
    const a = await post<ChatView>(t, `/chats/consult/${no}`, { token: pt });
    assert.equal(a.status, 200, JSON.stringify(a.body));
    const b = await post<ChatView>(t, `/chats/consult/${no}`, { token: dt });
    assert.equal(b.body.data!.id, a.body.data!.id);
    assert.equal((await say(a.body.data!.id, pt, 'रिपोर्ट भेजूँ?')).status, 201);
    assert.equal((await post(t, `/chats/consult/${no}`, { token: ot })).status, 404);
    await t.db('consultations').where({ consult_number: no }).update({ status: 'COMPLETED' });
    assert.equal((await say(a.body.data!.id, dt, 'हाँ')).status, 422);
  });
});
