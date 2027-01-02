const test = require('node:test');
const assert = require('node:assert/strict');
const { chatClock, chatDay, chatTime } = require('../dist/chat-time');

test('chat time: Indian time whatever the phone says, 12-hour clock, both languages', () => {
  assert.equal(chatTime('2026-12-24T14:22:00.000Z', 'hi'), '24 दिस॰ 2026, 7:52 PM');
  assert.equal(chatTime('2026-12-31T18:30:00.000Z', 'en'), '1 Jan 2027, 12:00 AM');
  assert.equal(chatTime('2026-06-01T06:35:00.000Z', 'en'), '1 Jun 2026, 12:05 PM');
  assert.equal(chatTime(null, 'hi'), '');
  assert.equal(chatTime('not a date', 'hi'), '');
});

test('day above the messages, time in the bubble — Indian days', () => {
  const now = Date.parse('2026-12-27T20:00:00.000Z'); // 28 Dec 1:30 AM in India
  assert.equal(chatDay('2026-12-27T18:31:00.000Z', 'hi', now), 'आज');
  assert.equal(chatDay('2026-12-27T18:29:00.000Z', 'hi', now), 'कल');
  assert.equal(chatDay('2026-12-24T14:22:00.000Z', 'en', now), '24 Dec 2026');
  assert.equal(chatClock('2026-12-24T14:22:00.000Z'), '7:52 PM');
});
