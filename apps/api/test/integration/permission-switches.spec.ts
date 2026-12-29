import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { ALL_PERMISSIONS, type Permission } from '@fb/shared-types';
import { apiRequest, createTestApp, type TestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createStaff, issueToken } from '../helpers/fixtures';
import { allRoutes, type Route } from '../helpers/routes';

/** Every tick the owner can set on "Permissions" is set through the panel's own request and must open exactly what it names. */
describe('permission switches', () => {
  let t: TestApp;
  before(async () => {
    t = await createTestApp();
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
  });
  after(async () => {
    await t.close();
  });

  test('each permission: off closes, on opens, off closes again — on the next request', async () => {
    const owner = (await issueToken(t.app, await createStaff(t.db, 'ADMIN'))).accessToken;
    const manager = await createStaff(t.db, 'ADMIN', { globalAdmin: false });
    const token = (await issueToken(t.app, manager)).accessToken;
    const routes = allRoutes(t).filter((r) => !r.roles.length || r.roles.includes('ADMIN'));

    const tick = async (on: Permission | null): Promise<void> => {
      const grants = ALL_PERMISSIONS.map((code) => ({ code, granted: code === on }));
      const res = await apiRequest(t.baseUrl, 'PUT', `/admin/staff/${manager.id}/permissions`, { token: owner, body: { grants } });
      assert.ok(res.status < 300, JSON.stringify(res.body));
      await t.db('rate_limits').delete();
    };
    const closed = async (r: Route): Promise<boolean> => (await apiRequest(t.baseUrl, r.method as 'GET', r.url.replace('/v1', ''), { token, body: r.method === 'GET' ? undefined : {} })).status === 403;

    // the ringing rules sit under settings but answer the owner alone
    const ownerOnly = (r: Route): boolean => r.path.startsWith('/v1/admin/alerts');
    const dead: string[] = [];
    const noRoute: string[] = [];
    for (const code of ALL_PERMISSIONS) {
      const mine = routes.filter((r) => r.perms.includes(code) && !ownerOnly(r)).sort((a, b) => a.perms.length - b.perms.length);
      if (!mine.length) {
        noRoute.push(code);
        continue;
      }
      const door = mine.find((r) => r.method === 'GET') ?? mine[0]!;
      await tick(null);
      if (!(await closed(door))) dead.push(`${code} open while off: ${door.key}`);
      await tick(code);
      if (await closed(door)) dead.push(`${code} closed while on: ${door.key}`);
      const other = routes.find((r) => r.method === 'GET' && r.perms.length === 1 && r.perms[0] !== code)!;
      if (!(await closed(other))) dead.push(`${code} also opens ${other.key}`);
      await tick(null);
      if (!(await closed(door))) dead.push(`${code} still open after off: ${door.key}`);
    }
    assert.deepEqual(dead, []);
    assert.deepEqual(noRoute, []);
  });
});
