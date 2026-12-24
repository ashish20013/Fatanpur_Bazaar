import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { ModulesContainer } from '@nestjs/core';
import { type TestApp, createTestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCustomer, createStaff, issueToken } from '../helpers/fixtures';
import { ANY_PERMISSIONS, IS_PUBLIC, OPTIONAL_AUTH, PERMISSIONS, ROLES } from '../../src/common/decorators';

interface Route {
  key: string;
  method: string;
  url: string;
  open: 'PUBLIC' | 'OPTIONAL' | null;
  roles: string[];
  perms: string[];
}

/**
 * v2 P12a — every route the server really has, read from the running app, knocked on by people who should not get in.
 * A new endpoint without a lock fails here by itself; opening one to the public means adding it to OPEN below, on purpose.
 */
describe('security sweep (P12a)', () => {
  let t: TestApp;
  let routes: Route[] = [];
  let codes: Record<string, unknown>[] = [];
  before(async () => {
    t = await createTestApp();
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
    codes = await t.db('role_permissions').select('*');
    const seen = new Set<string>();
    for (const m of t.app.get(ModulesContainer).values())
      for (const c of m.controllers.values()) {
        const cls = c.metatype as unknown as { prototype: Record<string, unknown> };
        if (!cls?.prototype) continue;
        const bases = [Reflect.getMetadata(PATH_METADATA, cls) ?? ''].flat() as string[];
        for (const name of Object.getOwnPropertyNames(cls.prototype)) {
          const h = cls.prototype[name];
          if (typeof h !== 'function' || Reflect.getMetadata(METHOD_METADATA, h) === undefined) continue;
          const method = RequestMethod[Reflect.getMetadata(METHOD_METADATA, h) as number]!;
          const meta = <T>(k: string): T | undefined => Reflect.getMetadata(k, h) ?? Reflect.getMetadata(k, cls);
          for (const base of bases)
            for (const p of [Reflect.getMetadata(PATH_METADATA, h) ?? ''].flat() as string[]) {
              const path = `/${[base, p].map((x) => x.replace(/^\/|\/$/g, '')).filter(Boolean).join('/')}`;
              const key = `${method} ${path}`;
              if (seen.has(key)) continue;
              seen.add(key);
              routes.push({ key, method, url: `/v1${path.replace(/:[A-Za-z]+(\([^)]*\))?/g, '1').replace(/\*\w*/g, 'x')}`, open: meta(IS_PUBLIC) ? 'PUBLIC' : meta(OPTIONAL_AUTH) ? 'OPTIONAL' : null, roles: meta<string[]>(ROLES) ?? [], perms: [...(meta<string[]>(PERMISSIONS) ?? []), ...((Reflect.getMetadata(ANY_PERMISSIONS, h) as string[] | undefined) ?? [])] });
            }
        }
      }
    routes = routes.sort((a, b) => a.key.localeCompare(b.key));
  });
  after(async () => {
    // resetDb keeps this table: the next test file needs it as it was
    await t.db('role_permissions').delete();
    if (codes.length) await t.db('role_permissions').insert(codes);
    await t.close();
  });
  const knock = async (r: Route, token?: string): Promise<number> =>
    (await fetch(t.baseUrl + r.url, { method: r.method, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: r.method === 'GET' ? undefined : '{}' })).status;

  /** Open on purpose. Anything else without a login is a mistake. */
  const OPEN = `DELETE /cart|DELETE /cart/items/:id|GET /cart|GET /catalog/areas|GET /catalog/areas/:slug|GET /catalog/categories|GET /catalog/categories/:slug|GET /catalog/home|GET /catalog/products|GET /catalog/products/:id/reviews|GET /catalog/products/:id/reviews/summary|GET /catalog/products/:id/variants|GET /catalog/products/:slug|GET /catalog/search|GET /catalog/search/suggest|GET /catalog/services|GET /catalog/services/:slug/slots|GET /catalog/shops|GET /catalog/shops/:slug|GET /catalog/sitemap|GET /content/blog|GET /content/blog/:slug|GET /content/faqs|GET /content/i18n|GET /content/pages/:slug|GET /content/settings|GET /content/sitemap|GET /content/testimonials|GET /doctors|GET /doctors/:id|GET /doctors/:id/slots|GET /health|GET /khata-band|GET /listings|GET /listings/:slug|GET /notifications/vapid-public-key|GET /payments/methods|GET /plans|GET /rates|GET /rates/:slug|GET /rides/options|GET /service-area|GET /service-area/villages|GET /version|PATCH /cart/items/:id|POST /_client-error|POST /auth/otp/send|POST /auth/otp/verify|POST /auth/refresh|POST /cart/items|POST /cart/items/bulk|POST /catalog/product-request|POST /catalog/products/:id/notify|POST /content/contact|POST /referrals/open|POST /rides/quote|POST /service-area/check|POST /service-area/request|POST /shopping/parse|POST /webhooks/payment/:driver`.split('|');
  /** Staff pages the service itself narrows: the owner only (texts, activity), or every staff member (a ride emergency). */
  const NO_CODE = ['DELETE /admin/texts/:key/:lang', 'GET /admin/activity-logs', 'GET /admin/ride-sos', 'GET /admin/texts', 'POST /admin/ride-sos/:id/handle', 'PUT /admin/texts/:key/:lang'];
  test('SWEEP-00 the list of open routes and of staff routes without a permission is exactly the agreed one', () => {
    assert.ok(routes.length >= 440, String(routes.length));
    assert.deepEqual(routes.filter((r) => r.open).map((r) => r.key).sort(), [...OPEN].sort());
    assert.deepEqual(routes.filter((r) => /^\w+ \/admin/.test(r.key) && !r.perms.length).map((r) => r.key).sort(), [...NO_CODE].sort());
    assert.deepEqual(routes.filter((r) => /^\w+ \/admin/.test(r.key) && !r.perms.length && !r.roles.length), []);
  });
  test('SWEEP-01 no login → 401 on everything that is not open', async () => {
    const bad: string[] = [];
    for (const r of routes.filter((x) => !x.open)) {
      const s = await knock(r);
      if (s !== 401) bad.push(`${r.key} ${s}`);
    }
    assert.deepEqual(bad, []);
  });
  test('SWEEP-02 the wrong role → 403 everywhere; the right role without the permission → 403', async () => {
    // an empty table falls back to the defaults on purpose, so each round leaves one code and skips what that code opens
    const only = async (code: string): Promise<void> => {
      await t.db('role_permissions').delete();
      await t.db('role_permissions').insert({ role: 'SUPERVISOR', permission_code: code });
      await t.cache.delPrefix('');
    };
    const people: [string, string][] = [];
    for (const role of ['CUSTOMER', 'DELIVERY_BOY', 'SELLER', 'WORKER', 'DOCTOR', 'SUPERVISOR'] as const) {
      const u = role === 'CUSTOMER' ? await createCustomer(t.db) : await createStaff(t.db, role as never);
      people.push([role, (await issueToken(t.app, u)).accessToken]);
    }
    const manager = await createStaff(t.db, 'ADMIN', { globalAdmin: false });
    people.push(['ADMIN', (await issueToken(t.app, manager)).accessToken]);
    const bad: string[] = [];
    let n = 0;
    for (const code of ['reports.view', 'villages.manage']) {
      await only(code);
      for (const [role, token] of people)
        for (const r of routes.filter((x) => !x.open && ((x.roles.length && !x.roles.includes(role)) || (x.perms.length && !(role === 'SUPERVISOR' && x.perms.includes(code))) || (role === 'ADMIN' && /texts|activity-logs/.test(x.key) && x.method === 'GET')))) {
          n++;
          const s = await knock(r, token);
          if (s !== 403) bad.push(`${role} ${r.key} ${s}`);
        }
    }
    assert.ok(n > 3000, String(n));
    assert.deepEqual(bad, []);
  });

  test('SWEEP-03 another customer with the real numbers in his hand: nothing opens and nothing changes', async () => {
    const a = await createCustomer(t.db);
    const b = await createCustomer(t.db);
    const tok = (await issueToken(t.app, b)).accessToken;
    await issueToken(t.app, a);
    const [addr] = await t.db('addresses').insert({ user_id: a.id, receiver_name: 'Ram', phone: a.phone, line1: 'Ward 4' });
    const no = 'FB-20260102-0009';
    const [oid] = await t.db('orders').insert({ order_number: no, customer_id: a.id, address_id: addr, order_type: 'SERVICE', status: 'CONFIRMED', items_total: '100.00', delivery_fee: '0.00', visiting_charge: '0.00', discount: '0.00', wallet_used: '0.00', grand_total: '100.00', payment_method: 'COD', payment_status: 'PENDING', ship_name: 'Ram', ship_phone: a.phone, ship_line1: 'Ward 4', requires_prescription: 0 });
    const [bk] = await t.db('service_bookings').insert({ order_id: oid, scheduled_date: '2030-01-01', slot_start: '10:00', slot_end: '11:00', visiting_charge: '0.00' });
    const [nid] = await t.db('notifications').insert({ user_id: a.id, type: 'x', title: 'x', body: 'x' });
    const sid = (await t.db('auth_sessions').where({ user_id: a.id }).first('id')).id as number;
    const call = async (method: string, path: string, body?: unknown): Promise<{ s: number; text: string }> => {
      const r = await fetch(`${t.baseUrl}/v1${path}`, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${tok}` }, body: body === undefined ? undefined : JSON.stringify(body) });
      return { s: r.status, text: await r.text() };
    };
    const before = JSON.stringify([await t.db('orders').where({ id: oid }).first('status', 'payment_status'), await t.db('addresses').where({ id: addr }).first('line1', 'deleted_at'), await t.db('service_bookings').where({ id: bk }).first('scheduled_date', 'reschedule_count')]);
    const bad: string[] = [];
    for (const [m, p, body] of [
      ['GET', `/orders/${no}`], ['GET', `/orders/${no}/bill`], ['GET', `/orders/${no}/track`], ['GET', `/orders/${no}/complaint`], ['GET', `/payments/upi-details/${no}`], ['GET', `/payments/upi-qr/${no}.png`],
      ['POST', `/orders/${no}/cancel`, { reason: 'x' }], ['POST', `/orders/${no}/reorder`, {}], ['POST', `/orders/${no}/review`, { targetType: 'ORDER', rating: 1 }],
      ['POST', `/payments/gateway/session/${no}`, {}], ['POST', `/payments/gateway/check/${no}`, {}], ['POST', `/chats/order/${no}/rider`, {}], ['GET', `/chats/order/${no}`],
      ['POST', `/services/bookings/${bk}/reschedule`, { date: '2030-01-02', start: '10:00' }], ['POST', `/services/bookings/${bk}/quote/decision`, { decision: 'APPROVE', approve: true, accept: true }],
      ['PUT', `/users/me/addresses/${addr}`, { receiverName: 'Chor', phone: b.phone.slice(2), line1: 'Kahin aur', villageId: 1, directions: 'mandir ke paas wali gali', landmark: 'mandir ke paas', lat: 25.742, lng: 81.954 }], ['DELETE', `/users/me/addresses/${addr}`],
    ] as [string, string, unknown?][]) {
      const r = await call(m, p, body);
      // online payment is off in the tests and says so before it looks at the order (loadForCustomer then checks whose it is)
      if (r.s === 422 && r.text.includes('PAYMENT_METHOD_UNAVAILABLE')) continue;
      if (r.s !== 404 && r.s !== 403) bad.push(`${m} ${p} ${r.s} ${r.text.slice(0, 160)}`);
      if (r.text.includes(a.phone) || r.text.includes('Ward 4')) bad.push(`LEAK ${m} ${p}`);
    }
    await call('PATCH', `/notifications/${nid}/read`);
    await call('DELETE', `/auth/sessions/${sid}`);
    assert.equal((await t.db('notifications').where({ id: nid }).first('is_read')).is_read, 0);
    assert.equal((await t.db('auth_sessions').where({ id: sid }).first('revoked_at')).revoked_at, null);
    assert.deepEqual(bad, []);
    assert.equal(JSON.stringify([await t.db('orders').where({ id: oid }).first('status', 'payment_status'), await t.db('addresses').where({ id: addr }).first('line1', 'deleted_at'), await t.db('service_bookings').where({ id: bk }).first('scheduled_date', 'reschedule_count')]), before);
  });
});
