const test = require('node:test');
const assert = require('node:assert/strict');
const { paperNumberError: bad, kycNumberError: kyc } = require('../dist');
test('full paper numbers; Aadhaar only its last 4', () => {
  assert.equal(bad('LICENCE', 'up72 20180012345'), null);
  assert.ok(bad('LICENCE', '12345'));
  assert.equal(bad('PAN', 'abcde1234f'), null);
  assert.ok(bad('PAN', 'ABCDE12345'));
  assert.equal(bad('AADHAAR', '4321'), null);
  assert.ok(bad('AADHAAR', '1234 5678 4321'), 'the full number is never taken');
  assert.equal(bad('RC', 'UP 72 AB-1234', 'UP72AB1234'), null);
  assert.ok(bad('RC', 'UP72AB9999', 'UP72AB1234'));
  assert.ok(bad('INSURANCE', ''));
  assert.equal(bad('OTHER', ''), null);
  assert.equal(kyc('GST', '09ABCDE1234F1Z5'), null);
  assert.ok(kyc('PAN', '') && kyc('LICENCE', '') && kyc('AADHAAR', '123456789012'));
  assert.equal(kyc('SHOP_PHOTO', ''), null);
});
