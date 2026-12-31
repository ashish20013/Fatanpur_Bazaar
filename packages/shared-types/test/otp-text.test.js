const test = require('node:test');
const assert = require('node:assert/strict');
const { otpIn, copiedOtp } = require('../dist');

test('the code is found in a message, a phone number or a price is not', () => {
  assert.equal(otpIn('123456 is your OTP. Valid for 5 minutes.'), '123456');
  assert.equal(otpIn('Your code is 004271. Help: 18001234567'), '004271');
  assert.equal(otpIn('<#> आपका OTP: 880011\nFA+9qCX9VSu'), '880011');
  assert.equal(otpIn('Call 6000000001 for Rs 12345'), null);
});
test('from the clipboard only a bare code is taken', () => {
  assert.equal(copiedOtp(' 123456 '), '123456');
  assert.equal(copiedOtp('123-456'), '123456');
  assert.equal(copiedOtp('my pin is 123456'), null);
  assert.equal(copiedOtp('230301 Raniganj'), null);
  assert.equal(copiedOtp('1234567'), null);
});
