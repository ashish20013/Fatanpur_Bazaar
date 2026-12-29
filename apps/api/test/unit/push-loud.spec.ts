import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { FcmProvider } from '../../src/modules/notifications/providers';

type Msg = { validate_only?: boolean; message: { data: Record<string, unknown>; notification?: object; android: { priority: string; ttl?: string; notification?: { channel_id: string } } } };

/** C165, C258 — with the app closed only our own code can ring, and Android asks it only when the message is data alone. */
test('push: what must ring goes as data only, ordinary news is drawn by Android', async () => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const sa = { project_id: 'p', client_email: 'x@p.test', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) as string };
  const real = globalThis.fetch;
  const sent: Record<string, Msg> = {};
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    if (String(url).includes('oauth2')) return new Response(JSON.stringify({ access_token: 't', expires_in: 3600 }));
    const m = JSON.parse(String(init.body)) as Msg;
    sent[String(m.message.data.kind)] = m;
    return new Response('{}');
  }) as typeof fetch;
  try {
    const p = new FcmProvider(JSON.stringify(sa));
    for (const kind of ['pool', 'incoming_order', 'seller_order', 'worker_offer', 'ride_offer', 'call', 'call_end', 'order_update'])
      assert.equal(await p.send('tok', { title: 'नाम', body: 'b', linkUrl: '/x', ttlSec: kind === 'call' ? 45 : undefined, data: { kind, n: 5 as unknown as string } }, kind === 'pool'), 'SENT');
  } finally {
    globalThis.fetch = real;
  }
  const { order_update: plain, ...own } = sent;
  for (const [kind, m] of Object.entries(own)) {
    assert.equal(m.message.notification, undefined, kind);
    assert.equal(m.message.android.notification, undefined, kind);
    assert.deepEqual([m.message.android.priority, m.message.data.title, m.message.data.link, m.message.data.n], ['HIGH', 'नाम', '/x', '5'], kind);
  }
  assert.equal(own.call!.message.android.ttl, '45s', 'a late ring helps nobody');
  assert.deepEqual([own.pool!.validate_only, own.call!.validate_only], [true, undefined]);
  assert.deepEqual([Boolean(plain!.message.notification), plain!.message.android.notification!.channel_id], [true, 'fatanpur_orders']);
});
