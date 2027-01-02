import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { advanceOf, estimate, payRef, quoteTotal, readPayRef } from '../../src/domain/bulk';

describe('bulk order money (A47)', () => {
  test('estimate: integer paise, goods we do not carry count as nothing', () => {
    assert.equal(estimate([{ quantity: 3, price: '0.10' }, { quantity: 1000, price: '25.35' }, { quantity: 5, price: null }]), 2_535_030);
    assert.equal(estimate([]), 0);
  });
  test('quoteTotal: goods + delivery − discount; never empty, zero, negative or too large for the column', () => {
    const l = [{ quantity: 10, price: '99.99' }];
    assert.deepEqual(quoteTotal(l, '50', '0.90'), { ok: true, total: 104_900 });
    assert.deepEqual(quoteTotal([], '50', '0'), { ok: false, why: 'NO_LINES' });
    assert.deepEqual(quoteTotal(l, '0', '1000'), { ok: false, why: 'DISCOUNT_TOO_BIG' });
    assert.deepEqual(quoteTotal(l, '0.10', '1000'), { ok: false, why: 'ZERO' });
    assert.deepEqual(quoteTotal([{ quantity: 1, price: '0' }], '0', '0'), { ok: false, why: 'ZERO' });
    assert.deepEqual(quoteTotal([{ quantity: 100_000, price: '9999999.99' }], '0', '0'), { ok: false, why: 'TOO_BIG' });
  });
  test('payment reference carries the price list it pays for', () => {
    assert.deepEqual(readPayRef(payRef('BK-20261224-0003', 2)), { no: 'BK-20261224-0003', version: 2, part: 'ADVANCE' });
    assert.deepEqual(readPayRef(payRef('BK-20261224-0003', 2, 'BALANCE')), { no: 'BK-20261224-0003', version: 2, part: 'BALANCE' });
    for (const bad of ['BK-20261224-0003', 'BK-20261224-0003-', 'RD-20261224-0003-1', 'BK-20261224-0003-2x', 'BK-20261224-0003-2BB', 'BK-20261224-0003-B', '']) assert.equal(readPayRef(bad), null, bad);
  });
  test('advance: whole rupees up, at least ₹1, never above the price', () => {
    assert.equal(advanceOf(480_000, 30), 144_000);
    assert.equal(advanceOf(99_999, 30), 30_000);
    assert.equal(advanceOf(150, 1), 100);
    assert.equal(advanceOf(50, 30), 50);
    assert.equal(advanceOf(99_999, 100), 99_999);
  });
});
