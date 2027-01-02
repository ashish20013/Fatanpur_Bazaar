import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { createTestApp, del, get, put, type TestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCustomer, createStaff, grantPermission, issueToken } from '../helpers/fixtures';
import { I18N_DEFAULTS } from '../../src/modules/content/i18n-keys';

/** A32 / C32 — text overrides: only the global admin, only allow-listed keys, only plain text, always audited. */
describe('text overrides (A32)', () => {
  let t: TestApp;
  const KEY = 'cart.title';
  const path = (k = KEY, l = 'hi'): string => `/admin/texts/${k}/${l}`;

  before(async () => {
    t = await createTestApp();
  });
  after(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
    await t.db('i18n_overrides').delete();
  });

  test('I18N-01 global admin sets a text → public list has it at once (cache cleared) and the version changes', async () => {
    assert.ok(KEY in I18N_DEFAULTS, 'test key must be in the allowlist');
    const owner = await createStaff(t.db, 'ADMIN', {});
    const { accessToken } = await issueToken(t.app, owner);
    const v0 = (await get<{ v: string; items: unknown[] }>(t, '/content/i18n')).body.data;
    assert.deepEqual(v0?.items, []);
    const r = await put(t, path(), { token: accessToken, body: { text: 'मेरा थैला' } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const v1 = (await get<{ v: string; items: { key: string; lang: string; text: string }[] }>(t, '/content/i18n')).body.data;
    assert.deepEqual(v1?.items, [{ key: KEY, lang: 'hi', text: 'मेरा थैला' }]);
    assert.notEqual(v1?.v, v0?.v);
  });

  test('I18N-02 scoped admin (even with settings.manage), supervisor, customer and guest cannot write (403/401)', async () => {
    const owner = await createStaff(t.db, 'ADMIN', {});
    const scoped = await createStaff(t.db, 'ADMIN', { globalAdmin: false });
    await grantPermission(t.db, scoped.id, 'settings.manage', true, owner.id);
    await grantPermission(t.db, scoped.id, 'content.manage', true, owner.id);
    t.cache.delPrefix('');
    const sup = await createStaff(t.db, 'SUPERVISOR', {});
    const cust = await createCustomer(t.db);
    for (const u of [scoped, sup, cust]) {
      const { accessToken } = await issueToken(t.app, u);
      const r = await put(t, path(), { token: accessToken, body: { text: 'x' } });
      assert.equal(r.status, 403, `${u.role} → ${r.status}`);
      assert.equal((await get(t, '/admin/texts', { token: accessToken })).status, 403);
    }
    assert.equal((await put(t, path(), { body: { text: 'x' } })).status, 401);
    assert.equal(await t.db('i18n_overrides').count({ n: '*' }).first().then((r) => Number(r?.n)), 0);
  });

  test('I18N-03 markup, control characters, empty and too-long text are refused (400); nothing saved', async () => {
    const owner = await createStaff(t.db, 'ADMIN', {});
    const { accessToken } = await issueToken(t.app, owner);
    for (const text of ['<b>थैला</b>', '<script>alert(1)</script>', 'a\u0007b', '   ', 'x'.repeat(501)]) {
      const r = await put(t, path(), { token: accessToken, body: { text } });
      assert.equal(r.status, 400, `${JSON.stringify(text.slice(0, 20))} → ${r.status}`);
    }
    assert.equal(await t.db('i18n_overrides').count({ n: '*' }).first().then((r) => Number(r?.n)), 0);
  });

  test('I18N-04 unknown key → 404; bad key shape or language → 400', async () => {
    const owner = await createStaff(t.db, 'ADMIN', {});
    const { accessToken } = await issueToken(t.app, owner);
    assert.equal((await put(t, path('cart.noSuchLine'), { token: accessToken, body: { text: 'x' } })).status, 404);
    assert.equal((await put(t, path('cart', 'hi'), { token: accessToken, body: { text: 'x' } })).status, 400);
    assert.equal((await put(t, path(KEY, 'fr'), { token: accessToken, body: { text: 'x' } })).status, 400);
  });

  test('I18N-05 set and reset are audited with before/after; reset deletes the row (back to default)', async () => {
    const owner = await createStaff(t.db, 'ADMIN', {});
    const { accessToken } = await issueToken(t.app, owner);
    await put(t, path(KEY, 'en'), { token: accessToken, body: { text: 'My bag' } });
    await put(t, path(KEY, 'en'), { token: accessToken, body: { text: 'Your bag' } });
    const r = await del(t, path(KEY, 'en'), { token: accessToken });
    assert.equal(r.status, 200);
    assert.equal(await t.db('i18n_overrides').count({ n: '*' }).first().then((x) => Number(x?.n)), 0);
    const logs = (await t.db('audit_logs').where({ entity: 'i18n', entity_id: `en:${KEY}` }).orderBy('id').select('action', 'before_json', 'after_json')) as { action: string; before_json: string; after_json: string }[];
    assert.deepEqual(logs.map((l) => l.action), ['text_override.set', 'text_override.set', 'text_override.reset']);
    const j = (s: unknown): { text: string } => (typeof s === 'string' ? JSON.parse(s) : s) as { text: string };
    assert.equal(j(logs[0].before_json).text, I18N_DEFAULTS[KEY].en);
    assert.equal(j(logs[1].before_json).text, 'My bag');
    assert.equal(j(logs[2].after_json).text, I18N_DEFAULTS[KEY].en);
  });

  test('I18N-06 owner list: search finds by key and text; changed lines come first', async () => {
    const owner = await createStaff(t.db, 'ADMIN', {});
    const { accessToken } = await issueToken(t.app, owner);
    await put(t, path('bag.title', 'hi'), { token: accessToken, body: { text: 'झोला' } });
    const all = await get<{ key: string; overrideHi: string | null }[]>(t, '/admin/texts', { token: accessToken });
    assert.equal(all.status, 200);
    assert.equal(all.body.data?.[0]?.key, 'bag.title');
    assert.equal(all.body.data?.[0]?.overrideHi, 'झोला');
    const s = await get<{ key: string }[]>(t, '/admin/texts?q=झोला', { token: accessToken });
    assert.deepEqual(s.body.data?.map((x) => x.key), ['bag.title']);
  });

  test('I18N-07 the allowlist is current with the website shabdkosh (run: npm run build:i18n-keys in apps/web)', () => {
    // Every namespace file of the site must be represented; a stale list would refuse real keys.
    const nsDir = join(process.cwd(), '../web/src/lib/i18n/ns'); // tests run from apps/api
    const names = readdirSync(nsDir).filter((f) => f.endsWith('.ts')).map((f) => f.slice(0, -3));
    const listed = new Set(Object.keys(I18N_DEFAULTS).map((k) => k.split('.')[0]));
    assert.ok(I18N_DEFAULTS['header.voiceHint'], 'header is in two files, all its words are here');
    for (const n of names) {
      const src = readFileSync(join(nsDir, `${n}.ts`), 'utf8');
      // the exported name is the namespace; a page that needs few of its words may keep them in a file of their own
      const ns = /export const (\w+) = \{ hi, en \}/.exec(src)?.[1] ?? n;
      if (/:\s*'[^']+'/.test(src)) assert.ok(listed.has(ns), `namespace ${ns} missing from i18n-keys.ts`);
    }
  });
});
