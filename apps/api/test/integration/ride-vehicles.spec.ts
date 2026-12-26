import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import type { RideVehicle } from '@fb/shared-types';
import { istDate } from '../../src/common/utils/time';
import { get, post, put, type TestApp, createTestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCustomer, createStaff, grantPermission, issueToken, setSetting } from '../helpers/fixtures';

/** v2 P10a (C161, C162, A68) — ride vehicles + papers + the owner's legal record before rides can go on. */
describe('ride vehicles (P10a)', () => {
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
  const on = async () => setSetting(t.db, () => t.cache.delPrefix(''), 'feature_rides_enabled', '1');
  const day = (n: number): string => istDate(new Date(Date.now() + n * 86_400_000));
  /** A scoped admin gets only what the owner ticks (identity.service): tick rides.verify. */
  const reviewer = async (): Promise<string> => {
    const owner = await createStaff(t.db, 'ADMIN', { globalAdmin: true });
    const a = await createStaff(t.db, 'ADMIN', { globalAdmin: false });
    await grantPermission(t.db, a.id, 'rides.verify', true, owner.id);
    return (await issueToken(t.app, a)).accessToken;
  };
  const photo = (): Promise<Buffer> => sharp({ create: { width: 600, height: 400, channels: 3, background: '#4488cc' } }).jpeg().toBuffer();
  async function up(token: string, vehicleId: number, fields: Record<string, string>): Promise<{ status: number; body: { data?: RideVehicle; error?: unknown } }> {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) fd.append(k, v);
    fd.append('file', new Blob([new Uint8Array(await photo())], { type: 'image/jpeg' }), 'p.jpg');
    const r = await fetch(`${t.baseUrl}/v1/rider/ride-vehicles/${vehicleId}/docs`, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: fd });
    return { status: r.status, body: (await r.json()) as never };
  }

  test('RV-01 flag off or not a rider → 404; rider adds a bike (number checked, one owner per number)', async () => {
    const rider = await createStaff(t.db, 'DELIVERY_BOY');
    const tok = (await issueToken(t.app, rider)).accessToken;
    const bike = { kind: 'BIKE', regNo: 'up72 ab-1234', model: 'Splendor', colour: 'Black', seats: 1 };
    assert.equal((await post(t, '/rider/ride-vehicles', { token: tok, body: bike })).status, 404, 'flag off');
    await on();
    const cust = (await issueToken(t.app, await createCustomer(t.db))).accessToken;
    assert.ok([403, 404].includes((await get(t, '/rider/ride-vehicles', { token: cust })).status), 'customer cannot');
    assert.equal((await post(t, '/rider/ride-vehicles', { token: tok, body: { ...bike, regNo: 'HELLO12' } })).status, 422, 'bad number');
    assert.equal((await post(t, '/rider/ride-vehicles', { token: tok, body: { ...bike, seats: 2 } })).status, 400, 'a bike carries one passenger');
    const r = await post<RideVehicle>(t, '/rider/ride-vehicles', { token: tok, body: bike });
    assert.equal(r.status, 201, JSON.stringify(r.body));
    assert.equal(r.body.data!.regNo, 'UP72AB1234', 'stored without spaces or dashes');
    assert.equal(r.body.data!.ready, false);
    assert.deepEqual(r.body.data!.missing, ['RC', 'INSURANCE', 'LICENCE', 'PAN', 'AADHAAR']);
    const other = (await issueToken(t.app, await createStaff(t.db, 'DELIVERY_BOY'))).accessToken;
    assert.equal((await post(t, '/rider/ride-vehicles', { token: other, body: { ...bike, regNo: 'UP72AB1234' } })).status, 409, 'number already registered');
  });

  test('RV-02 papers: expiry required + not past; ready only after approval and every paper accepted; IDOR 404; links per viewer', async () => {
    await on();
    const rider = await createStaff(t.db, 'DELIVERY_BOY');
    const tok = (await issueToken(t.app, rider)).accessToken;
    const v = (await post<RideVehicle>(t, '/rider/ride-vehicles', { token: tok, body: { kind: 'BIKE', regNo: 'UP72AB4321', model: 'Platina', seats: 1 } })).body.data!;
    assert.equal((await up(tok, v.id, { kind: 'INSURANCE', docNo: 'OG241101' })).status, 422, 'insurance needs an expiry date');
    assert.equal((await up(tok, v.id, { kind: 'INSURANCE', docNo: 'OG241101', expiresOn: day(-1) })).status, 422, 'expired paper refused');
    for (const f of [{ kind: 'RC', docNo: '' }, { kind: 'RC', docNo: 'UP72AB9999' }, { kind: 'PAN', docNo: 'ABC' }, { kind: 'AADHAAR', docNo: '123456784321' }]) assert.equal((await up(tok, v.id, f)).status, 422, JSON.stringify(f));
    const other = (await issueToken(t.app, await createStaff(t.db, 'DELIVERY_BOY'))).accessToken;
    assert.equal((await up(other, v.id, { kind: 'RC' })).status, 404, 'not your vehicle');
    const papers: Record<string, string>[] = [{ kind: 'RC', docNo: 'UP72 AB 4321' }, { kind: 'INSURANCE', expiresOn: day(300), docNo: 'OG-24-1101-1802' }, { kind: 'PAN', docNo: 'abcde1234f' }, { kind: 'AADHAAR', docNo: '4321' }, { kind: 'LICENCE', expiresOn: day(10), docNo: 'up7220190012345' }];
    for (const f of papers) assert.equal((await up(tok, v.id, f)).status, 201);

    const admin = await reviewer();
    const noPerm = (await issueToken(t.app, await createStaff(t.db, 'ADMIN', { globalAdmin: false }))).accessToken;
    assert.equal((await get(t, '/admin/ride-vehicles', { token: noPerm })).status, 403, 'needs rides.verify');
    const lr = await get<RideVehicle[]>(t, '/admin/ride-vehicles', { token: admin });
    assert.equal(lr.status, 200, JSON.stringify(lr.body));
    let list = lr.body.data!;
    let row = list.find((x) => x.id === v.id)!;
    assert.equal(row.docs.length, 5);
    assert.equal(row.docs.find((d) => d.kind === 'LICENCE')!.docNo, 'UP7220190012345');
    // the rider's link does not open for the admin, the admin's does
    const riderLink = (await get<RideVehicle[]>(t, '/rider/ride-vehicles', { token: tok })).body.data![0]!.docs[0]!.fileUrl;
    assert.equal((await fetch(`${t.baseUrl}${riderLink}`, { headers: { authorization: `Bearer ${admin}` } })).status, 403);
    const res = await fetch(`${t.baseUrl}${row.docs[0]!.fileUrl}`, { headers: { authorization: `Bearer ${admin}` } });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-disposition')?.startsWith('attachment'), true);
    assert.ok(await t.db('audit_logs').where({ action: 'ride_doc.view' }).first('id'), 'view audited');

    assert.equal((await post(t, `/admin/ride-vehicles/docs/${row.docs[0]!.id}/review`, { token: admin, body: { status: 'REJECTED' } })).status, 422, 'reject needs a reason');
    for (const d of row.docs) assert.equal((await post(t, `/admin/ride-vehicles/docs/${d.id}/review`, { token: admin, body: { status: 'ACCEPTED' } })).status, 200);
    row = (await get<RideVehicle[]>(t, '/admin/ride-vehicles', { token: admin })).body.data!.find((x) => x.id === v.id)!;
    assert.equal(row.ready, false, 'papers fine but the vehicle is not approved yet');
    assert.equal((await post(t, `/admin/ride-vehicles/${v.id}/review`, { token: admin, body: { status: 'APPROVED' } })).status, 200);
    list = (await get<RideVehicle[]>(t, '/admin/ride-vehicles', { token: admin })).body.data!;
    row = list.find((x) => x.id === v.id)!;
    assert.equal(row.ready, true);
    assert.deepEqual(row.expiringSoon.map((e) => e.kind), ['LICENCE'], 'licence runs out within 15 days');
    // his own papers count for his second vehicle too
    const v2 = (await post<RideVehicle>(t, '/rider/ride-vehicles', { token: tok, body: { kind: 'SCOOTY', regNo: 'UP72AB5555', model: 'Activa', seats: 1 } })).body.data!;
    assert.deepEqual(v2.missing, ['RC', 'INSURANCE']);
    // an auto needs a permit as well (panel list)
    assert.ok((await t.db('audit_logs').where({ action: 'ride_vehicle.approved' }).first('id')));
    // a paper that ran out makes the vehicle not ready, without anyone touching it
    await t.db('ride_vehicle_docs').where({ vehicle_id: v.id, kind: 'LICENCE' }).update({ expires_on: day(-1) });
    row = (await get<RideVehicle[]>(t, '/admin/ride-vehicles', { token: admin })).body.data!.find((x) => x.id === v.id)!;
    assert.equal(row.ready, false);
    assert.deepEqual(row.missing, ['LICENCE']);
  });

  test('RV-03 rides can be switched on only with a current legal record; only the owner adds one', async () => {
    const owner = (await issueToken(t.app, await createStaff(t.db, 'ADMIN', { globalAdmin: true }))).accessToken;
    const admin = await reviewer();
    const flip = (tok: string) => put(t, '/admin/settings', { token: tok, body: { changes: { feature_rides_enabled: '1' }, confirm: true } });
    const refused = await flip(owner);
    assert.equal(refused.status, 422, 'no legal record yet ' + JSON.stringify(refused.body));
    assert.equal((await t.db('settings').where({ key: 'feature_rides_enabled' }).first('value')).value, '0');
    const rec = { checkedOn: day(0), validUntil: day(180), summary: 'RTO Pratapgarh: bike taxi permit and commercial insurance checked' };
    assert.equal((await post(t, '/admin/ride-legal-checks', { token: admin, body: rec })).status, 403, 'a scoped admin cannot add the record');
    assert.equal((await post(t, '/admin/ride-legal-checks', { token: owner, body: { ...rec, validUntil: day(-1) } })).status, 422, 'already out of date');
    assert.equal((await post(t, '/admin/ride-legal-checks', { token: owner, body: rec })).status, 201);
    assert.equal((await get<unknown[]>(t, '/admin/ride-legal-checks', { token: admin })).body.data!.length, 1, 'reviewers can read it');
    const ok = await flip(owner);
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.ok(await t.db('audit_logs').where({ action: 'ride_legal.add' }).first('id'));
  });
});
