import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { RETIRED_SETTINGS, SETTINGS_REGISTRY } from '@fb/shared-types';
import { get, idemKey, post, put, type TestApp, createTestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCategory, createCustomer, createProduct, createServiceableAddress, createStaff, createVillage, issueToken } from '../helpers/fixtures';
import { openSetting } from '../../src/common/utils/secretbox';

/** v2 P2.6 — Global Admin control plane (MASTER §5) + number privacy (§2, C75). */
describe('control plane (settings registry, secrets, number privacy)', () => {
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

  const owner = async () => (await issueToken(t.app, await createStaff(t.db, 'ADMIN', { globalAdmin: true }))).accessToken;
  const admin = async () => (await issueToken(t.app, await createStaff(t.db, 'ADMIN', { globalAdmin: false }))).accessToken;
  const setRaw = async (key: string, value: string) => {
    await t.db('settings').where({ key }).update({ value });
    t.cache.del('settings:all');
  };

  test('SET-01 every settings row has a registry entry (name hi/en) and every registry key exists', async () => {
    const keys = ((await t.db('settings').select('key')) as { key: string }[]).map((r) => r.key).filter((k) => !/^(feature|vertical)_/.test(k) && !RETIRED_SETTINGS.includes(k));
    const missing = keys.filter((k) => !SETTINGS_REGISTRY[k]);
    assert.deepEqual(missing, [], `no registry entry: ${missing.join(', ')}`);
    const extra = Object.keys(SETTINGS_REGISTRY).filter((k) => !keys.includes(k));
    assert.deepEqual(extra, [], `registry keys with no settings row: ${extra.join(', ')}`);
    for (const [k, v] of Object.entries(SETTINGS_REGISTRY)) assert.ok(v.labelHi && v.labelEn, k);
  });

  test('SET-02 shop number AND WhatsApp number leave the API only while the owner shows them (C75, P6c); default OFF', async () => {
    await setRaw('support_phone', '9876543210');
    await setRaw('whatsapp_number', '9876500000');
    let pub = (await get<Record<string, string>>(t, '/content/settings')).body.data as Record<string, string>;
    assert.equal(pub.show_support_phone, '0');
    assert.equal(pub.support_phone, undefined, 'hidden by default');
    assert.equal(pub.whatsapp_number, undefined, 'a WhatsApp number is a phone number too (P6c)');
    assert.ok('email' in pub, 'email (and in-app chat) remain the contact');
    const tok = await owner();
    const on = await put(t, '/admin/settings', { token: tok, body: { changes: { show_support_phone: '1' }, confirm: true } });
    assert.equal(on.status, 200, JSON.stringify(on.body));
    pub = (await get<Record<string, string>>(t, '/content/settings')).body.data as Record<string, string>;
    assert.equal(pub.support_phone, '9876543210');
    assert.equal(pub.whatsapp_number, '9876500000');
    assert.ok(await t.db('audit_logs').where({ action: 'settings.change' }).first('id'), 'audited');
  });

  test('SET-03 risky keys need an explicit confirm (409 without it)', async () => {
    const tok = await owner();
    const r = await put(t, '/admin/settings', { token: tok, body: { changes: { cod_enabled: '0' } } });
    assert.equal(r.status, 409);
    assert.deepEqual((r.body as { error?: { data?: { keys?: string[] } } }).error?.data?.keys, ['cod_enabled']);
    assert.equal((await t.db('settings').where({ key: 'cod_enabled' }).first('value')).value, '1', 'nothing written');
    assert.equal((await put(t, '/admin/settings', { token: tok, body: { changes: { cod_enabled: '0' }, confirm: true } })).status, 200);
    // a non-risky key needs no confirm
    assert.equal((await put(t, '/admin/settings', { token: tok, body: { changes: { delivery_fee: '15.00' } } })).status, 200);
  });

  test('SET-04 privacy switches are owner-only; a scoped ADMIN gets 403 and nothing changes', async () => {
    const a = await admin();
    const r = await put(t, '/admin/settings', { token: a, body: { changes: { share_phone_rider_customer: '0' }, confirm: true } });
    assert.equal(r.status, 403);
    assert.equal((await t.db('settings').where({ key: 'share_phone_rider_customer' }).first('value')).value, '1');
  });

  test('SET-05 registry checks: range, pattern, options; .env-only and system keys refused', async () => {
    const tok = await owner();
    for (const changes of [{ min_order: '-5' }, { support_phone: 'abc' }, { store_open_time: '25:00' }, { boundary_mode: 'ANYWHERE' }, { email: 'not-an-email' }, { map_tile_url: 'http://x/{z}/{x}/{y}' }]) {
      const r = await put(t, '/admin/settings', { token: tok, body: { changes, confirm: true } });
      assert.equal(r.status, 422, JSON.stringify(changes));
    }
    assert.equal((await put(t, '/admin/settings', { token: tok, body: { changes: { otp_length: '4' } } })).status, 422, '.env only');
    assert.equal((await put(t, '/admin/settings', { token: tok, body: { changes: { center_lat: '25.9' } } })).status, 422, 'shop pin goes via Locations');
  });

  test('SET-06 secrets: stored encrypted, never sent back; v2 key when SETTINGS_ENC_KEY is set; push status from panel', async () => {
    const tok = await owner();
    const before = process.env.SETTINGS_ENC_KEY;
    process.env.SETTINGS_ENC_KEY = 'k'.repeat(16) + '0123456789abcdef0123456789abcdef';
    try {
      const r = await put(t, '/admin/settings', { token: tok, body: { changes: { vapid_public_key: 'BPUBLICKEYFORTEST', vapid_private_key: 'private-test-key-123' }, confirm: true } });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      const raw = (await t.db('settings').where({ key: 'vapid_private_key' }).first('value')).value as string;
      assert.ok(raw.startsWith('enc:v2:'), 'sealed with SETTINGS_ENC_KEY');
      assert.ok(!raw.includes('private-test-key-123'));
      assert.equal(openSetting(raw), 'private-test-key-123');
      const rows = (await get<{ key: string; value: string | null; isSet?: boolean }[]>(t, '/admin/settings', { token: tok })).body.data as { key: string; value: string | null; isSet?: boolean }[];
      const row = rows.find((x) => x.key === 'vapid_private_key');
      assert.ok(row?.isSet && !String(row.value).includes('private-test-key'), 'never read back');
      const ints = (await get<{ key: string; status: string; source: string }[]>(t, '/admin/settings/integrations', { token: tok })).body.data as { key: string; status: string; source: string }[];
      const wp = ints.find((i) => i.key === 'webpush');
      assert.deepEqual([wp?.status, wp?.source], ['SET', 'panel']);
      assert.equal(ints.find((i) => i.key === 'settings_key')?.status, 'SET');
      assert.equal(ints.find((i) => i.key === 'otp')?.status, process.env.SMS_DRIVER === 'minimoth' ? 'ON' : 'OFF');
      const audit = JSON.stringify(await t.db('audit_logs').where({ action: 'settings.change' }).select('after_json'));
      assert.ok(!audit.includes('private-test-key-123'), 'the audit log never holds a secret');
      assert.equal((await get<{ key: string }>(t, '/notifications/vapid-public-key')).body.data?.key, 'BPUBLICKEYFORTEST', 'browser subscribes with the panel key');
    } finally {
      if (before === undefined) delete process.env.SETTINGS_ENC_KEY;
      else process.env.SETTINGS_ENC_KEY = before;
    }
    const pub = (await get<Record<string, string>>(t, '/content/settings')).body.data as Record<string, string>;
    assert.equal(pub.vapid_private_key, undefined);
    assert.equal(pub.fcm_service_account, undefined);
  });

  test('SET-07 rider↔customer numbers follow the switch (removed from the API when off)', async () => {
    const customer = await createCustomer(t.db);
    const ctok = (await issueToken(t.app, customer)).accessToken;
    const village = await createVillage(t.db, { isActive: true, distanceKm: 2 });
    const addressId = await createServiceableAddress(t.db, customer.id, { villageId: village.id });
    const cat = await createCategory(t.db);
    const p = await createProduct(t.db, cat.id, { price: '100.00', mrp: '100.00', stockQty: 10 });
    const placed = await post<{ orderNumber: string }>(t, '/orders', { token: ctok, idempotencyKey: idemKey(), body: { addressId, items: [{ productId: p.id, quantity: 1 }], paymentMethod: 'COD' } });
    assert.equal(placed.status, 201, JSON.stringify(placed.body));
    const orderNumber = placed.body.data!.orderNumber;
    const rider = await createStaff(t.db, 'DELIVERY_BOY', { isAvailable: true });
    const rtok = (await issueToken(t.app, rider)).accessToken;
    assert.equal((await post(t, `/delivery/claim/${orderNumber}`, { token: rtok })).status, 200);

    const riderView = async () => ((await get<{ customer: { phone: string | null } }[]>(t, '/delivery/assignments', { token: rtok })).body.data ?? [])[0]?.customer.phone;
    const customerView = async () => ((await get<{ rider: { phone: string | null } | null }>(t, `/orders/${orderNumber}`, { token: ctok })).body.data as { rider: { phone: string | null } | null }).rider?.phone;
    assert.ok(await riderView(), 'ON (default until P6): rider sees the customer number');
    assert.ok(await customerView(), 'ON: customer sees the rider number');
    await setRaw('share_phone_rider_customer', '0');
    assert.equal(await riderView(), null, 'OFF: not in the rider response');
    assert.equal(await customerView(), null, 'OFF: not in the customer response');
  });
});
