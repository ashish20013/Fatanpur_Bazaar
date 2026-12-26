import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { otherBazaarLink } from '@fb/shared-types';
import { get, put, type TestApp, createTestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createStaff, issueToken } from '../helpers/fixtures';

/** v2 P9e (C160) — "दूसरे बाज़ार से खरीदें": switch OFF by default, link owner-only and https-only. */
describe('other bazaar link-out', () => {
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
  const pub = async () => (await get<Record<string, string>>(t, '/content/settings')).body.data as Record<string, string>;

  test('OB-01 off by default: public settings give no link', async () => {
    const p = await pub();
    assert.equal(p.feature_other_bazaar_enabled, '0');
    assert.equal(otherBazaarLink(p), null);
  });

  test('OB-02 only the owner sets the link, only https; switch on → the link reaches the public settings', async () => {
    const a = await admin();
    const denied = await put(t, '/admin/settings', { token: a, body: { changes: { other_bazaar_url: 'https://shop.example.in' }, confirm: true } });
    assert.equal(denied.status, 403, 'a scoped admin cannot point the site somewhere else');
    const o = await owner();
    const bad = await put(t, '/admin/settings', { token: o, body: { changes: { other_bazaar_url: 'http://shop.example.in' }, confirm: true } });
    assert.ok(bad.status === 400 || bad.status === 422, `http refused (${bad.status})`);
    const js = await put(t, '/admin/settings', { token: o, body: { changes: { other_bazaar_url: 'javascript:alert(1)' }, confirm: true } });
    assert.ok(js.status === 400 || js.status === 422, `javascript: refused (${js.status})`);
    assert.equal((await t.db('settings').where({ key: 'other_bazaar_url' }).first('value')).value, '', 'nothing written');

    const ok = await put(t, '/admin/settings', { token: o, body: { changes: { other_bazaar_url: 'https://shop.example.in/raniganj', other_bazaar_name_hi: 'प्रतापगढ़ बाज़ार' }, confirm: true } });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.equal(otherBazaarLink(await pub()), null, 'still off until the switch');
    const sw = await put(t, '/admin/settings', { token: o, body: { changes: { feature_other_bazaar_enabled: '1' }, confirm: true } });
    assert.equal(sw.status, 200, JSON.stringify(sw.body));
    assert.deepEqual(otherBazaarLink(await pub()), { url: 'https://shop.example.in/raniganj', nameHi: 'प्रतापगढ़ बाज़ार', nameEn: 'Shop at another bazaar' });
  });
});
