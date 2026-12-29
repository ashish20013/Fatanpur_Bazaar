const { test } = require('node:test');
const assert = require('node:assert/strict');
const { plainCode } = require('../dist');

test('codes become words; names, numbers and short marks stay', () => {
  assert.equal(plainCode('REFUND_PENDING'), 'Refund pending');
  assert.equal(plainCode('ACTIVE'), 'Active');
  for (const s of ['COD', 'UPI', 'AUTO', 'राम', 'FB-20261229-0001', 'Main admin', '62m']) assert.equal(plainCode(s) === s, s !== 'AUTO');
});
