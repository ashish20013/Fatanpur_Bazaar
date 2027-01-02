const { test } = require('node:test');
const assert = require('node:assert/strict');
const { joinRows } = require('../dist');
const L = (text, x, y, h = 20) => ({ text, x, y, h });

test('goods left, amount right → one line, whatever order the reader gives', () => {
  assert.equal(joinRows([L('2 किलो', 200, 12), L('आलू', 10, 10), L('प्याज', 10, 50), L('1 किलो', 200, 47)]), 'आलू 2 किलो\nप्याज 1 किलो');
});
test('close lines stay apart; a slightly slanted row stays together', () => {
  assert.equal(joinRows([L('aloo', 0, 0), L('pyaz', 0, 22), L('namak', 0, 44)]), 'aloo\npyaz\nnamak');
  assert.equal(joinRows([L('चीनी', 0, 0), L('5', 100, 4), L('किलो', 150, 8)]), 'चीनी 5 किलो');
});
test('the list’s own numbering and bullets go, an amount in front stays', () => {
  assert.equal(joinRows([L('1. आलू 2 किलो', 0, 0), L('२) नमक', 0, 30), L('• tel', 0, 60), L('2 kilo aata', 0, 90), L('10 अंडे', 0, 120)]), 'आलू 2 किलो\nनमक\ntel\n2 kilo aata\n10 अंडे');
  assert.equal(joinRows([L('1.5 किलो आलू', 0, 0)]), '1.5 किलो आलू');
});
test('noise, prices alone, empty and huge input', () => {
  assert.equal(joinRows([L('—', 0, 0), L('₹120', 0, 30), L('ा', 0, 60), L('  ', 0, 90)]), '');
  assert.equal(joinRows([]), '');
  const many = joinRows(Array.from({ length: 200 }, (_, i) => L(`saaman ${i}`, 0, i * 30)));
  assert.equal(many.split('\n').length, 40);
  assert.ok(joinRows(Array.from({ length: 40 }, (_, i) => L('x'.repeat(200), 0, i * 30))).length <= 1000);
});
