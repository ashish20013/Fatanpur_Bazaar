import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { get, type TestApp, createTestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCategory, createCustomer, createProduct, createServiceableAddress, createStaff, issueToken } from '../helpers/fixtures';

type Row = { key: string; label: string; orders: number; qty: number | null; amount: string; extra?: Record<string, string | null> };

/** v2 P4b — sales analytics + finance dashboard + CSV export. */
describe('reports: sales analytics + finance (P4b)', () => {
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

  const today = (): string => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

  /** Two delivered orders (Koyam: 2 lines, Gura: 1 line), one cancelled order that must not count. */
  async function data() {
    const cust = await createCustomer(t.db, { name: 'Ramesh' });
    const addressId = await createServiceableAddress(t.db, cust.id);
    const cat = await createCategory(t.db, { vertical: 'GROCERY' });
    const aloo = await createProduct(t.db, cat.id, { price: '40.00', stockQty: 50 });
    const pyaz = await createProduct(t.db, cat.id, { price: '30.00', stockQty: 50 });
    const rider = await createStaff(t.db, 'DELIVERY_BOY', { name: 'Sonu' });
    const order = async (no: string, village: string, status: string, method: string, total: string) => {
      const [id] = await t.db('orders').insert({
        order_number: no, customer_id: cust.id, address_id: addressId, order_type: 'DELIVERY', status, items_total: total, delivery_fee: '20.00', visiting_charge: '0.00',
        discount: '0.00', wallet_used: '0.00', grand_total: (Number(total) + 20).toFixed(2), payment_method: method, payment_status: 'PAID', ship_name: 'R', ship_phone: '919999999999',
        ship_line1: 'Ward 4', ship_village: village, requires_prescription: 0,
      });
      await t.db('payments').insert({ order_id: id, method, status: 'PAID', amount: (Number(total) + 20).toFixed(2), amount_received: (Number(total) + 20).toFixed(2), paid_at: t.db.fn.now() });
      return id as number;
    };
    const o1 = await order('FB-20261218-9001', 'Koyam', 'DELIVERED', 'COD', '110.00');
    const o2 = await order('FB-20261218-9002', 'Gura', 'COMPLETED', 'GATEWAY', '40.00');
    const o3 = await order('FB-20261218-9003', 'Koyam', 'CANCELLED', 'COD', '500.00');
    const line = (orderId: number, p: { id: number }, name: string, qty: number, total: string, seller: { id: number | null; name: string | null }) =>
      t.db('order_items').insert({ order_id: orderId, product_id: p.id, product_name: name, unit_price: '1.00', quantity: qty, line_total: total, seller_id: seller.id, seller_name: seller.name });
    await line(o1, aloo, 'Aloo', 2, '80.00', { id: null, name: null });
    await line(o1, pyaz, 'Pyaz', 1, '30.00', { id: 7, name: 'Sharma Kirana' });
    await line(o2, aloo, 'Aloo', 1, '40.00', { id: null, name: null });
    await line(o3, aloo, 'Aloo', 10, '500.00', { id: null, name: null });
    await t.db('delivery_assignments').insert([
      { order_id: o1, rider_id: rider.id, status: 'DELIVERED', earning: '25.00', cod_collected: '130.00' },
      { order_id: o2, rider_id: rider.id, status: 'DELIVERED', earning: '25.00', cod_collected: '0.00' },
    ]);
    // a refund through Cashfree today, and one into the wallet
    await t.db('payments').where({ order_id: o2 }).update({ refund_amount: '10.00', refunded_at: t.db.fn.now(), refund_ref: 'rf-9001-1' });
    return { o1, o2, rider };
  }

  test('ANA-01 breakdowns: product, seller (no seller = Fatanpur Bazaar), village, rider, hour/day — delivered only', async () => {
    await data();
    const tok = (await issueToken(t.app, await createStaff(t.db, 'ADMIN', { globalAdmin: true }))).accessToken;
    const q = (by: string) => get<{ rows: Row[]; totals: { orders: number; amount: string } }>(t, `/admin/reports/breakdown?by=${by}&from=${today()}&to=${today()}`, { token: tok });
    const p = await q('product');
    assert.equal(p.status, 200, JSON.stringify(p.body));
    assert.deepEqual(p.body.data!.rows.map((r) => [r.label, r.qty, r.amount]), [['Aloo', 3, '120.00'], ['Pyaz', 1, '30.00']]);
    assert.deepEqual(p.body.data!.totals, { orders: 2, amount: '190.00' }, 'cancelled order not counted');
    // C165 — a product renamed after an order is still one line
    const one = await t.db('order_items').where({ product_name: 'Aloo' }).first();
    if (one) {
      const copy: Record<string, unknown> = { ...one, product_name: 'Aloo (naya)' };
      delete copy.id;
      await t.db('order_items').insert(copy);
      assert.equal((await q('product')).body.data!.rows.length, 2, 'renamed product stays one line');
      await t.db('order_items').where({ product_name: 'Aloo (naya)' }).delete();
    } else assert.fail('fixture changed');
    const s = (await q('seller')).body.data!.rows;
    assert.deepEqual(s.map((r) => [r.label, r.amount]), [['Fatanpur Bazaar', '120.00'], ['Sharma Kirana', '30.00']]);
    const v = (await q('village')).body.data!.rows;
    assert.deepEqual(v.map((r) => [r.label, r.orders, r.amount]), [['Koyam', 1, '130.00'], ['Gura', 1, '60.00']]);
    const rd = (await q('rider')).body.data!.rows;
    assert.deepEqual([rd[0].label, rd[0].orders, rd[0].amount, rd[0].extra?.earning, rd[0].extra?.cod], ['Sonu', 2, '190.00', '50.00', '130.00']);
    const d = (await q('day')).body.data!.rows;
    assert.deepEqual(d.map((r) => [r.key, r.orders]), [[today(), 2]]);
    const h = (await q('hour')).body.data!.rows;
    assert.match(h[0].label, /^\d\d:00–\d\d:00$/);
    assert.equal((await q('nope')).status, 400);
    assert.equal((await get(t, `/admin/reports/breakdown?by=product&from=${today()}&to=2020-01-01`, { token: tok })).status, 400, 'from after to');
  });

  test('ANA-02 finance: collected by method, refunds by route, waiting money, sales totals, by day', async () => {
    await data();
    const tok = (await issueToken(t.app, await createStaff(t.db, 'ADMIN', { globalAdmin: true }))).accessToken;
    const f = await get<{ collected: { method: string; amount: string }[]; refunds: { route: string; amount: string }[]; sales: Record<string, unknown>; byDay: Record<string, string>[]; pending: Record<string, { count: number }> }>(t, `/admin/reports/finance?from=${today()}&to=${today()}`, { token: tok });
    assert.equal(f.status, 200, JSON.stringify(f.body));
    const c = Object.fromEntries(f.body.data!.collected.map((x) => [x.method, x.amount]));
    assert.deepEqual(c, { COD: '650.00', GATEWAY: '60.00' }, 'money received counts by when it came, cancelled one too');
    assert.deepEqual(f.body.data!.refunds, [{ route: 'GATEWAY', payments: 1, amount: '10.00' }]);
    assert.deepEqual(f.body.data!.sales, { orders: 2, items: '150.00', deliveryFees: '40.00', discounts: '0.00', walletUsed: '0.00', total: '190.00' });
    assert.deepEqual(f.body.data!.byDay, [{ date: today(), COD: '650.00', GATEWAY: '60.00', UPI: '0.00', refunds: '10.00' }]);
    assert.equal(f.body.data!.pending.refundQueue.count, 0);
  });

  test('ANA-03 permissions + CSV export: BOM, no formula injection, audit; supervisor cannot see finance or customers', async () => {
    await data();
    const tok = (await issueToken(t.app, await createStaff(t.db, 'ADMIN', { globalAdmin: true }))).accessToken;
    await t.db('order_items').where({ product_name: 'Pyaz' }).update({ product_name: '=HYPERLINK("x")', product_name_hi: null });
    const res = await fetch(`${t.baseUrl}/v1/admin/reports/export?kind=sales-product&from=${today()}&to=${today()}`, { headers: { authorization: `Bearer ${tok}` } });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') ?? '', /text\/csv/);
    assert.match(res.headers.get('content-disposition') ?? '', /attachment; filename="fatanpur-sales-product-/);
    const bytes = Buffer.from(await res.arrayBuffer());
    assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'BOM for Excel (Hindi opens right)');
    const csv = bytes.toString('utf8');
    assert.ok(csv.includes(`"'=HYPERLINK(""x"")"`), csv);
    assert.ok(csv.includes('Aloo,2,3,120.00'), csv);
    assert.equal(Number((await t.db('audit_logs').where({ action: 'report.export' }).count({ n: '*' }))[0].n), 1);
    const sup = (await issueToken(t.app, await createStaff(t.db, 'SUPERVISOR'))).accessToken;
    await t.db('role_permissions').where({ role: 'SUPERVISOR' }).whereIn('permission_code', ['payments.view', 'customers.view']).del();
    await t.db('role_permissions').insert({ role: 'SUPERVISOR', permission_code: 'reports.view' }).catch(() => undefined);
    t.cache.delPrefix('');
    assert.equal((await get(t, `/admin/reports/finance`, { token: sup })).status, 403);
    assert.equal((await get(t, `/admin/reports/breakdown?by=customer`, { token: sup })).status, 403);
    assert.equal((await get(t, `/admin/reports/breakdown?by=village`, { token: sup })).status, 200);
    const cust = (await issueToken(t.app, await createCustomer(t.db))).accessToken;
    assert.equal((await get(t, `/admin/reports/breakdown?by=village`, { token: cust })).status, 403);
  });
});
