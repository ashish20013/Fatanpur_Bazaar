import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { FcmProvider } from '../../src/modules/notifications/providers';

/** C165 — with the app closed only the Android channel decides whether the phone rings. */
test('push: work alerts go out on the loud channel, ordinary ones stay quiet', async () => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const sa = { project_id: 'p', client_email: 'x@p.test', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) as string };
  const real = globalThis.fetch;
  const channels: Record<string, string> = {};
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    if (String(url).includes('oauth2')) return new Response(JSON.stringify({ access_token: 't', expires_in: 3600 }));
    const m = (JSON.parse(String(init.body)) as { message: { data: { kind: string }; android: { notification: { channel_id: string } } } }).message;
    channels[m.data.kind] = m.android.notification.channel_id;
    return new Response('{}');
  }) as typeof fetch;
  try {
    const p = new FcmProvider(JSON.stringify(sa));
    assert.equal(p.enabled, true);
    for (const kind of ['pool', 'seller_order', 'worker_offer', 'ride_offer', 'order_update']) assert.equal(await p.send('tok', { title: 'a', body: 'b', data: { kind } }), 'SENT');
  } finally {
    globalThis.fetch = real;
  }
  assert.deepEqual(channels, { pool: 'urgent_orders', seller_order: 'urgent_orders', worker_offer: 'urgent_orders', ride_offer: 'urgent_orders', order_update: 'orders' });
});
