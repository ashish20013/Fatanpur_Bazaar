import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import type { Request, Response } from 'express';
import { edgeMiddleware } from '../../src/common/edge';
import { globalThrottle, signedUser } from '../../src/common/throttle';

const SECRET = 'unit-secret';
const b = (o: unknown): string => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = (sub: unknown, exp = Math.floor(Date.now() / 1000) + 900, secret = SECRET): string => {
  const head = `${b({ alg: 'HS256', typ: 'JWT' })}.${b({ sub, exp })}`;
  return `Bearer ${head}.${createHmac('sha256', secret).update(head).digest('base64url')}`;
};

describe('global throttle (P12a)', () => {
  const run = (t: ReturnType<typeof globalThrottle>, ip: string, authorization?: string, headers: Record<string, string> = {}): number => {
    const req = { headers: { ...headers, ...(authorization ? { authorization } : {}) }, ip } as unknown as Request;
    let status = 200;
    const res = { setHeader: () => undefined, status: (s: number) => ((status = s), res), json: () => res } as unknown as Response;
    edgeMiddleware('edge')(req, res, () => undefined);
    t(req, res, () => undefined);
    return status;
  };
  const times = (n: number, f: () => number): number => Array.from({ length: n }, f).filter((s) => s === 200).length;

  test('only our own unexpired signature names a user', () => {
    assert.equal(signedUser(token(7), SECRET), '7');
    for (const bad of [undefined, '', 'Bearer x', 'Bearer a.b.c', token(7, 1), token(7, undefined, 'other'), `${token(7)}.z`, token(''), `Bearer ${b({ alg: 'none' })}.${b({ sub: 7, exp: 9e9 })}.`]) assert.equal(signedUser(bad, SECRET), null, String(bad).slice(0, 20));
  });
  test('people behind one address do not use up each other’s count; one address still has a ceiling', () => {
    const t = globalThrottle(SECRET, { user: 5, guest: 10, address: 40 });
    for (const u of [1, 2, 3]) assert.equal(times(9, () => run(t, '10.0.0.1', token(u))), 5, `user ${u}`);
    assert.equal(run(t, '10.0.0.2', token(1)), 429, 'another address does not give him a new count');
    assert.equal(times(20, () => run(t, '10.0.0.1')), 10, 'guests');
    assert.equal(times(9, () => run(t, '10.0.0.1', token(4))), 0, 'the address is full');
    assert.equal(run(t, '10.0.0.3'), 200);
  });
  test('a forged token counts as a guest; the website’s own rebuilds are free; its header needs the secret', () => {
    const t = globalThrottle(SECRET, { user: 100, guest: 3, address: 100 });
    assert.equal(times(8, () => run(t, '10.0.1.1', token(9, undefined, 'forged'))), 3);
    assert.equal(times(8, () => run(t, '10.0.1.1', undefined, { 'x-fb-edge': 'edge' })), 8);
    assert.equal(run(t, '10.0.1.1', undefined, { 'x-fb-edge': 'wrong', 'x-fb-client-ip': '10.9.9.9' }), 429);
    assert.equal(run(t, '10.0.1.1', undefined, { 'x-fb-edge': 'edge', 'x-fb-client-ip': '10.9.9.9' }), 200);
  });
});
