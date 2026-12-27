const test = require('node:test');
const assert = require('node:assert/strict');
const { sayWhen, sayTime } = require('../dist');
test('dates and times in plain words', () => {
  assert.equal(sayWhen('2026-12-28', '17:15', 'hi'), '28 दिसंबर · शाम 5:15');
  assert.equal(sayWhen('2027-01-02', '09:00', 'en'), '2 Jan · 9:00 am');
  assert.deepEqual(['00:05', '12:00', '15:30', '21:45'].map((x) => sayTime(x, 'hi')), ['रात 12:05', 'दोपहर 12:00', 'दोपहर 3:30', 'रात 9:45']);
});
