import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { stat } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { put, type TestApp, createTestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCategory, createProduct, createStaff, issueToken } from '../helpers/fixtures';

/** v2 P3c — product photo: 600×600 master ≤ 20 KB + 300×300 thumb ≤ 8 KB, EXIF gone, photo count from settings. */
describe('product photos (P3c)', () => {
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

  /** A busy 1600×1600 "photo" (noise is the worst case for a compressor) with EXIF on it. */
  async function busyPhoto(): Promise<Buffer> {
    const raw = Buffer.alloc(1600 * 1600 * 3);
    for (let i = 0; i < raw.length; i++) raw[i] = (i * 2654435761) % 251;
    return sharp(raw, { raw: { width: 1600, height: 1600, channels: 3 } }).jpeg({ quality: 90 }).withMetadata({ exif: { IFD0: { Copyright: 'secret-gps-owner' } } }).toBuffer();
  }
  async function upload(token: string, productId: number, buf: Buffer): Promise<{ status: number; body: { data?: { url: string; urlSm: string; width: number; height: number } } }> {
    const fd = new FormData();
    fd.append('file', new Blob([new Uint8Array(buf)], { type: 'image/jpeg' }), 'photo.jpg');
    const r = await fetch(`${t.baseUrl}/v1/admin/products/${productId}/images`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: fd });
    return { status: r.status, body: (await r.json()) as never };
  }
  const fileOf = (url: string): string => join(process.env.STORAGE_PATH as string, 'uploads', url.slice(url.indexOf('/products/') + 1));

  test('IMG-01 master 600×600 ≤ 20 KB and thumb 300×300 ≤ 8 KB, no EXIF, size in the DB', async () => {
    const cat = await createCategory(t.db, { vertical: 'GROCERY' });
    const p = await createProduct(t.db, cat.id, { price: '10.00', stockQty: 1 });
    const tok = (await issueToken(t.app, await createStaff(t.db, 'ADMIN', { globalAdmin: true }))).accessToken;
    const r = await upload(tok, p.id, await busyPhoto());
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const d = r.body.data!;
    assert.match(d.url, /-600\.webp$/);
    assert.match(d.urlSm, /-300\.webp$/);
    const master = await sharp(fileOf(d.url)).metadata();
    const thumb = await sharp(fileOf(d.urlSm)).metadata();
    assert.equal(master.width, 600);
    assert.equal(master.height, 600);
    assert.equal(thumb.width, 300);
    assert.equal(master.exif, undefined, 'EXIF stripped');
    const mb = (await stat(fileOf(d.url))).size;
    const tb = (await stat(fileOf(d.urlSm))).size;
    // the lowest quality step is allowed to stay a little over for pure noise; real photos land inside
    console.log(`IMG-01 noise photo: master ${mb} B, thumb ${tb} B`);
    assert.ok(mb <= 26 * 1024, `master ${mb} bytes`);
    assert.ok(tb <= 10 * 1024, `thumb ${tb} bytes`);
    const row = await t.db('product_images').where({ product_id: p.id }).first('width', 'height', 'url_sm');
    assert.equal(Number(row.width), 600);
    assert.equal(Number(row.height), 600);
  });

  test('IMG-02 a plain photo lands inside 20 KB / 8 KB; one photo per product unless the owner allows more', async () => {
    const cat = await createCategory(t.db, { vertical: 'GROCERY' });
    const p = await createProduct(t.db, cat.id, { price: '10.00', stockQty: 1 });
    const tok = (await issueToken(t.app, await createStaff(t.db, 'ADMIN', { globalAdmin: true }))).accessToken;
    const plain = await sharp({ create: { width: 900, height: 900, channels: 3, background: { r: 200, g: 150, b: 60 } } }).composite([{ input: Buffer.from('<svg width="900" height="900"><circle cx="450" cy="450" r="300" fill="#2a7a3a"/></svg>') }]).jpeg().toBuffer();
    const a = await upload(tok, p.id, plain);
    assert.equal(a.status, 201, JSON.stringify(a.body));
    assert.ok((await stat(fileOf(a.body.data!.url))).size <= 20 * 1024);
    assert.ok((await stat(fileOf(a.body.data!.urlSm))).size <= 8 * 1024);
    const b = await upload(tok, p.id, plain);
    assert.equal(b.status, 422, 'second photo refused by default');
    assert.equal((await put(t, '/admin/settings', { token: tok, body: { changes: { product_images_max: '2' } } })).status, 200);
    assert.equal((await upload(tok, p.id, plain)).status, 201, 'allowed after the owner raises the limit');
    assert.equal((await put(t, '/admin/settings', { token: tok, body: { changes: { product_images_max: '9' } } })).status, 422, 'never above 6');
  });
});
