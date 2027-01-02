import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { medianGap, rankShelf } from '../../src/domain/shelf';

const base = { today: 1000, together: new Map(), seasonal: new Set<number>(), limit: 12 };
const ids = (b: [number, number[]][], extra: Partial<Parameters<typeof rankShelf>[0]> = {}) => rankShelf({ ...base, bought: new Map(b), ...extra }).map((x) => `${x.id}:${x.reason}`);

describe('A44 smart shelf', () => {
  test('rhythm: median of the gaps, same day counted once', () => {
    assert.equal(medianGap([10]), null);
    assert.equal(medianGap([10, 10]), null);
    assert.equal(medianGap([10, 17, 24, 60]), 7);
  });
  test('due again first, bought just now never, bought once long ago after that', () => {
    assert.deepEqual(ids([[1, [979, 986, 993]], [2, [986, 993, 999]], [3, [900]], [4, [997]]]), ['1:DUE', '3:OFTEN']);
  });
  test('together: only goods he has not bought; a just-bought one never comes back through another door', () => {
    const together = new Map([[1, [{ id: 9, customers: 5 }, { id: 4, customers: 9 }]]]);
    assert.deepEqual(ids([[1, [979, 986, 993]], [4, [999]]], { together, seasonal: new Set([4, 7]) }), ['1:DUE', '7:SEASON', '9:WITH']);
  });
  test('no history → only the season; nothing at all → empty; limit kept', () => {
    assert.deepEqual(ids([], { seasonal: new Set([7]) }), ['7:SEASON']);
    assert.deepEqual(ids([]), []);
    assert.equal(ids([[1, [900]], [2, [901]], [3, [902]]], { limit: 2 }).length, 2);
  });
});
