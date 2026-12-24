import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { BulkAdminView, BulkView, ListParse } from '@fb/shared-types';
import { get, post, put, type TestApp, createTestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCategory, createCustomer, createProduct, createServiceableAddress, createStaff, issueToken, setSetting } from '../helpers/fixtures';
import { PaymentsService } from '../../src/modules/payments/payments.service';
import { QueueService } from '../../src/modules/jobs/queue.service';
import { BulkService } from '../../src/modules/bulk/bulk.service';

const ymd = (days: number): string => new Date(Date.now() + 5.5 * 3_600_000 + days * 86_400_000).toISOString().slice(0, 10);

/** v2 P11d (C169, A47) — a wedding order: list → talk → final price → paid in full → delivered; money back; alerts. */
describe('big orders (P11d)', () => {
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
  const set = (k: string, v: string) => setSetting(t.db, () => t.cache.delPrefix(''), k, v);
  const bal = async (id: number): Promise<string> => String((await t.db('wallets').where({ user_id: id }).first('balance')).balance);

  /** money on its way back (online, by hand), as "METHOD amount STATUS" */
  const back = async (no: string): Promise<string[]> => ((await t.db('bulk_refunds as f').join('bulk_requests as r', 'r.id', 'f.request_id').where('r.bulk_number', no).orderBy('f.id').select('f.*')) as { method: string; amount: string; status: string }[]).map((x) => `${x.method} ${x.amount} ${x.status}`);

  /** `percent` 100 = all of it first; the advance has its own tests (BULK-09…) */
  async function world(percent = 100) {
    await set('feature_bulk_order_enabled', '1');
    await set('bulk_advance_percent', String(percent));
    const cat = await createCategory(t.db);
    const mk = (name: string, o: Record<string, unknown> = {}) => createProduct(t.db, cat.id, { name, price: '25.00', mrp: '25.00', stockQty: 5, ...o });
    const aloo = await mk('Aloo');
    const dawa = await mk('Azithral');
    await t.db('products').where({ id: dawa.id }).update({ prescription_required: 1 });
    const c = await createCustomer(t.db, { name: 'Ramu' });
    const ct = (await issueToken(t.app, c)).accessToken;
    const address = await createServiceableAddress(t.db, c.id);
    const sup = await createStaff(t.db, 'SUPERVISOR', { name: 'Sup' });
    const st = (await issueToken(t.app, sup)).accessToken;
    const owner = await createStaff(t.db, 'ADMIN', { name: 'Owner' });
    const ot = (await issueToken(t.app, owner)).accessToken;
    const body = (o: Record<string, unknown> = {}) => ({ occasion: 'WEDDING', needDate: ymd(10), people: 300, addressId: address, note: 'सुबह <b>चाहिए</b>', items: [{ productId: aloo.id, quantity: 200 }], others: [{ name: 'पत्तल', quantity: 500 }], ...o });
    const create = (o: Record<string, unknown> = {}, token = ct) => post<BulkView>(t, '/bulk-requests', { token, body: body(o) });
    const quote = (no: string, o: Record<string, unknown> = {}, token = st) =>
      put<BulkAdminView>(t, `/admin/bulk-requests/${no}/quote`, { token, body: { lines: [{ name: 'आलू', pack: '1 किलो', quantity: 200, price: '20' }, { name: 'पत्तल', quantity: 500, price: '1.50' }], deliveryFee: '100', discount: '50', deliveryDate: ymd(9), deliveryTime: 'सुबह 8 बजे', ...o } });
    return { aloo, dawa, c, ct, sup, st, owner, ot, address, body, create, quote };
  }

  test('BULK-01 off → 404; the list keeps our prices, more than the stock, his own words; bad input; three open at most; nobody else sees it', async () => {
    const w = await world();
    await set('feature_bulk_order_enabled', '0');
    assert.equal((await w.create()).status, 404);
    await set('feature_bulk_order_enabled', '1');
    const r = await w.create();
    assert.equal(r.status, 201, JSON.stringify(r.body));
    const v = r.body.data!;
    assert.match(v.number, /^BK-\d{8}-\d{4}$/);
    assert.equal(v.status, 'NEW');
    assert.equal(v.estTotal, '5000.00', '200 × 25, the plates have no price yet');
    assert.deepEqual(v.items.map((i) => [i.name, i.quantity, i.lineTotal]), [[v.items[0]!.name, 200, '5000.00'], ['पत्तल', 500, null]]);
    assert.equal(v.note, 'सुबह चाहिए', 'plain text');
    assert.equal(v.canPay, false);
    assert.equal((await t.db('products').where({ id: w.aloo.id }).first('stock_qty')).stock_qty, 5, 'shop stock is not touched');
    for (const [o, why] of [[{ needDate: ymd(0) }, 'today'], [{ needDate: ymd(400) }, 'too far'], [{ items: [], others: [] }, 'empty'], [{ items: [{ productId: w.dawa.id, quantity: 10 }] }, 'prescription medicine'], [{ items: [{ productId: 999999, quantity: 1 }] }, 'unknown product']] as const) assert.equal((await w.create(o)).status, 422, why);
    for (const [o, why] of [[{ items: [{ productId: w.aloo.id, quantity: 0 }] }, 'zero'], [{ items: [{ productId: w.aloo.id, quantity: 5, price: '1' }] }, 'a price from the client'], [{ needDate: '2027-13-01' }, 'no such month']] as const) assert.equal((await w.create(o)).status, 400, why);
    const other = await createCustomer(t.db);
    const xt = (await issueToken(t.app, other)).accessToken;
    assert.equal((await w.create({}, xt)).status, 404, 'somebody else’s address');
    for (const p of ['', '/pay', '/check', '/cancel']) assert.equal((p ? await post(t, `/bulk-requests/${v.number}${p}`, { token: xt, body: p === '/pay' ? { method: 'WALLET', version: 1, part: 'ADVANCE' } : {} }) : await get(t, `/bulk-requests/${v.number}`, { token: xt })).status, 404, `other customer ${p}`);
    assert.equal((await get(t, '/admin/bulk-requests', { token: w.ct })).status, 403, 'a customer in the panel');
    assert.equal((await w.create()).status, 201);
  });

  test('BULK-02 two taps at once cannot pass the limit of three open', async () => {
    const w = await world();
    const rs = await Promise.all(Array.from({ length: 6 }, () => w.create()));
    assert.equal(rs.filter((r) => r.status === 201).length, 3, rs.map((r) => r.status).join());
    const nos = rs.flatMap((r) => (r.body.data?.number ? [r.body.data.number] : []));
    assert.equal(new Set(nos).size, 3, 'numbers are different');
  });

  test('BULK-03 the list reader for a big order: no per-order limit, stock does not matter, its own switch', async () => {
    const w = await world();
    await t.db('products').where({ id: w.aloo.id }).update({ stock_qty: 0, max_qty_per_order: 5, name_hi: 'आलू', unit: 'kg', unit_value: '1.000' });
    await t.cache.delPrefix('');
    assert.equal((await post(t, '/shopping/parse', { body: { text: '200 kilo aloo' } })).status, 404, 'list shopping itself is off');
    const r = await post<ListParse>(t, '/shopping/parse', { body: { text: '200 kilo aloo', bulk: true } });
    assert.equal(r.status, 200);
    const o = r.body.data!.lines[0]!.options[0]!;
    assert.deepEqual([o.quantity, o.inStock, o.approx], [200, true, false]);
  });

  test('BULK-04 supervisor talks, prices; he pays the exact price list once from the wallet; a newer price needs a new yes; delivered', async () => {
    const w = await world();
    const no = (await w.create()).body.data!.number;
    const pay = (version: number) => post<BulkView>(t, `/bulk-requests/${no}/pay`, { token: w.ct, body: { method: 'WALLET', version, part: 'ADVANCE' } });
    await t.db('wallets').where({ user_id: w.c.id }).update({ balance: '10000.00' });
    assert.equal((await pay(1)).status, 409, 'no price yet');
    assert.equal((await post<BulkAdminView>(t, `/admin/bulk-requests/${no}/contacted`, { token: w.st })).body.data!.staffName, 'Sup');
    for (const bad of [{ discount: '99999' }, { deliveryDate: ymd(-1) }, { lines: [{ name: 'x', quantity: 1, price: '0' }], deliveryFee: '0', discount: '0' }]) assert.equal((await w.quote(no, bad)).status, 422);
    assert.equal((await w.quote(no, { lines: [{ name: 'x', quantity: 1, price: '-5' }] })).status, 400);
    const q = (await w.quote(no)).body.data!;
    assert.equal(q.finalTotal, '4800.00', '4000 + 750 + 100 − 50');
    assert.equal(q.asked.length, 2, 'his own list is still there');
    assert.equal((await w.quote(no, { discount: '0' })).body.data!.finalTotal, '4850.00');
    const old = await pay(1);
    assert.equal(old.status, 409);
    assert.match(old.body.error!.message, /दाम बदल गया/);
    assert.equal(await bal(w.c.id), '10000.00');
    const two = await Promise.all([pay(2), pay(2)]);
    assert.deepEqual(two.map((r) => r.status).sort(), [200, 409], 'double tap');
    assert.equal(await bal(w.c.id), '5150.00', 'paid once');
    assert.equal((await w.quote(no)).status, 409, 'a paid order cannot be re-priced');
    assert.equal((await post(t, `/bulk-requests/${no}/cancel`, { token: w.ct })).status, 422, 'paid: only through customer care');
    assert.equal((await put(t, `/admin/bulk-requests/${no}/delivery`, { token: w.st, body: { deliveryDate: ymd(8), reason: 'बारात जल्दी है' } })).status, 200);
    assert.equal((await post<BulkAdminView>(t, `/admin/bulk-requests/${no}/done`, { token: w.st })).body.data!.status, 'DONE');
    assert.equal((await post(t, `/admin/bulk-requests/${no}/done`, { token: w.st })).status, 409);
    const told = (await t.db('notifications').where({ user_id: w.c.id }).select('type')).map((n: { type: string }) => n.type);
    for (const k of ['bulk.quoted', 'bulk.paid', 'bulk.moved', 'bulk.done']) assert.ok(told.includes(k), k);
  });

  test('BULK-05 an expired price cannot be paid; not enough in the wallet changes nothing', async () => {
    const w = await world();
    const no = (await w.create()).body.data!.number;
    await w.quote(no);
    const pay = () => post(t, `/bulk-requests/${no}/pay`, { token: w.ct, body: { method: 'WALLET', version: 1, part: 'ADVANCE' } });
    assert.equal((await pay()).status, 422, 'empty wallet');
    assert.equal((await t.db('bulk_requests').where({ bulk_number: no }).first('status')).status, 'QUOTED');
    await t.db('wallets').where({ user_id: w.c.id }).update({ balance: '9000.00' });
    await t.db('bulk_requests').where({ bulk_number: no }).update({ valid_until: t.db.raw('NOW() - INTERVAL 1 HOUR') });
    assert.equal((await pay()).status, 422, 'expired');
    assert.equal((await get<BulkView>(t, `/bulk-requests/${no}`, { token: w.ct })).body.data!.expired, true);
    assert.equal(await bal(w.c.id), '9000.00');
  });

  test('BULK-06 online money: exact → paid, more → the rest back, told twice → once, second payment / old price list / too little / cancelled → all back', async () => {
    const w = await world();
    const svc = t.app.get(BulkService) as unknown as { captured: (ref: string, id: string | null, paise: number | null) => Promise<void> };
    const st = async (no: string): Promise<string> => (await t.db('bulk_requests').where({ bulk_number: no }).first('status')).status;
    const a = (await w.create()).body.data!.number;
    await w.quote(a);
    await w.quote(a, { discount: '0' }); // version 2: 4850
    await svc.captured(`${a}-1`, 'cf-old', 480000);
    assert.equal(await st(a), 'QUOTED', 'the old price does not settle the new one');
    assert.deepEqual(await back(a), ['ONLINE 4800.00 PENDING']);
    await svc.captured(`${a}-2`, 'cf-short', 100);
    assert.equal(await st(a), 'QUOTED');
    assert.equal((await back(a)).at(-1), 'ONLINE 1.00 PENDING');
    for (let i = 0; i < 2; i++) await svc.captured(`${a}-2`, 'cf-ok', 485500);
    assert.equal(await st(a), 'PAID');
    assert.deepEqual((await back(a)).slice(2), ['ONLINE 5.00 PENDING'], '₹5 too much goes back, once');
    for (let i = 0; i < 2; i++) await svc.captured(`${a}-2`, 'cf-again', 485000);
    assert.deepEqual((await back(a)).slice(3), ['ONLINE 4850.00 PENDING'], 'a second payment goes back whole, once');
    assert.equal(String((await t.db('bulk_requests').where({ bulk_number: a }).first('amount_paid')).amount_paid), '4850.00');
    const b = (await w.create()).body.data!.number;
    await w.quote(b);
    assert.equal((await post(t, `/bulk-requests/${b}/cancel`, { token: w.ct })).status, 200);
    await svc.captured(`${b}-1`, 'cf-late', 480000);
    assert.equal(await st(b), 'CANCELLED');
    assert.deepEqual(await back(b), ['ONLINE 4800.00 PENDING']);
    assert.equal(await bal(w.c.id), '0.00', 'nothing went to the wallet');
  });

  test('BULK-07 cash by hand needs payments.verify, money back needs payments.refund; part refunds and a cancel never return more than was paid', async () => {
    const w = await world();
    const no = (await w.create()).body.data!.number;
    await w.quote(no);
    const hand = (token: string, version = 1) => post<BulkAdminView>(t, `/admin/bulk-requests/${no}/paid-by-hand`, { token, body: { version, part: 'ADVANCE', reference: 'UTR 12345' } });
    assert.equal((await hand(w.st)).status, 403, 'a supervisor may not take money down');
    assert.equal((await hand(w.ot, 9)).status, 409);
    assert.equal((await hand(w.ot)).body.data!.status, 'PAID');
    assert.equal((await hand(w.ot)).status, 409, 'once');
    const part = (token: string, amount: string) => post<BulkAdminView>(t, `/admin/bulk-requests/${no}/refund`, { token, body: { amount, reason: 'पत्तल कम आए' } });
    assert.equal((await part(w.st, '10')).status, 403);
    assert.equal((await part(w.ot, '4800.01')).status, 422);
    assert.equal((await part(w.ot, '0')).status, 422);
    assert.equal((await part(w.ot, '300')).status, 200);
    assert.deepEqual(await back(no), ['MANUAL 300.00 PENDING']);
    const cancel = (token: string) => post(t, `/admin/bulk-requests/${no}/cancel`, { token, body: { reason: 'शादी टल गई' } });
    assert.equal((await cancel(w.st)).status, 403, 'a paid one gives money back');
    assert.equal((await back(no)).length, 1);
    const both = await Promise.all([cancel(w.ot), cancel(w.ot)]);
    assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
    assert.deepEqual(await back(no), ['MANUAL 300.00 PENDING', 'MANUAL 4500.00 PENDING'], 'exactly what he paid, by hand as it came');
    assert.equal(await bal(w.c.id), '0.00');
    assert.equal((await part(w.ot, '1')).status, 409);
    const free = (await w.create()).body.data!.number;
    assert.equal((await post(t, `/admin/bulk-requests/${free}/cancel`, { token: w.st, body: { reason: 'गलती से' } })).status, 200, 'unpaid: bulk.manage is enough');
    const audits = (await t.db('audit_logs').where({ entity: 'bulk_request' }).select('action')).map((a: { action: string }) => a.action);
    for (const a of ['bulk.quote', 'bulk.paid_by_hand', 'bulk.refund_part', 'bulk.cancel']) assert.ok(audits.includes(a), a);
  });

  test('BULK-08 nobody called in time → one escalation, closed by the call; day-before and overdue alerts once; account with a paid order stays', async () => {
    const w = await world();
    const svc = t.app.get(BulkService);
    const no = (await w.create()).body.data!.number;
    assert.equal(await svc.sweep(), 0);
    await t.db('bulk_requests').where({ bulk_number: no }).update({ created_at: t.db.raw('NOW() - INTERVAL 7 HOUR') });
    assert.equal(await svc.sweep(), 1);
    assert.equal(await svc.sweep(), 0, 'once');
    const esc = () => t.db('escalations').where({ kind: 'BULK_CONTACT' }).first('open_slot', 'resolution');
    assert.equal((await esc()).open_slot, 1);
    await post(t, `/admin/bulk-requests/${no}/contacted`, { token: w.st });
    assert.deepEqual([(await esc()).open_slot, (await esc()).resolution], [null, 'CONTACTED']);
    await w.quote(no, { deliveryDate: ymd(1) });
    await post(t, `/admin/bulk-requests/${no}/paid-by-hand`, { token: w.ot, body: { version: 1, part: 'ADVANCE', reference: 'cash' } });
    assert.equal(await svc.sweep(), 1, 'tomorrow');
    await t.db('bulk_requests').where({ bulk_number: no }).update({ delivery_date: ymd(-1) });
    assert.equal(await svc.sweep(), 1, 'overdue');
    assert.equal(await svc.sweep(), 0);
    assert.equal((await post(t, '/users/me/delete', { token: w.ct, body: {} })).status, 422, 'paid goods still to come');
    await post(t, `/admin/bulk-requests/${no}/done`, { token: w.st });
    assert.equal((await post(t, '/users/me/delete', { token: w.ct, body: {} })).status < 300, true);
    const row = await t.db('bulk_requests').where({ bulk_number: no }).first('ship_name', 'ship_phone', 'amount_paid');
    assert.deepEqual([row.ship_name, row.ship_phone, String(row.amount_paid)], ['-', '-', '4800.00'], 'the person goes, the money record stays');
  });

  test('BULK-09 advance first, all the rest at delivery: a second tap never takes the rest; not delivered while money is due; paying the rest works with the feature off', async () => {
    const w = await world(30);
    const no = (await w.create()).body.data!.number;
    const pay = (part: string, version = 1) => post<BulkView>(t, `/bulk-requests/${no}/pay`, { token: w.ct, body: { method: 'WALLET', version, part } });
    await t.db('wallets').where({ user_id: w.c.id }).update({ balance: '10000.00' });
    const q = (await w.quote(no)).body.data!;
    assert.deepEqual([q.finalTotal, q.advance, q.due, q.payPart, q.payAmount], ['4800.00', '1440.00', '0.00', 'ADVANCE', '1440.00']);
    for (const advance of ['0', '4800.01']) assert.equal((await w.quote(no, { advance })).status, 422, advance);
    assert.equal((await pay('BALANCE')).status, 409, 'the advance comes first');
    assert.equal((await post(t, `/bulk-requests/${no}/pay`, { token: w.ct, body: { method: 'WALLET', version: 1 } })).status, 400, 'which part must be said');
    const taps = await Promise.all([pay('ADVANCE'), pay('ADVANCE'), pay('ADVANCE')]);
    assert.deepEqual(taps.map((r) => r.status).sort(), [200, 409, 409]);
    assert.equal(await bal(w.c.id), '8560.00');
    let v = (await get<BulkView>(t, `/bulk-requests/${no}`, { token: w.ct })).body.data!;
    assert.deepEqual([v.status, v.amountPaid, v.due, v.payPart, v.payAmount, v.canCancel], ['PAID', '1440.00', '3360.00', 'BALANCE', '3360.00', false]);
    const done = () => post<BulkAdminView>(t, `/admin/bulk-requests/${no}/done`, { token: w.st });
    const early = await done();
    assert.equal(early.status, 422);
    assert.match(early.body.error!.message, /3360\.00/);
    await set('feature_bulk_order_enabled', '0');
    assert.equal((await pay('BALANCE', 2)).status, 409, 'another price list');
    const rest = await Promise.all([pay('BALANCE'), pay('BALANCE')]);
    assert.deepEqual(rest.map((r) => r.status).sort(), [200, 409]);
    assert.equal(await bal(w.c.id), '5200.00', 'exactly 4800 in two parts');
    v = (await get<BulkView>(t, `/bulk-requests/${no}`, { token: w.ct })).body.data!;
    assert.deepEqual([v.amountPaid, v.due, v.canPay, v.balanceMethod], ['4800.00', '0.00', false, 'WALLET']);
    assert.equal((await done()).body.data!.status, 'DONE');
    assert.equal((await pay('BALANCE')).status, 409);
    const paid = await t.db('notifications').where({ user_id: w.c.id, type: 'bulk.paid' }).select('body');
    assert.deepEqual([paid.length, /1440\.00.*3360\.00/.test(JSON.stringify(paid)), /₹3360\.00 मिल गए/.test(JSON.stringify(paid))], [2, true, true]);
  });

  test('BULK-10 online advance and rest: each reference settles only its own part; repeats, wrong part, too little → back', async () => {
    const w = await world(30);
    const svc = t.app.get(BulkService) as unknown as { captured: (ref: string, id: string | null, paise: number | null) => Promise<void> };
    const no = (await w.create()).body.data!.number;
    const row = async (): Promise<string> => {
      const r = await t.db('bulk_requests').where({ bulk_number: no }).first('status', 'amount_paid');
      return `${r.status} ${r.amount_paid}`;
    };
    await w.quote(no, { advance: '1000' });
    await svc.captured(`${no}-1B`, 'cf-1', 380000);
    assert.deepEqual([await row(), (await back(no)).at(-1)], ['QUOTED 0.00', 'ONLINE 3800.00 PENDING'], 'the rest before the advance');
    for (let i = 0; i < 2; i++) await svc.captured(`${no}-1`, 'cf-2', 100000);
    assert.deepEqual([await row(), (await back(no)).at(-1)], ['PAID 1000.00', 'ONLINE 3800.00 PENDING']);
    await svc.captured(`${no}-1`, 'cf-3', 100000);
    assert.deepEqual([await row(), (await back(no)).at(-1)], ['PAID 1000.00', 'ONLINE 1000.00 PENDING'], 'a second advance does not count as part of the rest');
    await svc.captured(`${no}-1B`, 'cf-4', 379999);
    assert.deepEqual([await row(), (await back(no)).at(-1)], ['PAID 1000.00', 'ONLINE 3799.99 PENDING']);
    for (const id of [null, null]) await svc.captured(`${no}-1B`, id, 380100);
    assert.deepEqual([await row(), (await back(no)).at(-1)], ['PAID 4800.00', 'WALLET 1.00 SENT'], 'settled once; ₹1 too much, and no way back without the gateway’s id → wallet');
  });

  test('BULK-11 the rest in cash is taken down by payments.verify; the day before he is told what to keep ready; cancel gives back only what came', async () => {
    const w = await world(30);
    const no = (await w.create()).body.data!.number;
    await w.quote(no, { deliveryDate: ymd(1) });
    const hand = (token: string, part: string) => post<BulkAdminView>(t, `/admin/bulk-requests/${no}/paid-by-hand`, { token, body: { version: 1, part, reference: 'Sup ko nakad' } });
    assert.equal((await hand(w.ot, 'BALANCE')).status, 409);
    assert.equal((await hand(w.ot, 'ADVANCE')).body.data!.due, '3360.00');
    await t.app.get(BulkService).sweep();
    assert.match(JSON.stringify(await t.db('notifications').where({ user_id: w.c.id, type: 'bulk.balance_due' })), /3360\.00/);
    assert.equal((await hand(w.st, 'BALANCE')).status, 403);
    const v = (await hand(w.ot, 'BALANCE')).body.data!;
    assert.deepEqual([v.due, v.amountPaid, v.balanceReference], ['0.00', '4800.00', 'Sup ko nakad']);
    assert.equal((await hand(w.ot, 'BALANCE')).status, 409);
    const b = (await w.create()).body.data!.number;
    await w.quote(b);
    await post(t, `/admin/bulk-requests/${b}/paid-by-hand`, { token: w.ot, body: { version: 1, part: 'ADVANCE', reference: 'cash' } });
    assert.equal((await post(t, `/admin/bulk-requests/${b}/cancel`, { token: w.ot, body: { reason: 'शादी टल गई' } })).status, 200);
    assert.deepEqual(await back(b), ['MANUAL 1440.00 PENDING']);
  });

  test('BULK-12 money goes back the way it came: the last first, each to its source; the gateway is asked with one key; refused → by hand; UTR closes it; a day late → alert', async () => {
    const w = await world(30);
    const svc = t.app.get(BulkService) as unknown as { captured: (ref: string, id: string | null, paise: number | null) => Promise<void>; sweep: () => Promise<number> };
    const queue = t.app.get(QueueService);
    const asked: string[] = [];
    let refuse = true;
    const pay = t.app.get(PaymentsService) as unknown as { externalRefund: (ref: string, id: string, paise: number, key: string) => Promise<string> };
    pay.externalRefund = async (ref, id, paise, key) => {
      asked.push(`${ref.slice(-2)} ${id} ${paise} ${key}`);
      if (refuse) throw new Error('no');
      return 'rfOK';
    };
    const work = async (): Promise<void> => {
      await t.db('jobs').whereNull('done_at').update({ run_after: t.db.raw('NOW()') });
      await queue.work(5);
    };
    const no = (await w.create()).body.data!.number;
    await w.quote(no, { advance: '1000' });
    await svc.captured(`${no}-1`, 'cf-adv', 100000);
    await post(t, `/admin/bulk-requests/${no}/paid-by-hand`, { token: w.ot, body: { version: 1, part: 'BALANCE', reference: 'nakad' } });
    const give = (amount: string) => post<BulkAdminView>(t, `/admin/bulk-requests/${no}/refund`, { token: w.ot, body: { amount, reason: 'पत्तल कम' } });
    assert.equal((await give('800')).status, 200);
    assert.deepEqual(await back(no), ['MANUAL 800.00 PENDING'], 'from the cash part first');
    assert.equal((await post(t, `/admin/bulk-requests/${no}/cancel`, { token: w.ot, body: { reason: 'शादी टल गई' } })).status, 200);
    assert.deepEqual(await back(no), ['MANUAL 800.00 PENDING', 'MANUAL 3000.00 PENDING', 'ONLINE 1000.00 PENDING']);
    const said = JSON.stringify(await t.db('notifications').where({ user_id: w.c.id, type: 'bulk.cancelled' }).select('body'));
    assert.match(said, /3000\.00 आपको सीधे/);
    assert.match(said, /1000\.00 उसी खाते में/);
    for (let i = 0; i < 6; i++) await work();
    assert.equal((await back(no))[2], 'ONLINE 1000.00 FAILED');
    assert.equal(asked.length, 5);
    assert.equal(new Set(asked).size, 1, 'always the same key');
    assert.match(asked[0]!, /^-1 cf-adv 100000 b\d+$/);
    let v = (await get<BulkView>(t, `/bulk-requests/${no}`, { token: w.ct })).body.data!;
    assert.deepEqual(v.refunds.map((x) => [x.method, x.status]), [['MANUAL', 'PENDING'], ['MANUAL', 'PENDING'], ['ONLINE', 'FAILED']]);
    const [h1, h2, on] = v.refunds.map((x) => x.id);
    const act = (id: number, what: string, token = w.ot, body: unknown = {}) => post<BulkAdminView>(t, `/admin/bulk-requests/${no}/refunds/${id}/${what}`, { token, body });
    assert.equal((await act(h1!, 'sent', w.st, { reference: 'UTR 1' })).status, 403, 'a supervisor gives no money back');
    assert.equal((await act(h1!, 'sent')).status, 400, 'the number is a must');
    assert.equal((await act(h1!, 'retry')).status, 409);
    assert.equal((await act(999_999, 'sent', w.ot, { reference: 'UTR 1' })).status, 404);
    refuse = false;
    assert.equal((await act(on!, 'retry')).status, 200);
    assert.equal((await act(on!, 'sent', w.ot, { reference: 'UTR 9' })).status, 409, 'it is going by itself');
    await work();
    assert.equal((await back(no))[2], 'ONLINE 1000.00 SENT');
    const two = await Promise.all([act(h1!, 'sent', w.ot, { reference: 'UTR 77' }), act(h1!, 'sent', w.ot, { reference: 'UTR 78' })]);
    assert.deepEqual(two.map((x) => x.status).sort(), [200, 409], 'written down once');
    assert.equal((await post(t, '/users/me/delete', { token: w.ct, body: {} })).status, 422, 'his money is still on the way');
    assert.equal(await svc.sweep(), 0);
    await t.db('bulk_refunds').update({ created_at: t.db.raw('NOW() - INTERVAL 25 HOUR') });
    assert.equal(await svc.sweep(), 1);
    assert.equal(await svc.sweep(), 0, 'once');
    await act(h2!, 'sent', w.ot, { reference: 'UTR 79' });
    v = (await get<BulkView>(t, `/bulk-requests/${no}`, { token: w.ct })).body.data!;
    assert.deepEqual(v.refunds.map((x) => x.status), ['SENT', 'SENT', 'SENT']);
    assert.equal(v.refunds.reduce((n, x) => n + Number(x.amount), 0), 4800, 'all of it');
    assert.equal(await bal(w.c.id), '0.00');
  });

  test('BULK-13 paid from the wallet → back to the wallet at once; an older wallet refund counts', async () => {
    const w = await world();
    await t.db('wallets').where({ user_id: w.c.id }).update({ balance: '5000.00' });
    const no = (await w.create()).body.data!.number;
    await w.quote(no);
    await post(t, `/bulk-requests/${no}/pay`, { token: w.ct, body: { method: 'WALLET', version: 1, part: 'ADVANCE' } });
    await t.db('bulk_requests').where({ bulk_number: no }).update({ refunded_amount: '100.00' }); // given back before the table existed
    assert.equal((await post(t, `/admin/bulk-requests/${no}/cancel`, { token: w.ot, body: { reason: 'शादी टल गई' } })).status, 200);
    assert.deepEqual(await back(no), ['WALLET 4700.00 SENT']);
    assert.equal(await bal(w.c.id), '4900.00');
    assert.deepEqual((await get<BulkView>(t, `/bulk-requests/${no}`, { token: w.ct })).body.data!.refunds.map((x) => x.amount), ['100.00', '4700.00']);
  });
});
