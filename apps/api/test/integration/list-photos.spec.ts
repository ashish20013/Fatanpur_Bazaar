import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import type { ListPhotoView } from '@fb/shared-types';
import { get, post, type TestApp, createTestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCustomer, createStaff, grantPermission, issueToken, setSetting } from '../helpers/fixtures';
import { ENV, type Env } from '../../src/config/config.module';
import { ListPhotosService } from '../../src/modules/shopping/list-photos.service';

/** v2 P11e (C170, A46) — private photo of a list → customer care write it → the customer checks it himself. */
describe('list photos (P11e)', () => {
  let t: TestApp;
  before(async () => {
    t = await createTestApp();
  });
  after(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
    await set('feature_list_photo_enabled', '1');
    await set('feature_list_shopping_enabled', '1');
  });
  const set = (k: string, v: string) => setSetting(t.db, () => t.cache.delPrefix(''), k, v);
  const jpeg = (): Promise<Buffer> => sharp({ create: { width: 2400, height: 1200, channels: 3, background: '#eeeeee' } }).withExif({ IFD0: { Copyright: 'GHAR-KA-PATA' } }).jpeg().toBuffer();
  const send = async (token: string | null, buf: Buffer | null, bulk = false): Promise<{ status: number; data: ListPhotoView | undefined }> => {
    const fd = new FormData();
    if (buf) fd.append('photo', new Blob([new Uint8Array(buf)], { type: 'image/jpeg' }), 'p.jpg');
    if (bulk) fd.append('bulk', '1');
    const r = await fetch(`${t.baseUrl}/v1/list-photos`, { method: 'POST', body: fd, headers: token ? { authorization: `Bearer ${token}` } : {} });
    return { status: r.status, data: ((await r.json()) as { data?: ListPhotoView }).data };
  };
  const file = (url: string, token: string) => fetch(`${t.baseUrl}${url}`, { headers: { authorization: `Bearer ${token}` } });
  async function people() {
    const c = await createCustomer(t.db, { name: 'Ramu' });
    const x = await createCustomer(t.db);
    const sup = await createStaff(t.db, 'SUPERVISOR');
    const care = await createStaff(t.db, 'SUPERVISOR');
    await grantPermission(t.db, care.id, 'support.manage', true, care.id);
    const tok = async (u: never) => (await issueToken(t.app, u)).accessToken;
    return { c, ct: await tok(c as never), xt: await tok(x as never), st: await tok(sup as never), kt: await tok(care as never) };
  }

  test('LPH-01 off / guest / no file / not a picture; re-encoded without EXIF; three waiting at most, also at once', async () => {
    const p = await people();
    await set('feature_list_photo_enabled', '0');
    assert.equal((await send(p.ct, await jpeg())).status, 404);
    await set('feature_list_photo_enabled', '1');
    assert.equal((await send(p.ct, await jpeg(), true)).status, 404, 'big orders are off');
    assert.equal((await send(null, await jpeg())).status, 401);
    assert.equal((await send(p.ct, null)).status, 400);
    assert.ok((await send(p.ct, Buffer.from('<svg onload=alert(1)>'))).status >= 400);
    assert.ok((await send(p.ct, Buffer.concat([(await jpeg()).subarray(0, 300), Buffer.from('junk')]))).status < 500, 'a broken picture is refused, not a crash');
    assert.equal(await t.db('list_photos').count({ n: '*' }).then((r) => Number(r[0]!.n)), 0);
    const rs = await Promise.all(Array.from({ length: 5 }, async () => send(p.ct, await jpeg())));
    assert.equal(rs.filter((r) => r.status === 201).length, 3, rs.map((r) => r.status).join());
    const v = rs.find((r) => r.status === 201)!.data!;
    const img = Buffer.from(await (await file(v.photoUrl!, p.ct)).arrayBuffer());
    const m = await sharp(img).metadata();
    assert.deepEqual([m.format, m.width, m.exif], ['jpeg', 1800, undefined]);
    assert.ok(!img.includes('GHAR-KA-PATA'));
  });

  test('LPH-02 only the owner and customer care see it; answered once; the customer gets the text and a link to the check screen', async () => {
    const p = await people();
    const v = (await send(p.ct, await jpeg())).data!;
    assert.equal((await get(t, `/list-photos/${v.id}`, { token: p.xt })).status, 404);
    assert.equal((await file(v.photoUrl!, p.xt)).status, 403, 'a link of somebody else');
    assert.equal((await file(v.photoUrl!, p.kt)).status, 403, 'even customer care need their own link');
    for (const tok of [p.ct, p.st]) assert.equal((await get(t, '/admin/list-photos', { token: tok })).status, 403);
    const q = (await get<ListPhotoView[]>(t, '/admin/list-photos', { token: p.kt })).body.data!;
    assert.deepEqual([q.length, q[0]!.userName], [1, 'Ramu']);
    assert.equal((await file(q[0]!.photoUrl!, p.kt)).status, 200);
    assert.equal(await t.db('audit_logs').where({ action: 'list_photo.view' }).then((r) => r.length), 1, 'opening it is recorded');
    assert.equal((await post(t, `/admin/list-photos/${v.id}/reply`, { token: p.kt, body: { text: 'x' } })).status, 400);
    const two = await Promise.all([1, 2].map(() => post(t, `/admin/list-photos/${v.id}/reply`, { token: p.kt, body: { text: '2 kilo aloo\nnamak' } })));
    assert.deepEqual(two.map((r) => r.status).sort(), [200, 409]);
    assert.equal((await post(t, `/admin/list-photos/${v.id}/close`, { token: p.kt, body: { reason: 'saaf nahi' } })).status, 409);
    const mine = (await get<ListPhotoView>(t, `/list-photos/${v.id}`, { token: p.ct })).body.data!;
    assert.deepEqual([mine.status, mine.text], ['READY', '2 kilo aloo\nnamak']);
    const n = await t.db('notifications').where({ user_id: p.c.id, type: 'list_photo.answer' });
    assert.equal(n.length, 1);
    assert.match(JSON.stringify(n[0]), new RegExp(`/list\\?photo=${v.id}`));
    assert.equal((await t.db('cart_items').count({ n: '*' }))[0]!.n, 0, 'nobody filled his cart');
  });

  test('LPH-03 late alert once; pictures go after the days or with the account, the file too', async () => {
    const p = await people();
    const svc = t.app.get(ListPhotosService);
    const env = t.app.get<Env>(ENV);
    const a = (await send(p.ct, await jpeg())).data!;
    assert.equal(await svc.late(), 0);
    await t.db('list_photos').update({ created_at: t.db.raw('NOW() - INTERVAL 40 MINUTE') });
    assert.deepEqual([await svc.late(), await svc.late()], [1, 0]);
    const path = async (id: number): Promise<string> => join(env.STORAGE_PATH, (await t.db('list_photos').where({ id }).first('photo_path')).photo_path);
    const pa = await path(a.id);
    assert.equal(await svc.purge(), 0);
    assert.ok(existsSync(pa));
    await t.db('list_photos').update({ created_at: t.db.raw('NOW() - INTERVAL 31 DAY') });
    assert.equal(await svc.purge(), 1);
    assert.ok(!existsSync(pa));
    assert.equal((await file(a.photoUrl!, p.ct)).status, 404);
    const b = (await send(p.ct, await jpeg())).data!;
    const pb = await path(b.id);
    assert.ok((await post(t, '/users/me/delete', { token: p.ct, body: {} })).status < 300);
    assert.equal((await get<ListPhotoView[]>(t, '/admin/list-photos', { token: p.kt })).body.data!.length, 0);
    assert.equal(await svc.purge(), 1);
    assert.ok(!existsSync(pb));
  });
});
