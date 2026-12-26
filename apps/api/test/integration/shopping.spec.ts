import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { BulkAddResult, CartView, ListParse } from '@fb/shared-types';
import { get, post, type TestApp, createTestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCategory, createCustomer, createProduct, issueToken, setSetting } from '../helpers/fixtures';

/** v2 P11b (C167, A45) — reading a list changes nothing; the bulk add puts in exactly what was sent. */
describe('shopping from a list (P11b)', () => {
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
  const on = (): Promise<void> => setSetting(t.db, () => t.cache.delPrefix(''), 'feature_list_shopping_enabled', '1');
  const parse = (text: string) => post<ListParse>(t, '/shopping/parse', { body: { text } });
  async function goods() {
    const cat = await createCategory(t.db, { vertical: 'GROCERY' });
    const mk = async (name: string, nameHi: string, unit: string, unitValue: string, o: Record<string, unknown> = {}): Promise<number> => {
      const p = await createProduct(t.db, cat.id, { name, price: '40.00', stockQty: 20 });
      await t.db('products').where({ id: p.id }).update({ name_hi: nameHi, unit, unit_value: unitValue, search_text: name.toLowerCase(), ...o });
      return p.id;
    };
    return { aloo: await mk('Aloo', 'आलू', 'kg', '1.000'), pyaz: await mk('Pyaz', 'प्याज़', 'kg', '1.000', { stock_qty: 0 }), sack: await mk('Chuna', 'चूना', 'kg', '40.000'), dawa: await mk('Azithral', 'एज़िथ्राल', 'strip', '1.000', { prescription_required: 1 }), off: await mk('Kudaal', 'कुदाल', 'piece', '1.000', { buy_enabled: 0 }) };
  }

  test('LIST-01 off → 404; read: exact pack, sold out is not picked, a sack for 2 kilo is asked, medicine / buying-off never', async () => {
    const g = await goods();
    assert.equal((await parse('2 kilo aloo')).status, 404);
    await on();
    const [vid] = await t.db('product_variants').insert({ product_id: g.aloo, label_hi: '5 किलो', label_en: '5 kg', unit: 'kg', unit_value: '5.000', price: '180.00', stock_qty: 9, is_active: 1 });
    const r = await parse('2 kilo aloo, paanch kilo aloo, ek kilo pyaz, 2 kilo chuna, azithral, kudaal, dragonfruit');
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const l = r.body.data!.lines;
    assert.deepEqual(l.map((x) => x.match), ['SURE', 'SURE', 'ASK', 'ASK', 'NONE', 'NONE', 'NONE']);
    assert.deepEqual([l[0]!.options[0]!.productId, l[0]!.options[0]!.quantity, l[0]!.options[0]!.price], [g.aloo, 2, '40.00']);
    assert.deepEqual([l[1]!.options[0]!.variantId, l[1]!.options[0]!.quantity, l[1]!.options[0]!.price], [vid, 1, '180.00'], 'the 5 kg pack, at its own price');
    assert.equal(l[2]!.options[0]!.inStock, false);
    assert.equal(l[3]!.options[0]!.approx, true);
    await new Promise((x) => setTimeout(x, 100));
    const logs = await t.db('search_logs').select('query', 'user_id');
    assert.deepEqual(logs.map((x) => [x.query, x.user_id]).sort(), [['azithral', null], ['dragonfruit', null], ['kudaal', null]], 'only what we did not have, without the person');
    assert.equal((await parse('x')).status, 400);
    assert.equal((await parse('a '.repeat(900))).status, 400);
    assert.equal((await post(t, '/shopping/parse', { body: { text: 'aloo', userId: 1 } })).status, 400, 'nothing extra accepted');
  });

  test('LIST-02 bulk add: same item twice is one line, the cart is never lowered, a bad item is named and the rest goes in', async () => {
    const g = await goods();
    const token = (await issueToken(t.app, await createCustomer(t.db))).accessToken;
    const add = (items: unknown[]) => post<BulkAddResult>(t, '/cart/items/bulk', { token, body: { items } });
    let r = await add([{ productId: g.aloo, quantity: 2 }, { productId: g.aloo, quantity: 1 }, { productId: 999999, quantity: 1 }]);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(r.body.data!.cart.items.map((i) => [i.productId, i.quantity]), [[g.aloo, 3]]);
    assert.equal(r.body.data!.failed.length, 1);
    assert.ok(r.body.data!.failed[0]!.reason && r.body.data!.failed[0]!.reasonEn);
    r = await add([{ productId: g.aloo, quantity: 1 }]);
    assert.equal(r.body.data!.cart.items[0]!.quantity, 3);
    assert.equal((await add([])).status, 400);
    assert.equal((await add(Array.from({ length: 41 }, () => ({ productId: g.aloo, quantity: 1 })))).status, 400);
    assert.equal((await add([{ productId: g.aloo, quantity: 1, price: '1.00' }])).status, 400, 'a price from the client is refused');
    assert.equal((await post(t, '/cart/items/bulk', { body: { items: [{ productId: g.aloo, quantity: 1 }] } })).status, 401, 'nobody’s cart');
    assert.equal((await get<CartView>(t, '/cart', { token })).body.data!.items.length, 1);
  });
});
