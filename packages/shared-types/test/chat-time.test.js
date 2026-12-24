const test = require('node:test');
const assert = require('node:assert/strict');
const { chatTime } = require('../dist/chat-time');

test('chat time: Indian time whatever the phone says, 12-hour clock, both languages', () => {
  assert.equal(chatTime('2026-12-24T14:22:00.000Z', 'hi'), '24 दिस॰ 2026, 7:52 PM');
  assert.equal(chatTime('2026-12-31T18:30:00.000Z', 'en'), '1 Jan 2027, 12:00 AM');
  assert.equal(chatTime('2026-06-01T06:35:00.000Z', 'en'), '1 Jun 2026, 12:05 PM');
  assert.equal(chatTime(null, 'hi'), '');
  assert.equal(chatTime('not a date', 'hi'), '');
});
