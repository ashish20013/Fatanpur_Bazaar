import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import type { KycDocument } from '@fb/shared-types';
import { get, post, type TestApp, createTestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCustomer, createStaff, issueToken, setSetting } from '../helpers/fixtures';

/** v2 P7c-2 — KYC papers: private, re-encoded, signed + re-authorised reads, audited (C148, MASTER §12). */
describe('KYC documents (P7c-2)', () => {
  let t: TestApp;
  before(async () => {
    t = await createTestApp();
  });
  after(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
    await setSetting(t.db, () => t.cache.delPrefix(''), 'feature_partner_apply_enabled', '1');
  });
  const NO: Record<string, string> = { GST: '09ABCDE1234F1Z5', FSSAI: '12345678901234', PAN: 'ABCDE1234F', AADHAAR: '4321', LICENCE: 'UP/1234' };
  const shop = { address: 'Station road', pin: { lat: 25.742, lng: 81.954 }, bank: { holder: 'A B', account: '123456789012', ifsc: 'SBIN0001234' } };
  async function up(token: string, kind: string, buf: Buffer, type = 'image/jpeg', docNo: string | null = NO[kind] ?? ''): Promise<{ status: number; body: { data?: KycDocument } }> {
    const fd = new FormData();
    fd.append('kind', kind);
    if (docNo) fd.append('docNo', docNo);
    fd.append('file', new Blob([new Uint8Array(buf)], { type }), 'doc.jpg');
    const r = await fetch(`${t.baseUrl}/v1/partners/documents`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: fd });
    return { status: r.status, body: (await r.json()) as never };
  }
  const photo = (): Promise<Buffer> => sharp({ create: { width: 800, height: 600, channels: 3, background: '#cc8844' } }).jpeg().withMetadata({ exif: { IFD0: { Copyright: 'gps-secret' } } }).toBuffer();

  test('KYC-D-01 only with a pending application; re-encoded (no EXIF); no HTML; every paper with its number, of Aadhaar only 4 digits; private file', async () => {
    const c = await createCustomer(t.db);
    const tok = (await issueToken(t.app, c)).accessToken;
    assert.equal((await up(tok, 'GST', await photo())).status, 409, 'no application → no upload');
    assert.equal((await post(t, '/partners/applications', { token: tok, body: { requestedRole: 'SELLER', fullName: 'Kyc Test', villageText: 'Raniganj', shop } })).status, 201);
    assert.equal((await up(tok, 'AADHAAR', await photo(), 'image/jpeg', '1'.repeat(12))).status, 422, 'the full Aadhaar number is never taken');
    assert.equal((await up(tok, 'PAN', await photo(), 'image/jpeg', '')).status, 422, 'a paper needs its number');
    assert.equal((await up(tok, 'AADHAAR', await photo())).body.data!.docNo, '4321');
    assert.equal((await up(tok, 'GST', Buffer.from('<html><script>alert(1)</script></html>'), 'image/jpeg')).status >= 400, true, 'HTML dressed as an image refused');
    const r = await up(tok, 'SHOP_PHOTO', await photo());
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const row = await t.db('kyc_documents').where({ id: r.body.data!.id }).first();
    assert.ok(String(row.file_path).startsWith(`private/kyc/${c.id}/`), 'private folder, server-made name');
    assert.ok(row.application_id, 'tied to the application');
    const stored = await readFile(join(process.env.STORAGE_PATH as string, row.file_path));
    assert.ok(!stored.includes(Buffer.from('gps-secret')), 'EXIF gone');
    assert.match(r.body.data!.fileUrl, /^\/v1\/files\/kyc\//);
  });

  test('KYC-D-02 the link works only for whom it was made, owner or reviewer; reviewer sees + rejects with reason; audited', async () => {
    const c = await createCustomer(t.db);
    const tok = (await issueToken(t.app, c)).accessToken;
    const appId = (await post<{ id: number }>(t, '/partners/applications', { token: tok, body: { requestedRole: 'SELLER', fullName: 'Kyc Test', villageText: 'Raniganj', shop } })).body.data!.id;
    const doc = (await up(tok, 'GST', await photo())).body.data!;
    const own = await fetch(`${t.baseUrl}${doc.fileUrl}`, { headers: { authorization: `Bearer ${tok}` } });
    assert.equal(own.status, 200);
    assert.equal(own.headers.get('content-disposition')?.startsWith('attachment'), true);
    assert.equal(own.headers.get('x-content-type-options'), 'nosniff');
    // someone else with the owner's link → refused
    const other = await createCustomer(t.db);
    const otok = (await issueToken(t.app, other)).accessToken;
    assert.equal((await fetch(`${t.baseUrl}${doc.fileUrl}`, { headers: { authorization: `Bearer ${otok}` } })).status, 403);
    assert.equal((await fetch(`${t.baseUrl}${doc.fileUrl}`)).status, 401, 'no login → no file');
    // reviewer gets their own link
    const admin = await createStaff(t.db, 'ADMIN');
    const at = (await issueToken(t.app, admin)).accessToken;
    const list = await get<KycDocument[]>(t, `/admin/partners/${appId}/documents`, { token: at });
    assert.equal(list.body.data!.length, 1);
    const pic = await fetch(`${t.baseUrl}${list.body.data![0]!.fileUrl}`, { headers: { authorization: `Bearer ${at}` } });
    assert.equal(pic.status, 200);
    assert.equal(Buffer.from(await pic.arrayBuffer()).subarray(0, 3).toString('hex'), 'ffd8ff', 'a real picture, not a Buffer written as JSON');
    assert.ok(await t.db('audit_logs').where({ action: 'kyc.view', actor_id: admin.id }).first('id'), 'who looked is recorded');
    assert.equal((await post(t, `/admin/kyc-documents/${doc.id}/review`, { token: at, body: { status: 'REJECTED' } })).status, 400, 'reason needed');
    assert.equal((await post(t, `/admin/kyc-documents/${doc.id}/review`, { token: at, body: { status: 'REJECTED', note: 'photo dhundhli hai' } })).status, 200);
    assert.equal((await get<KycDocument[]>(t, '/partners/documents', { token: tok })).body.data![0]!.status, 'REJECTED');
    assert.ok(await t.db('notifications').where({ type: 'kyc.rejected', user_id: c.id }).first('id'), 'applicant told');
    // approval: the papers go with the new shop
    assert.equal((await post(t, `/admin/partners/${appId}/approve`, { token: at, body: {} })).status, 201);
    const sid = (await t.db('sellers').where({ user_id: c.id }).first('id')).id;
    assert.equal((await get<KycDocument[]>(t, `/admin/sellers/${sid}/documents`, { token: at })).body.data!.length, 1);
    const sup = await createStaff(t.db, 'SUPERVISOR');
    assert.equal((await get(t, `/admin/partners/${appId}/documents`, { token: (await issueToken(t.app, sup)).accessToken })).status, 403);
  });
});
