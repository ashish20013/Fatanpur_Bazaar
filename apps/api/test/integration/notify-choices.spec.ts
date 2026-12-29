import { after, before, beforeEach, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import type { NotifyChoice } from '@fb/shared-types';
import { NotificationService } from '../../src/modules/notifications/notification.service';
import { createTestApp, get, patch, type TestApp } from '../helpers/app';
import { resetDb } from '../helpers/db';
import { createCustomer, createStaff, issueToken } from '../helpers/fixtures';

/** C271 — a person decides which of the notices nobody waits for may sound on his phone. */
describe('notification choices', () => {
  let t: TestApp;
  const PATH = '/users/me/notification-choices';
  before(async () => {
    t = await createTestApp();
  });
  after(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetDb(t.db, t.cache, process.env.DB_NAME as string);
  });
  const pushes = async (): Promise<number> => Number((await t.db('jobs').where({ type: 'push.send' }).count({ n: '*' }))[0]!.n);

  test('switched off: no push, but the line stands in the list; an order always comes', async () => {
    const c = await createCustomer(t.db);
    const { accessToken: token } = await issueToken(t.app, c);
    const notify = t.app.get(NotificationService);
    const send = (type: string): Promise<number | null> => notify.send({ userId: c.id, type, title: 'x', body: 'y', channels: ['IN_APP', 'PUSH'] });

    assert.deepEqual((await get<NotifyChoice[]>(t, PATH, { token })).body.data!.map((r) => r.on), [true, true, true]);
    await send('stock.back');
    assert.equal(await pushes(), 1);

    const off = await patch<NotifyChoice[]>(t, PATH, { token, body: { topic: 'STOCK_BACK', on: false } });
    assert.equal(off.body.data!.find((r) => r.topic === 'STOCK_BACK')!.on, false);
    await patch(t, PATH, { token, body: { topic: 'STOCK_BACK', on: false } });
    await send('stock.back');
    assert.equal(await pushes(), 1);
    assert.equal((await get<unknown[]>(t, '/users/me/notifications', { token })).body.data!.length, 2);
    await send('order.placed');
    assert.equal(await pushes(), 2);

    await patch(t, PATH, { token, body: { topic: 'STOCK_BACK', on: true } });
    await send('stock.back');
    assert.equal(await pushes(), 3);
  });

  test('what must always come is not a choice, and staff see their own list', async () => {
    const { accessToken: token } = await issueToken(t.app, await createStaff(t.db, 'ADMIN'));
    assert.equal((await patch(t, PATH, { token, body: { topic: 'ORDERS', on: false } })).status, 400);
    assert.ok((await get<NotifyChoice[]>(t, PATH, { token })).body.data!.some((r) => r.topic === 'SUMMARY'));
    assert.equal((await get(t, PATH)).status, 401);
  });
});
