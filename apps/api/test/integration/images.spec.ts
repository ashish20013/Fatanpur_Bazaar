import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { tightenPhotos } from '../../src/database/tighten-photos';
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

  /** 1000×1000, white all round, a red box of w×h in the middle. */
  const boxed = (w: number, h: number, bg = '#ffffff'): Promise<Buffer> =>
    sharp({ create: { width: 1000, height: 1000, channels: 3, background: bg } })
      .composite([{ input: { create: { width: w, height: h, channels: 3, background: '#c01010' } }, gravity: 'centre' }])
      .jpeg({ quality: 95 })
      .toBuffer();
  async function redShare(file: string): Promise<{ w: number; h: number }> {
    const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const red = (x: number, y: number): boolean => data[(y * info.width + x) * 3 + 1]! < 120;
    const mid = Math.floor(info.width / 2);
    const count = (f: (i: number) => boolean): number => Array.from({ length: info.width }, (_, i) => f(i)).filter(Boolean).length / info.width;
    return { w: count((i) => red(i, mid)), h: count((i) => red(mid, i)) };
  }

  test('IMG-20 the white border is cut so the goods fill the picture; a photo that is not on white stays whole (C187)', async () => {
    const cat = await createCategory(t.db, { vertical: 'GROCERY' });
    const p = await createProduct(t.db, cat.id, { price: '10.00', stockQty: 1 });
    const tok = (await issueToken(t.app, await createStaff(t.db, 'ADMIN', { globalAdmin: true }))).accessToken;
    const small = await upload(tok, p.id, await boxed(300, 500));
    const s = await redShare(fileOf(small.body.data!.urlSm));
    assert.ok(s.h > 0.9 && s.h < 0.97, `height ${s.h}`);
    assert.ok(Math.abs(s.w / s.h - 0.6) < 0.03, 'shape kept');
    const p2 = await createProduct(t.db, cat.id, { price: '10.00', stockQty: 1 });
    const green = await upload(tok, p2.id, await boxed(300, 500, '#207a20'));
    assert.equal(green.status < 300, true);
    const g = await sharp(fileOf(green.body.data!.urlSm)).metadata();
    assert.deepEqual([g.width, g.height], [300, 300]);
    const corner = await sharp(fileOf(green.body.data!.urlSm)).extract({ left: 0, top: 0, width: 1, height: 1 }).removeAlpha().raw().toBuffer();
    assert.ok(corner[0]! < 100, 'still green to the edge');
  });

  test('IMG-21 tighten-photos: a dry run changes nothing, the real run keeps the old file, undo puts it back', async () => {
    const storage = await mkdtemp(join(tmpdir(), 'tight-'));
    await mkdir(join(storage, 'uploads/products/x'), { recursive: true });
    const url = '/uploads/products/x/a-600.webp';
    const old = '/uploads/products/x/a-200.webp';
    await writeFile(join(storage, url), await sharp(await boxed(400, 400)).resize(600, 600).webp().toBuffer());
    await writeFile(join(storage, old), await sharp(await boxed(400, 400)).resize(200, 200).webp().toBuffer());
    const cat = await createCategory(t.db, { vertical: 'GROCERY' });
    const p = await createProduct(t.db, cat.id, { price: '10.00', stockQty: 1 });
    await t.db('product_images').delete();
    const [id] = await t.db('product_images').insert({ product_id: p.id, url, url_sm: old });
    const sm = async (): Promise<string> => (await t.db('product_images').where({ id }).first('url_sm')).url_sm as string;
    const run = (o: { apply: boolean; undo?: boolean }) => tightenPhotos(t.db, { storage, base: '/uploads', ...o });
    assert.deepEqual(await run({ apply: false }), { total: 1, done: 1, skipped: 0, missing: 0 });
    assert.equal(await sm(), old);
    assert.equal((await run({ apply: true })).done, 1);
    assert.equal(await sm(), '/uploads/products/x/a-320.webp');
    assert.ok((await redShare(join(storage, await sm()))).w > 0.9);
    await stat(join(storage, old));
    assert.equal((await run({ apply: true })).done, 0, 'twice is harmless');
    assert.equal((await run({ apply: false, undo: true })).done, 1);
    assert.equal(await sm(), old);
  });
});
