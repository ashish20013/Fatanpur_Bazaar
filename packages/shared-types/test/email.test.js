const test = require('node:test');
const assert = require('node:assert/strict');
const { cleanEmail, emailKey, emailTypo, maskEmail } = require('../dist');

test('only a real address is taken, tidied', () => {
  assert.equal(cleanEmail('  Ram.Kumar@Gmail.com '), 'ram.kumar@gmail.com');
  assert.equal(cleanEmail('a_b-1@mail.co.in'), 'a_b-1@mail.co.in');
  for (const bad of ['', 'ram', 'ram@', '@gmail.com', 'ram@gmail', 'ram..k@gmail.com', '.ram@gmail.com', 'ram@-x.com', 'ram@gmail.com\nBcc: x@y.com', 'राम@gmail.com', `${'a'.repeat(200)}@gmail.com`]) assert.equal(cleanEmail(bad), null, bad);
});
test('a very long nonsense address is refused at once', () => {
  const t = Date.now();
  cleanEmail(`a@${'a-'.repeat(70)}`);
  assert.ok(Date.now() - t < 50);
});
test('one Gmail box is one key; other hosts keep their dots', () => {
  assert.equal(emailKey('ram.kumar+shop@gmail.com'), 'ramkumar@gmail.com');
  assert.equal(emailKey('ramkumar@googlemail.com'), 'ramkumar@gmail.com');
  assert.equal(emailKey('ram.kumar@yahoo.com'), 'ram.kumar@yahoo.com');
});
test('usual typing mistakes are offered right, good ones are left alone', () => {
  assert.equal(emailTypo('ram@gmial.com'), 'ram@gmail.com');
  assert.equal(emailTypo('ram@rediffmial.com'), 'ram@rediffmail.com');
  assert.equal(emailTypo('ram@gmail.com'), null);
  assert.equal(emailTypo('ram'), null);
});
test('logs never carry the whole address', () => {
  assert.equal(maskEmail('ramkumar@gmail.com'), 'ra•••@gmail.com');
  assert.equal(maskEmail(null), '');
});
