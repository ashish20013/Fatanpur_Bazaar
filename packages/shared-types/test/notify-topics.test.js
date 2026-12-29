const { test } = require('node:test');
const assert = require('node:assert/strict');
const { NOTIFY_TOPICS, notifyTopic, notifyWords, topicsFor } = require('../dist');

test('what somebody waits for can never be switched off', () => {
  for (const type of ['order.placed', 'order.delivered', 'pool.new', 'payment.refunded', 'chat.new', 'support.reply', 'ride.sos', 'delivery.assigned', 'security.refresh_reuse'])
    assert.equal(notifyTopic(type), null, type);
});
test('each role is shown its own choices, and every choice has words', () => {
  assert.deepEqual(topicsFor('CUSTOMER'), ['STOCK_BACK', 'REVIEW_ASK', 'REWARD']);
  assert.ok(topicsFor('SELLER').includes('REVIEW_NEW') && !topicsFor('SELLER').includes('SUMMARY'));
  assert.ok(topicsFor('ADMIN').includes('SUMMARY'));
  for (const k of NOTIFY_TOPICS) assert.ok(notifyWords.hi.topics[k] && notifyWords.en.topics[k]);
});
