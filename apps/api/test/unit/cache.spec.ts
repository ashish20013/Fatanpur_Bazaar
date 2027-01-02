import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { LruCacheProvider } from '../../src/common/cache/cache.provider';

const later = <T>(v: T, ms = 10): Promise<T> => new Promise((r) => setTimeout(() => r(v), ms));

describe('cache', () => {
  test('fifty people asking at once cost one read', async () => {
    const c = new LruCacheProvider();
    let reads = 0;
    const answers = await Promise.all(Array.from({ length: 50 }, () => c.wrap('catalog:home', 1000, () => (reads++, later('home')))));
    assert.equal(reads, 1);
    assert.ok(answers.every((a) => a === 'home'));
  });

  test('a change made while the old value is being read is not covered up by it', async () => {
    const c = new LruCacheProvider();
    const old = c.wrap('auth:user:7', 30_000, () => later('ACTIVE', 30));
    c.delPrefix('auth:user:');
    assert.equal(await c.wrap('auth:user:7', 30_000, () => later('DISABLED', 1)), 'DISABLED');
    await old;
    assert.equal(c.get('auth:user:7'), 'DISABLED');
  });

  test('database down: public pages get the last good copy, rights never do', async () => {
    const c = new LruCacheProvider();
    const down = (): Promise<string> => Promise.reject(new Error('connection lost'));
    for (const key of ['catalog:home:hi', 'perms:7:ADMIN:x']) await c.wrap(key, 1, () => later('before'));
    await later(null, 5);
    assert.equal(await c.wrap('catalog:home:hi', 1, down), 'before');
    await assert.rejects(c.wrap('perms:7:ADMIN:x', 1, down));
    await assert.rejects(c.wrap('catalog:never-read', 1, down));
  });
});
