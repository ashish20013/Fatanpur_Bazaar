import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SystemTasks } from '../../src/modules/jobs/system.tasks';
import { ENV, type Env } from '../../src/config/config.module';
import { get, post, put, type TestApp, createTestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCategory, createCustomer, createProduct, createServiceableAddress, createStaff, createVillage, issueToken } from '../helpers/fixtures';

/** v2 P12d (C178) — closing an account removes what the public page says it removes. */
describe('account deletion (P12d)', () => {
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

  test('DEL-01 no table keeps the number, the name or the place; the papers leave the disk; money rows stay', async () => {
    const root = t.app.get<Env>(ENV).STORAGE_PATH;
    const v = await createVillage(t.db);
    const u = await createCustomer(t.db, { name: 'Gupt Naam' });
    const phone = String((await t.db('users').where({ id: u.id }).first('phone')).phone);
    const addressId = await createServiceableAddress(t.db, u.id, { villageId: v.id });
    await t.db('addresses').where({ id: addressId }).update({ receiver_name: 'Gupt Naam', phone, line1: 'Gupt Gali', landmark: 'Gupt Mandir', latitude: 25.7412345, longitude: 81.9512345 });
    const [orderId] = await t.db('orders').insert({ order_number: 'FB-19990101-0001', customer_id: u.id, address_id: addressId, order_type: 'DELIVERY', status: 'DELIVERED', items_total: '50.00', grand_total: '50.00', payment_method: 'COD', payment_status: 'PAID', ship_name: 'Gupt Naam', ship_phone: phone, ship_line1: 'Gupt Gali', ship_landmark: 'Gupt Mandir', ship_lat: 25.7412345, ship_lng: 81.9512345, customer_note: 'Gupt baat' });
    const [conv] = await t.db('conversations').insert({ kind: 'SUPPORT', ukey: `test-${u.id}`, user_id: u.id, last_preview: 'Gupt baat' });
    await t.db('conversation_messages').insert({ conversation_id: conv, sender_id: u.id, side: 'USER', body: 'Gupt baat' });
    await t.db('notifications').insert({ user_id: u.id, type: 'TEST', title: 'Gupt Naam', body: 'x' });
    await t.db('partner_applications').insert({ user_id: u.id, requested_role: 'SELLER', full_name: 'Gupt Naam', village_text: 'Gupt Gali', aadhaar_last4: '1234', bank_last4: '4321' });
    const rel = `private/kyc/${u.id}/del-test.webp`;
    mkdirSync(join(root, 'private/kyc', String(u.id)), { recursive: true });
    writeFileSync(join(root, rel), 'x');
    await t.db('kyc_documents').insert({ user_id: u.id, kind: 'SHOP_PHOTO', file_path: rel, file_mime: 'image/webp', file_size: 1 });

    const token = (await issueToken(t.app, u)).accessToken;
    const r = await post(t, '/users/me/delete', { token, body: {} });
    assert.ok(r.status < 300, JSON.stringify(r.body));

    assert.ok(!existsSync(join(root, rel)), 'the photo of the paper is gone from the disk');
    // every text column of every table: nothing may name him (the staff log is the security record)
    const cols = (await t.db('information_schema.columns').where({ table_schema: process.env.DB_NAME }).whereIn('data_type', ['varchar', 'text', 'mediumtext', 'char']).select({ tb: 'table_name', col: 'column_name' })) as { tb: string; col: string }[];
    const left: string[] = [];
    for (const { tb, col } of cols) {
      if (/^(audit_logs|activity_logs?|schema_migrations|jobs|otp_requests)$/.test(tb)) continue;
      const n = (await t.db(tb).where(col, 'like', '%Gupt%').orWhere(col, 'like', `%${phone.slice(-10)}%`).count({ n: '*' })) as { n: number }[];
      if (Number(n[0]!.n)) left.push(`${tb}.${col}`);
    }
    assert.deepEqual(left, []);
    const o = await t.db('orders').where({ id: orderId }).first();
    assert.deepEqual([o.grand_total, o.ship_lat, o.ship_lng], ['50.00', null, null], 'the bill stays, the place does not');
    assert.equal(await t.db('addresses').where({ user_id: u.id }).whereNotNull('latitude').first('id'), undefined);
    assert.equal((await get(t, '/users/me', { token })).status, 403, 'his phone is locked out at once');
  });

  test('DEL-02 not while a ride, a consultation or a paid plan is still open', async () => {
    const u = await createCustomer(t.db);
    const token = (await issueToken(t.app, u)).accessToken;
    const [ride] = await t.db('rides').insert({ ride_number: 'RD-19990101-0001', customer_id: u.id, vehicle_kind: 'BIKE', pickup_lat: 25.7, pickup_lng: 81.9, pickup_label: 'a', drop_lat: 25.8, drop_lng: 81.9, drop_label: 'b', distance_m: 1000, straight_m: 900, distance_kind: 'STRAIGHT', rate_per_km: '8.00', min_fare: '20.00', fare: '20.00', rider_share: '20.00', pay_method: 'WALLET', status: 'SEARCHING', ride_otp: '1234' });
    const no = await post(t, '/users/me/delete', { token, body: {} });
    assert.equal(no.status, 422);
    assert.match(JSON.stringify(no.body), /सवारी/);
    await t.db('rides').where({ id: ride }).update({ status: 'COMPLETED' });
    assert.ok((await post(t, '/users/me/delete', { token, body: {} })).status < 300);
    const r = await t.db('rides').where({ id: ride }).first();
    assert.deepEqual([r.fare, r.pickup_label, Number(r.pickup_lat)], ['20.00', '-', 0]);
  });

  test('DEL-04 the nightly clean-up drops a ride route after 7 days, but not of a ride with an SOS', async () => {
    const u = await createCustomer(t.db);
    const ride = async (n: number): Promise<number> => {
      const [id] = await t.db('rides').insert({ ride_number: `RD-19990101-000${n}`, customer_id: u.id, vehicle_kind: 'BIKE', pickup_lat: 25.7, pickup_lng: 81.9, pickup_label: 'a', drop_lat: 25.8, drop_lng: 81.9, drop_label: 'b', distance_m: 1000, straight_m: 900, distance_kind: 'STRAIGHT', rate_per_km: '8.00', min_fare: '20.00', fare: '20.00', rider_share: '20.00', pay_method: 'WALLET', status: 'COMPLETED', ride_otp: '1234' });
      await t.db('ride_locations').insert([{ ride_id: id, rider_id: u.id, lat: 25.7, lng: 81.9, recorded_at: t.db.raw('NOW() - INTERVAL 8 DAY') }, { ride_id: id, rider_id: u.id, lat: 25.7, lng: 81.9, recorded_at: t.db.raw('NOW() - INTERVAL 1 DAY') }]);
      return id;
    };
    const [plain, sos] = [await ride(2), await ride(3)];
    await t.db('ride_sos').insert({ ride_id: sos, raised_by: u.id, raised_role: 'CUSTOMER' });
    await (t.app.get(SystemTasks) as unknown as { cleanup(): Promise<string> }).cleanup();
    const left = async (id: number) => (await t.db('ride_locations').where({ ride_id: id })).length;
    assert.deepEqual([await left(plain), await left(sos)], [1, 2]);
  });

  test('DEL-03 the public page: how to ask, in both languages, and no phone number', async () => {
    const res = await fetch(`${t.baseUrl}/v1/khata-band`);
    const html = await res.text();
    assert.equal(res.status, 200);
    assert.match(html, /mailto:[\w.+-]+@/);
    assert.match(html, /request account deletion/);
    assert.doesNotMatch(html, /tel:|\b[6-9]\d{9}\b/);
  });

  test('MRP-01 (C46) the panel sends one price; an old MRP in the data is left alone', async () => {
    const tok = (await issueToken(t.app, await createStaff(t.db, 'ADMIN', { globalAdmin: true }))).accessToken;
    const cat = await createCategory(t.db, { vertical: 'GROCERY' });
    const body = { categoryId: cat.id, name: 'Aloo', unit: 'kg', unitValue: 1, price: '25' };
    const c = await post<{ id: number }>(t, '/admin/products', { token: tok, body });
    assert.equal(c.status, 201, JSON.stringify(c.body));
    assert.equal((await t.db('products').where({ id: c.body.data!.id }).first('mrp')).mrp, '25.00');
    const old = await createProduct(t.db, cat.id, { price: '20.00', mrp: '30.00', stockQty: 1 });
    assert.equal((await put(t, `/admin/products/${old.id}`, { token: tok, body: { ...body, price: '40' } })).status, 200);
    assert.deepEqual(await t.db('products').where({ id: old.id }).first('price', 'mrp'), { price: '40.00', mrp: '30.00' });
  });
});
