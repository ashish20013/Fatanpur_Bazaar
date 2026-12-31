import { type TestApp, createTestApp } from '../helpers/app';
import { createCustomer, createStaff, issueToken } from '../helpers/fixtures';
import { allRoutes } from '../helpers/routes';

/**
 * Run by hand against a COPY of a database full of real-looking work (never fb_test, never a server):
 *   DB_NAME=<copy> node dist-spec/test/tools/strangers.js
 * New people of every role, who own nothing, ask every route that names a thing for the things others own.
 * Prints each answer below 400 that is not in EXPECTED; those are read by hand.
 */
const NUMBERS: [string, string][] = [
  ['orders', 'order_number'], ['rides', 'ride_number'], ['deals', 'deal_number'], ['med_orders', 'med_number'], ['consultations', 'consult_number'], ['care_bookings', 'booking_no'],
];

async function main(): Promise<void> {
  if (!process.env.DB_NAME || !/strangers/.test(process.env.DB_NAME)) throw new Error('Give a copy whose name contains "strangers"');
  const t: TestApp = await createTestApp();
  const names: string[] = [];
  for (const [table, col] of NUMBERS) names.push(...((await t.db(table).orderBy('id', 'desc').limit(6).pluck(col)) as string[]).map(String));
  const ids = async (table: string): Promise<number[]> => ((await t.db(table).orderBy('id', 'desc').limit(4).pluck('id')) as number[]).map(Number);
  const numbers = new Set<number>([1, 2, 3]);
  for (const table of ['orders', 'rides', 'deals', 'med_orders', 'consultations', 'conversations', 'kyc_documents', 'addresses', 'ride_vehicles', 'work_ads', 'doctor_profiles', 'subscriptions', 'notifications', 'auth_sessions', 'prescriptions', 'product_offers', 'board_posts', 'delivery_assignments', 'service_bookings', 'med_trips', 'withdrawals', 'bulk_orders'])
    if (await t.db.schema.hasTable(table)) if (await t.db.schema.hasColumn(table, 'id')) for (const i of await ids(table)) numbers.add(i);

  const people: [string, string][] = [];
  for (const role of ['CUSTOMER', 'DELIVERY_BOY', 'SELLER', 'WORKER', 'DOCTOR'] as const) {
    const u = role === 'CUSTOMER' ? await createCustomer(t.db) : await createStaff(t.db, role as never);
    people.push([role, (await issueToken(t.app, u)).accessToken]);
  }
  const routes = allRoutes(t).filter((r) => !r.open && /:/.test(r.path) && !/^\w+ \/admin/.test(r.key));
  const seen = new Map<string, Set<string>>();
  let asked = 0;
  let limited = 0;
  let broken = 0;
  for (const r of routes)
    for (const [role, token] of people) {
      if (r.roles.length && !r.roles.includes(role)) continue;
      await t.db('rate_limits').delete();
      await t.cache.delPrefix('');
      for (const v of [...names, ...numbers].map(String)) {
        const url = r.path.replace(/:[A-Za-z]+(\([^)]*\))?/g, v);
        const ask = (): Promise<Response> => fetch(t.baseUrl + url, { method: r.method, headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: r.method === 'GET' ? undefined : JSON.stringify({ reason: 'यह मेरा नहीं है', otp: '0000', text: 'x', body: 'x' }) });
        let res = await ask();
        if (res.status === 429) {
          await t.db('rate_limits').delete();
          await t.cache.delPrefix('');
          res = await ask();
        }
        asked++;
        if (res.status === 429) limited++;
        if (res.status >= 500) broken++;
        if (res.status < 400 || res.status >= 500) {
          const text = (await res.text()).slice(0, 110);
          const k = `${res.status} ${r.key}`;
          if (!seen.has(k)) seen.set(k, new Set());
          seen.get(k)!.add(`${role}: ${v} → ${text}`);
        } else await res.arrayBuffer();
      }
    }
  console.log(`routes ${routes.length} · asked ${asked} · limited ${limited} · server errors ${broken}`);
  for (const [k, who] of seen) console.log(`${k}\n    ${[...who].slice(0, 3).join('\n    ')}`);
  await t.close();
}

void main().then(() => process.exit(0));
