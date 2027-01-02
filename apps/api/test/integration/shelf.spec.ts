import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { ShelfAdminView, ShelfView } from '@fb/shared-types';
import { get, post, put, type TestApp, createTestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCategory, createCustomer, createProduct, createServiceableAddress, createStaff, grantPermission, issueToken, setSetting } from '../helpers/fixtures';
import { ShelfService } from '../../src/modules/shelf/shelf.service';

/** v2 P11a (C166, A44) — "आपके लिए": his own orders only, no medicines, in stock now, season list from the panel. */
describe('smart shelf (P11a)', () => {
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
  const on = (v = '1'): Promise<void> => setSetting(t.db, () => t.cache.delPrefix(''), 'feature_smart_shelf_enabled', v);
  const ymd = (n: number): string => new Date(Date.now() + 5.5 * 3600_000 + n * 86_400_000).toISOString().slice(0, 10);
  let seq = 0;
  async function person() {
    const c = await createCustomer(t.db);
    return { id: c.id, addressId: await createServiceableAddress(t.db, c.id), token: (await issueToken(t.app, c)).accessToken };
  }
  async function order(p: { id: number; addressId: number }, daysAgo: number, products: number[], extra: Record<string, unknown> = {}): Promise<void> {
    const [id] = await t.db('orders').insert({
      order_number: `FB-SH-${++seq}`, customer_id: p.id, address_id: p.addressId, order_type: 'DELIVERY', status: 'DELIVERED', items_total: '10.00', delivery_fee: '0.00', visiting_charge: '0.00', discount: '0.00', wallet_used: '0.00',
      grand_total: '10.00', payment_method: 'COD', payment_status: 'PAID', ship_name: 'R', ship_phone: '910000000000', ship_line1: 'x', ship_village: 'Koyam', requires_prescription: 0, placed_at: t.db.raw('NOW() - INTERVAL ? DAY', [daysAgo]), ...extra,
    });
    await t.db('order_items').insert(products.map((x) => ({ order_id: id, product_id: x, product_name: `p${x}`, unit_price: '10.00', quantity: 1, line_total: '10.00' })));
  }
  async function goods() {
    const cat = await createCategory(t.db, { vertical: 'GROCERY' });
    const mk = async (o: Record<string, unknown> = {}): Promise<number> => (await createProduct(t.db, cat.id, { price: '10.00', stockQty: 20, ...o })).id;
    return { atta: await mk(), tel: await mk(), namak: await mk(), cheeni: await mk(), chai: await mk(), dawa: await mk(), rang: await mk() };
  }
  const shelf = async (token: string): Promise<number[]> => (await get<ShelfView>(t, '/users/me/shelf', { token })).body.data!.items.map((x) => x.id);

  test('SH-01 off → empty; on → due first; nobody else’s goods; medicine never; sold out and just ordered drop out at once', async () => {
    const g = await goods();
    await t.db('products').where({ id: g.dawa }).update({ is_regulated: 1 });
    const a = await person();
    const b = await person();
    for (const d of [30, 20, 10]) await order(a, d, [g.atta, g.dawa]);
    await order(a, 60, [g.tel, g.namak, g.cheeni]);
    await order(a, 40, [g.chai], { subscription_id: 77 });
    await order(a, 50, [g.rang], { status: 'CANCELLED' });
    await order(b, 40, [g.rang]);
    const svc = t.app.get(ShelfService);
    await on();
    assert.equal(await svc.compute(), 2);
    assert.equal(await svc.compute(), 2, 'again → same rows, no duplicates');
    const s = await shelf(a.token);
    assert.equal(s[0], g.atta, 'every 10 days, 10 days ago → due');
    assert.deepEqual([...s].sort((x, y) => x - y), [g.atta, g.tel, g.namak, g.cheeni].sort((x, y) => x - y), 'no medicine, no plan goods, no cancelled order, nothing of b');
    assert.deepEqual(await shelf(b.token), [], 'one item is not a row');
    assert.equal((await get(t, '/users/me/shelf')).status, 401);
    await t.db('products').where({ id: g.tel }).update({ stock_qty: 0 });
    t.cache.delPrefix('');
    assert.ok(!(await shelf(a.token)).includes(g.tel), 'sold out → gone without waiting for the night');
    await t.db('products').where({ id: g.tel }).update({ stock_qty: 5 });
    await order(a, 0, [g.atta], { status: 'CONFIRMED' });
    assert.ok(!(await shelf(a.token)).includes(g.atta), 'ordered today → not offered again');
    await on('0');
    assert.deepEqual(await shelf(a.token), []);
  });

  test('SH-02 bought together: only when 3 different customers did; closing the account removes the row', async () => {
    const g = await goods();
    await on();
    const me = await person();
    await order(me, 40, [g.atta]);
    await order(me, 45, [g.tel]);
    await order(me, 50, [g.namak]);
    const [x, y, z] = [await person(), await person(), await person()];
    await order(x, 5, [g.atta, g.chai]);
    await order(x, 6, [g.atta, g.chai]);
    await order(y, 5, [g.atta, g.chai]);
    const svc = t.app.get(ShelfService);
    await svc.compute();
    assert.ok(!(await shelf(me.token)).includes(g.chai), 'two customers are not enough');
    await order(z, 5, [g.atta, g.chai]);
    await svc.compute();
    assert.ok((await shelf(me.token)).includes(g.chai));
    assert.equal((await t.db('user_shelf').where({ user_id: me.id, product_id: g.chai }).first('reason')).reason, 'WITH');
    assert.equal((await post(t, '/users/me/delete', { token: me.token, body: {} })).status < 300, true);
    assert.equal((await t.db('user_shelf').where({ user_id: me.id })).length, 0, 'gone with the account, not at night');
  });

  test('SH-03 seasons: products.manage only; wrong dates / medicine refused; a live season comes forward, an ended one does not', async () => {
    const g = await goods();
    await t.db('products').where({ id: g.dawa }).update({ prescription_required: 1 });
    const owner = await createStaff(t.db, 'ADMIN', { globalAdmin: true });
    const ot = (await issueToken(t.app, owner)).accessToken;
    const sup = await createStaff(t.db, 'SUPERVISOR');
    const st = (await issueToken(t.app, sup)).accessToken;
    const body = { labelHi: 'होली', labelEn: 'Holi', startsOn: ymd(-1), endsOn: ymd(5), isActive: true, productIds: [g.rang] };
    assert.equal((await get(t, '/admin/shelf', { token: st })).status, 403);
    assert.equal((await post(t, '/admin/shelf/seasons', { token: ot, body: { ...body, endsOn: ymd(-3) } })).status, 422);
    assert.equal((await post(t, '/admin/shelf/seasons', { token: ot, body: { ...body, startsOn: '2026-02-31' } })).status, 400, 'no such day');
    assert.equal((await post(t, '/admin/shelf/seasons', { token: ot, body: { ...body, productIds: [g.dawa] } })).status, 422, 'medicine');
    assert.equal((await post(t, '/admin/shelf/recompute', { token: ot, body: {} })).status, 422, 'feature off');
    await on();
    const id = (await post<{ id: number }>(t, '/admin/shelf/seasons', { token: ot, body })).body.data!.id;
    const me = await person();
    await order(me, 40, [g.atta, g.tel]);
    assert.equal((await post<{ customers: number }>(t, '/admin/shelf/recompute', { token: ot, body: {} })).body.data!.customers, 1);
    assert.ok((await shelf(me.token)).includes(g.rang));
    const v = (await get<ShelfAdminView>(t, '/admin/shelf', { token: ot })).body.data!;
    assert.deepEqual([v.on, v.customers, v.seasons[0]!.live, v.seasons[0]!.startsOn, v.seasons[0]!.products.map((p) => p.id)], [true, 1, true, ymd(-1), [g.rang]]);
    assert.equal((await put(t, `/admin/shelf/seasons/${id}`, { token: ot, body: { ...body, startsOn: ymd(-9), endsOn: ymd(-2) } })).status, 200);
    await post(t, '/admin/shelf/recompute', { token: ot, body: {} });
    assert.deepEqual(await shelf(me.token), [], 'two goods left → no row');
    assert.equal((await put(t, '/admin/shelf/seasons/999999', { token: ot, body })).status, 404);
    const adm = await createStaff(t.db, 'ADMIN', { globalAdmin: false });
    const at = (await issueToken(t.app, adm)).accessToken;
    await grantPermission(t.db, adm.id, 'products.manage', false, owner.id);
    t.cache.delPrefix('');
    assert.equal((await get(t, '/admin/shelf', { token: at })).status, 403, 'an admin without products.manage');
  });

  test('SH-04 one row at home, everything on its own page (C184)', async () => {
    const cat = await createCategory(t.db, { vertical: 'GROCERY' });
    const many: number[] = [];
    for (let i = 0; i < 20; i++) many.push((await createProduct(t.db, cat.id, { price: '10.00', stockQty: 20 })).id);
    await on();
    const a = await person();
    await order(a, 30, many);
    await t.app.get(ShelfService).compute();
    const row = await shelf(a.token);
    const all = (await get<ShelfView>(t, '/users/me/shelf?all=1', { token: a.token })).body.data!.items.map((x) => x.id);
    assert.ok(all.length > row.length && all.length <= 24, `${row.length} → ${all.length}`);
    assert.deepEqual(all.slice(0, row.length), row, 'same order');
  });
});
