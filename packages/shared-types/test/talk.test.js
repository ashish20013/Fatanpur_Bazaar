const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveTalk, mayStart, talkOpenPath, TALK_SERVICES, TALK_SPEC } = require('../dist');
const rule = (service, scope, refKey, x) => ({ service, scope, refKey, chat: null, call: null, watch: null, handlerId: null, ...x });

test('without rules: rider and worker talk to the customer, a shop does not', () => {
  assert.deepEqual(resolveTalk([], 'ORDER_RIDER', ['1'], '9'), { chat: 'BOTH', call: 'BOTH', watch: 'STUCK', handlerId: null });
  assert.equal(resolveTalk([], 'ORDER_SHOP', ['1'], '9').chat, 'OFF');
  assert.ok(TALK_SERVICES.every((s) => TALK_SPEC[s].hi && TALK_SPEC[s].en));
});
test('the person comes before the category, the category before the whole service', () => {
  const r = [rule('WORK', 'ALL', '', { chat: 'OFF', call: 'OFF', handlerId: 5 }), rule('WORK', 'CATEGORY', '3', { chat: 'CUSTOMER' }), rule('WORK', 'LISTING', '9', { call: 'BOTH', watch: 'ALWAYS' })];
  assert.deepEqual(resolveTalk(r, 'WORK', ['3'], '9'), { chat: 'CUSTOMER', call: 'BOTH', watch: 'ALWAYS', handlerId: 5 });
  assert.deepEqual(resolveTalk(r, 'WORK', ['4'], '8'), { chat: 'OFF', call: 'OFF', watch: 'STUCK', handlerId: 5 });
});
test('an order of two categories: what one of them allows holds for the order', () => {
  const r = [rule('ORDER_RIDER', 'CATEGORY', '1', { chat: 'OFF', call: 'OFF' })];
  assert.equal(resolveTalk(r, 'ORDER_RIDER', ['1'], null).chat, 'OFF');
  assert.equal(resolveTalk(r, 'ORDER_RIDER', ['1', '2'], null).chat, 'BOTH');
  r.push(rule('ORDER_RIDER', 'CATEGORY', '2', { chat: 'PARTNER', call: 'OFF' }));
  assert.deepEqual([resolveTalk(r, 'ORDER_RIDER', ['1', '2'], null).chat, resolveTalk(r, 'ORDER_RIDER', ['1', '2'], null).call], ['PARTNER', 'OFF']);
});
test('no rule opens a doctor’s phone or lets others read what a patient writes', () => {
  const r = [rule('DOCTOR', 'ALL', '', { call: 'BOTH', watch: 'ALWAYS' })];
  assert.deepEqual([resolveTalk(r, 'DOCTOR', [], '1').call, resolveTalk(r, 'DOCTOR', [], '1').watch], ['OFF', 'STUCK']);
});
test('who may begin, and where the button goes', () => {
  assert.deepEqual(['BOTH', 'CUSTOMER', 'PARTNER', 'OFF'].map((b) => mayStart(b, 'CUSTOMER')), [true, true, false, false]);
  assert.deepEqual([talkOpenPath('order', 'A'), talkOpenPath('shop', 'A.7'), talkOpenPath('ride', 'R')], ['/chats/order/A/rider', '/chats/shop/A.7', '/chats/ride/R']);
});
