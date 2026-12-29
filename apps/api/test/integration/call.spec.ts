import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac, generateKeyPairSync } from 'node:crypto';
import type { CallSession, ChatView, SupportThreadRow } from '@fb/shared-types';
import { get, post, put, type TestApp, createTestApp, idemKey, toReadyForPickup } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCategory, createCustomer, createProduct, createServiceableAddress, createStaff, issueToken, setSetting } from '../helpers/fixtures';
import { PresenceService } from '../../src/modules/chat/presence.service';
import { CallService } from '../../src/modules/chat/call.service';
import { SettingsService } from '../../src/modules/settings/settings.service';

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** v2 P6b — in-app voice call (owner 19 Dec, C134–C136): who may call, ring timeout, 2-min cut, signalling stays private. */
describe('voice call (P6b)', () => {
  let t: TestApp;
  let presence: PresenceService;
  let calls: CallService;
  before(async () => {
    t = await createTestApp();
    presence = t.app.get(PresenceService);
    calls = t.app.get(CallService);
  });
  after(async () => {
    calls.reset();
    await t.close();
  });
  beforeEach(async () => {
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
    presence.reset();
    calls.reset();
  });
  const setS = (k: string, v: string): Promise<void> => setSetting(t.db, () => t.cache.delPrefix(''), k, v);

  async function people(): Promise<{ adminTok: string; supTok: string; custTok: string; otherTok: string; riderTok: string; rider2Tok: string; custId: number; riderId: number; adminId: number; supId: number }> {
    const admin = await createStaff(t.db, 'ADMIN', { globalAdmin: true, name: 'Care Didi' });
    const sup = await createStaff(t.db, 'ADMIN', { name: 'Care Bhaiya' });
    const cust = await createCustomer(t.db);
    const other = await createCustomer(t.db);
    const rider = await createStaff(t.db, 'DELIVERY_BOY', { name: 'Sonu' });
    const rider2 = await createStaff(t.db, 'DELIVERY_BOY', { name: 'Monu' });
    const toks = await Promise.all([admin, sup, cust, other, rider, rider2].map(async (u) => (await issueToken(t.app, u)).accessToken));
    return { adminTok: toks[0]!, supTok: toks[1]!, custTok: toks[2]!, otherTok: toks[3]!, riderTok: toks[4]!, rider2Tok: toks[5]!, custId: cust.id, riderId: rider.id, adminId: admin.id, supId: sup.id };
  }

  test('CALL-01 C240: nobody rings customer care, he asks and they call him; private signalling, TURN credential, log', async () => {
    const p = await people();
    await setS('feature_support_chat_enabled', '1');
    const conv = (await get<ChatView>(t, '/chats/support', { token: p.custTok })).body.data!;
    presence.ping(p.adminId, true);
    assert.equal(conv.callMe, null, 'voice call flag off');
    assert.equal((await post(t, '/chats/support/call-me', { token: p.custTok })).status, 409, 'voice call flag off');
    await setS('feature_voice_call_enabled', '1');
    const no = await post(t, `/chats/${conv.id}/call`, { token: p.custTok });
    assert.equal(no.status, 409, 'customer care is never rung');
    assert.equal(no.body.error?.data?.reason, 'ASK_CALL');
    assert.equal((await post(t, '/chats/support/call-me', {})).status, 401);
    const ask = (await post<ChatView>(t, '/chats/support/call-me', { token: p.custTok })).body.data!;
    assert.equal(ask.callMe, 'ASKED');
    assert.equal((await post<ChatView>(t, '/chats/support/call-me', { token: p.custTok })).body.data!.messages.length, 1, 'pressing again adds nothing');
    assert.equal(Number((await t.db('notifications').where({ user_id: p.adminId, type: 'support.call_me' }).count({ n: '*' }))[0]!.n), 1);
    assert.equal((await post(t, '/chats/support/call-me', { token: p.adminTok })).status, 409, 'customer care itself');
    const hub = (await get<SupportThreadRow[]>(t, '/admin/support/threads', { token: p.adminTok })).body.data!;
    assert.ok(hub[0]!.callAskedAt, 'the hub shows who wants a call');
    assert.equal(hub[0]!.canCall, false, 'he has closed the page and no phone can be rung');
    assert.equal((await post(t, `/admin/support/users/${p.custId}/call`, { token: p.supTok })).status, 409);
    presence.ping(p.custId, false);
    await setS('turn_url', 'turn:turn.example.in:3478?transport=udp');
    await setS('turn_tenant', 'fbstaging');
    await t.app.get(SettingsService).update({ turn_secret: 'unit-test-relay-key' }, p.adminId, true, true);
    const s = await post<CallSession>(t, `/admin/support/users/${p.custId}/call`, { token: p.supTok });
    assert.equal(s.status, 200, JSON.stringify(s.body));
    const sess = s.body.data!;
    assert.equal(sess.maxSec, 120, 'owner: 2 minutes');
    const turn = sess.ice.find((x) => x.urls.some((u) => u.startsWith('turn:')))!;
    assert.ok(turn, 'TURN offered');
    assert.match(turn.username!, new RegExp(`^\\d+:fbstaging-${p.supId}$`), 'tenant tag of this environment');
    const life = Number(turn.username!.split(':')[0]) - Date.now() / 1000;
    assert.ok(life > 60 && life < 400, `short-lived (${Math.round(life)} s)`);
    assert.ok(Number(turn.username!.split(':')[0]) > Date.now() / 1000, 'credential expires in the future');
    assert.equal(turn.credential, createHmac('sha1', 'unit-test-relay-key').update(turn.username!).digest('base64'), 'coturn use-auth-secret');
    assert.ok(!JSON.stringify(s.body).includes('unit-test-relay-key'), 'the secret itself never leaves the server');
    assert.equal((await post(t, `/admin/support/users/${p.custId}/call`, { token: p.supTok })).status, 409, 'busy: one call at a time');
    assert.equal((await post(t, `/calls/${sess.callId}/answer`, { token: p.otherTok })).status, 404, 'a stranger cannot pick up');
    assert.equal((await post(t, `/calls/${sess.callId}/signal`, { token: p.supTok, body: { type: 'offer', data: { sdp: 'x', type: 'offer' } } })).status, 409, 'nothing passes before it is answered');
    const a = await post<CallSession>(t, `/calls/${sess.callId}/answer`, { token: p.custTok });
    assert.equal(a.body.data!.peerName, 'कस्टमर केयर');
    assert.equal((await get<ChatView>(t, '/chats/support', { token: p.custTok })).body.data!.callMe, 'ASK', 'they have called: he may ask again another time');
    assert.equal(a.status, 200, JSON.stringify(a.body));
    const ends = Date.parse(a.body.data!.endsAt!);
    assert.ok(Math.abs(ends - Date.now() - 120_000) < 5000, 'server ends it at 2 min');
    assert.equal((await post(t, `/calls/${sess.callId}/answer`, { token: p.adminTok })).status, 404, 'another customer-care member is not in this call');
    assert.equal((await post(t, `/calls/${sess.callId}/signal`, { token: p.custTok, body: { type: 'offer', data: { sdp: 'v=0', type: 'offer' } } })).status, 200);
    assert.equal((await post(t, `/calls/${sess.callId}/signal`, { token: p.adminTok, body: { type: 'ice', data: { candidate: 'x' } } })).status, 404, 'not in this call');
    assert.equal((await post(t, `/calls/${sess.callId}/signal`, { token: p.custTok, body: { type: 'ice', data: { candidate: 'x'.repeat(20_000) } } })).status, 400, 'oversized');
    await wait(1100);
    assert.equal((await post(t, `/calls/${sess.callId}/end`, { token: p.custTok, body: {} })).status, 200);
    const row = await t.db('calls').where({ call_uuid: sess.callId }).first();
    assert.equal(row.status, 'ENDED');
    assert.equal(Number(row.callee_id), p.custId);
    assert.ok(Number(row.duration_sec) >= 1);
    assert.equal(row.end_reason, 'HANGUP');
    const log = await get<{ status: string; durationSec: number }[]>(t, '/admin/support/calls', { token: p.adminTok });
    assert.equal(log.status, 200);
    assert.equal(log.body.data![0]!.status, 'ENDED');
    assert.ok(!JSON.stringify(log.body).match(/\b\d{10}\b/), 'no phone number in the call log');
    assert.equal((await get(t, '/admin/support/calls', { token: p.custTok })).status, 403);
  });

  test('CALL-02 rider ↔ customer either way while the delivery is on; customer care calls anyone; reject; nothing after delivery', async () => {
    const p = await people();
    await setS('feature_support_chat_enabled', '1');
    await setS('feature_voice_call_enabled', '1');
    const addressId = await createServiceableAddress(t.db, p.custId);
    const cat = await createCategory(t.db, { vertical: 'GROCERY' });
    const pr = await createProduct(t.db, cat.id, { price: '150.00', stockQty: 5 });
    const o = await post<{ orderNumber: string }>(t, '/orders', { token: p.custTok, idempotencyKey: idemKey(), body: { addressId, items: [{ productId: pr.id, quantity: 1 }], paymentMethod: 'COD' } });
    const no = o.body.data!.orderNumber;
    await toReadyForPickup(t, p.adminTok, no);
    await post(t, `/admin/orders/${no}/assign`, { token: p.adminTok, body: { riderId: p.riderId } });
    await t.db('delivery_assignments').where({ rider_id: p.riderId }).update({ status: 'ACCEPTED' });
    presence.ping(p.riderId, false);
    presence.ping(p.custId, false);
    const conv = (await post<ChatView>(t, `/chats/order/${no}/rider`, { token: p.custTok })).body.data!;
    // customer → rider, rider says no
    const c1 = (await post<CallSession>(t, `/chats/${conv.id}/call`, { token: p.custTok })).body.data!;
    assert.match(c1.peerName, /Sonu/);
    assert.equal((await post(t, `/calls/${c1.callId}/answer`, { token: p.rider2Tok })).status, 404, 'another rider');
    assert.equal((await post(t, `/calls/${c1.callId}/end`, { token: p.riderTok, body: { reason: 'REJECTED' } })).status, 200);
    assert.equal((await t.db('calls').where({ call_uuid: c1.callId }).first()).status, 'REJECTED');
    // rider → customer
    const c2 = await post<CallSession>(t, `/chats/${conv.id}/call`, { token: p.riderTok });
    assert.equal(c2.status, 200, JSON.stringify(c2.body));
    assert.equal((await post(t, `/calls/${c2.body.data!.callId}/answer`, { token: p.custTok })).status, 200);
    assert.equal((await post(t, `/calls/${c2.body.data!.callId}/end`, { token: p.riderTok, body: {} })).status, 200);
    // customer care → the rider, any time (no thread needed)
    presence.ping(p.adminId, true);
    const c3 = await post<CallSession>(t, `/admin/support/users/${p.riderId}/call`, { token: p.adminTok });
    assert.equal(c3.status, 200, JSON.stringify(c3.body));
    assert.equal((await post(t, `/admin/support/users/${p.riderId}/call`, { token: p.riderTok })).status, 403, 'a rider is not customer care');
    await post(t, `/calls/${c3.body.data!.callId}/end`, { token: p.adminTok, body: {} });
    assert.equal((await t.db('calls').where({ call_uuid: c3.body.data!.callId }).first()).end_reason, 'CANCELLED');
    // delivered → no more calls between them
    await t.db('orders').where({ order_number: no }).update({ status: 'DELIVERED' });
    assert.equal((await post(t, `/chats/${conv.id}/call`, { token: p.custTok })).status, 422, 'order over');
    assert.equal((await post(t, `/chats/${conv.id}/call`, { token: p.otherTok })).status, 404);
  });

  test('CALL-03 an unanswered ring stops by itself; an answered call is cut by the server at the limit', async () => {
    const p = await people();
    await setS('feature_support_chat_enabled', '1');
    await setS('feature_voice_call_enabled', '1');
    await setS('call_ring_seconds', '10');
    await setS('call_max_seconds', '30');
    presence.ping(p.adminId, true);
    presence.ping(p.custId, false);
    const ring = (await post<CallSession>(t, `/admin/support/users/${p.custId}/call`, { token: p.adminTok })).body.data!;
    assert.equal(ring.ringSec, 10);
    await wait(10_600);
    const r1 = await t.db('calls').where({ call_uuid: ring.callId }).first();
    assert.equal(r1.status, 'MISSED');
    assert.equal(r1.end_reason, 'NO_ANSWER');
    assert.equal(Number((await t.db('notifications').where({ user_id: p.custId, type: 'call.missed' }).count({ n: '*' }))[0]!.n), 1, 'he learns who called');
    assert.equal((await post(t, `/calls/${ring.callId}/answer`, { token: p.custTok })).status, 409, 'gone');
    const c = (await post<CallSession>(t, `/admin/support/users/${p.custId}/call`, { token: p.adminTok })).body.data!;
    await post(t, `/calls/${c.callId}/answer`, { token: p.custTok });
    await wait(30_700);
    const r2 = await t.db('calls').where({ call_uuid: c.callId }).first();
    assert.equal(r2.status, 'ENDED');
    assert.equal(r2.end_reason, 'MAX');
    assert.ok(Number(r2.duration_sec) >= 30 && Number(r2.duration_sec) <= 31, `cut at 30 s (${String(r2.duration_sec)})`);
    assert.equal((await post(t, `/calls/${c.callId}/signal`, { token: p.custTok, body: { type: 'ice', data: { candidate: 'x' } } })).status, 409, 'nothing after the cut');
  });

  test('CALL-04 C173: what the socket lost is found by asking; one page holds a side; the same page may ask twice, another may not touch it; a page that vanished ends the call', async () => {
    const p = await people();
    await setS('feature_support_chat_enabled', '1');
    await setS('feature_voice_call_enabled', '1');
    presence.ping(p.adminId, true);
    presence.ping(p.custId, false);
    const now = (token: string, device: string, after = 0) => get<{ callId: string; status: string; side: string; device: string | null; leftMs: number | null; ring: { fromName: string } | null; signals: { seq: number; type: string }[] } | null>(t, `/calls/current?device=${device}&after=${after}`, { token }).then((r) => r.body.data);
    assert.equal(await now(p.adminTok, 'tab-admin-1'), null);
    const c = (await post<CallSession>(t, `/admin/support/users/${p.custId}/call`, { token: p.adminTok, body: { device: 'tab-admin-1' } })).body.data!;
    assert.equal((await now(p.custTok, 'phone-cust-1'))!.ring!.fromName.length > 0, true, 'a page that missed the ring finds it');
    assert.equal(await now(p.otherTok, 'phone-x-1'), null, 'a stranger sees nothing');
    assert.equal((await get(t, '/calls/current', { token: undefined })).status, 401);
    const ans = (device: string) => post<CallSession>(t, `/calls/${c.callId}/answer`, { token: p.custTok, body: { device } });
    const a = await ans('phone-cust-1');
    assert.ok(a.body.data!.leftMs! > 115_000 && a.body.data!.leftMs! <= 120_000, 'time left, not a clock time');
    assert.equal((await ans('phone-cust-1')).status, 200, 'its answer was lost on the way: the same page asks again');
    assert.equal((await ans('phone-cust-2')).status, 409, 'his other tab');
    const send = (token: string, device: string, items: unknown[]) => post(t, `/calls/${c.callId}/signals`, { token, body: { device, items } });
    const ice = (n: number) => ({ type: 'ice', data: { candidate: `c${n}` } });
    assert.equal((await send(p.adminTok, 'tab-admin-1', [{ type: 'offer', data: { type: 'offer', sdp: 'v=0' } }, ice(1), ice(2)])).status, 200);
    assert.equal((await send(p.adminTok, 'tab-admin-2', [ice(9)])).status, 409, 'another phone of the caller');
    assert.equal((await send(p.otherTok, 'phone-x-1', [ice(9)])).status, 404);
    assert.equal((await send(p.adminTok, 'tab-admin-1', Array.from({ length: 200 }, (_, n) => ice(n)))).status, 400, 'too many at once');
    assert.deepEqual((await now(p.custTok, 'phone-cust-1'))!.signals.map((x) => [x.seq, x.type]), [[1, 'offer'], [2, 'ice'], [3, 'ice']]);
    assert.deepEqual((await now(p.custTok, 'phone-cust-1', 2))!.signals.map((x) => x.seq), [3], 'only what is new');
    const second = (await now(p.custTok, 'phone-cust-2'))!;
    assert.deepEqual([second.device, second.signals.length], ['phone-cust-1', 0], 'the other tab learns who has it, and gets none of it');
    await post(t, `/calls/${c.callId}/end`, { token: p.custTok, body: { reason: 'REJECTED', device: 'phone-cust-1' } });
    await post(t, `/calls/${c.callId}/end`, { token: p.custTok, body: { reason: 'HANGUP', device: 'phone-cust-2' } });
    assert.equal((await now(p.adminTok, 'tab-admin-1'))!.status, 'ACTIVE', 'a late "decline" or another tab does not cut it');
    assert.equal((await post(t, `/calls/${c.callId}/connected`, { token: p.adminTok, body: { device: 'tab-admin-1', via: 'RELAY' } })).status, 200);
    assert.equal((await post(t, `/calls/${c.callId}/connected`, { token: p.otherTok, body: { device: 'phone-x-1', via: 'DIRECT' } })).status, 404);
    const log = (await get<{ connected: boolean; via: string | null }[]>(t, '/admin/support/calls', { token: p.adminTok })).body.data![0]!;
    assert.deepEqual([log.connected, log.via], [true, 'RELAY']);
    // the caller's page is gone without a word: 41 s later nobody is kept waiting, and he can call again
    const live = (calls as unknown as { live: Map<string, { seen: Map<number, number> }> }).live.get(c.callId)!;
    live.seen.set(p.adminId, Date.now() - 41_000);
    await wait(5600);
    assert.equal((await t.db('calls').where({ call_uuid: c.callId }).first('end_reason')).end_reason, 'FAILED');
    assert.equal(await now(p.custTok, 'phone-cust-1'), null);
    assert.equal((await post(t, `/admin/support/users/${p.custId}/call`, { token: p.adminTok, body: { device: 'tab-admin-1' } })).status, 200);
  });

  test('CALL-20 C258: the phone rings by push also when the app seems connected, falls silent with the call, and can decline while closed', async () => {
    const p = await people();
    await setS('feature_support_chat_enabled', '1');
    await setS('feature_voice_call_enabled', '1');
    const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const sa = JSON.stringify({ project_id: 'p', client_email: 'x@p.test', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) });
    assert.equal((await put(t, '/admin/settings', { token: p.adminTok, body: { confirm: true, changes: { fcm_service_account: sa } } })).status, 200);
    await post(t, '/notifications/device-token', { token: p.custTok, body: { token: 'phone-of-the-customer-1', platform: 'ANDROID' } });
    const sent: { to: string; dry: boolean; data: Record<string, string> }[] = [];
    let answer = 200;
    const real = globalThis.fetch;
    globalThis.fetch = (async (url: string, init: RequestInit) => {
      if (String(url).includes('oauth2.googleapis')) return new Response(JSON.stringify({ access_token: 't', expires_in: 3600 }));
      if (!String(url).includes('fcm.googleapis')) return real(url, init);
      const b = JSON.parse(String(init.body)) as { validate_only?: boolean; message: { token: string; data: Record<string, string> } };
      sent.push({ to: b.message.token, dry: Boolean(b.validate_only), data: b.message.data });
      return new Response('{}', { status: answer });
    }) as typeof fetch;
    try {
      const ring = async (): Promise<{ id: string; key: string }> => {
        sent.length = 0;
        const r = await post<CallSession>(t, `/admin/support/users/${p.custId}/call`, { token: p.adminTok });
        assert.equal(r.status, 200, JSON.stringify(r.body));
        await wait(150);
        // a slow machine may still be sending the end of the call before this one
        const rung = sent.filter((x) => x.data.kind === 'call' && x.data.callId === r.body.data!.callId);
        assert.equal(rung.length, 1, JSON.stringify(sent.map((x) => x.data.kind)));
        return { id: r.body.data!.callId, key: rung[0]!.data.declineKey! };
      };
      const a = await ring();
      await post(t, `/calls/${a.id}/end`, { token: p.adminTok, body: { reason: 'HANGUP' } });
      await wait(150);
      assert.ok(sent.some((x) => x.data.kind === 'call_end' && x.data.callId === a.id), 'he gave up: the phone falls silent');
      const b = await ring();
      assert.equal((await post(t, '/calls/decline', { body: { key: a.key } })).status, 200);
      assert.equal((await post(t, '/calls/decline', { body: { key: `${b.key}x` } })).status, 200);
      assert.equal((await t.db('calls').where({ call_uuid: b.id }).first('status')).status, 'RINGING', 'an old or a changed note does nothing');
      await post(t, '/calls/decline', { body: { key: b.key } });
      assert.equal((await t.db('calls').where({ call_uuid: b.id }).first('status')).status, 'REJECTED');
      const c = await ring();
      assert.equal((await post(t, `/calls/${c.id}/answer`, { token: p.custTok, body: {} })).status, 200);
      await wait(150);
      assert.ok(sent.some((x) => x.data.kind === 'call_end' && x.data.callId === c.id), 'answered: his other phones fall silent');
      await post(t, '/calls/decline', { body: { key: c.key } });
      assert.equal((await t.db('calls').where({ call_uuid: c.id }).first('status')).status, 'ACTIVE', 'an answered call cannot be declined');
      assert.equal(Number((await t.db('notifications').where({ user_id: p.custId, type: 'call.ring' }).count({ n: '*' }))[0]!.n), 0, 'no "call is coming" line left in his list');

      // his own test: says what is missing before anything rings
      type R = { setUp: boolean; phones: number; error: string | null };
      sent.length = 0;
      const ok = (await post<R>(t, '/notifications/test', { token: p.custTok, body: { what: 'CALL' } })).body.data!;
      assert.deepEqual([ok.setUp, ok.phones, ok.error, sent[0]!.dry], [true, 1, null, true]);
      assert.equal((await post<R>(t, '/notifications/test', { token: p.otherTok, body: { what: 'ORDER' } })).body.data!.phones, 0, 'this account has no phone yet');
      const sub = (endpoint: string): Promise<{ status: number }> => post(t, '/notifications/web-push', { token: p.custTok, body: { endpoint, keys: { p256dh: 'k', auth: 'a' } } });
      for (const bad of ['http://127.0.0.1:3306/', 'https://10.0.0.5/x', 'https://fcm.googleapis.com.evil.test/x', 'https://fcm.googleapis.com:8443/x']) assert.equal((await sub(bad)).status, 400, bad);
      assert.ok((await sub('https://fcm.googleapis.com/fcm/send/abc')).status < 300);
      answer = 403;
      assert.equal((await post<R>(t, '/notifications/test', { token: p.custTok, body: { what: 'ORDER' } })).body.data!.error, 'SERVER');
    } finally {
      globalThis.fetch = real;
    }
  });
});
