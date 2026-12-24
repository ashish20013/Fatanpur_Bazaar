const { test } = require('node:test');
const assert = require('node:assert/strict');
const { askYesNo, checkoutStep, hearYesNo, paySentence, spokenMoney } = require('../dist');

test('hearYesNo: a clear yes', () => {
  for (const s of ['हाँ', 'हां', 'हाँ जी', 'जी हाँ', 'हाँ ऑर्डर कर दो', 'haan', 'Haan ji', 'YES', 'ok', 'theek hai', 'ठीक है', 'हाँ हाँ', 'yes please', 'हाँ।']) assert.equal(hearYesNo(s), 'YES', s);
});
test('hearYesNo: any refusal wins, also our own question heard back', () => {
  for (const s of ['नहीं', 'नही जी', 'हाँ नहीं', 'nahi', 'haan mat karo', 'no', 'रुको', 'रद्द कर दो', 'ऑर्डर करना हो तो हाँ बोलें, रोकना हो तो नहीं बोलें', "don't"]) assert.equal(hearYesNo(s), 'NO', s);
});
test('hearYesNo: talk, silence and look-alikes are not an answer', () => {
  for (const s of ['', '   ', 'आलू', 'हाँ मैं कल बाज़ार गया था', 'ok google', 'हाथ', 'chai', '123', 'यहाँ', 'कहाँ', 'पक्का', 'order', 'हाँ वो टीवी बंदूक']) assert.equal(hearYesNo(s), null, s);
});
test('spokenMoney', () => {
  assert.equal(spokenMoney('245.00', 'hi'), '245 रुपये');
  assert.equal(spokenMoney('245.50', 'hi'), '245 रुपये 50 पैसे');
  assert.equal(spokenMoney('1.00', 'en'), '1 rupee');
  assert.equal(spokenMoney('0.10', 'en'), '0 rupees 10 paise');
});
const io = (heard, o = {}) => {
  const said = [];
  let n = 0;
  return { said, listens: () => n, speak: async (s) => (said.push(s), o.voice ?? 'DONE'), listen: async () => { n++; const h = heard.shift(); if (h && h.throw) throw h.throw; o.onListen?.(); return h ?? ''; }, gone: () => Boolean(o.gone?.()) };
};
const say = { ask: 'A', again: 'B' };
test('askYesNo: yes, no, asked again once, then gives up', async () => {
  assert.equal(await askYesNo(io(['हाँ']), say), 'YES');
  assert.equal(await askYesNo(io(['नहीं']), say), 'NO');
  const second = io([{ throw: 'NOTHING' }, 'haan']);
  assert.equal(await askYesNo(second, say), 'YES');
  assert.deepEqual(second.said, ['A', 'B']);
  const never = io(['आलू', 'आलू', 'हाँ']);
  assert.equal(await askYesNo(never, say), 'UNSURE');
  assert.equal(never.listens(), 2);
});
test('askYesNo: no voice → never listens; mic refused; screen left while listening → never a yes', async () => {
  const mute = io(['हाँ'], { voice: 'NONE' });
  assert.equal(await askYesNo(mute, say), 'NO_VOICE');
  assert.equal(mute.listens(), 0);
  assert.equal(await askYesNo(io([{ throw: 'DENIED' }]), say), 'DENIED');
  const cut = io(['हाँ'], { voice: 'STOPPED' });
  assert.equal(await askYesNo(cut, say), 'GONE');
  assert.equal(cut.listens(), 0);
  let gone = false;
  assert.equal(await askYesNo(io(['हाँ'], { gone: () => gone, onListen: () => (gone = true) }), say), 'GONE');
});
test('checkoutStep: the first thing that is missing', () => {
  const all = { hasAddress: true, serviceable: true, hereOk: true, quoted: true, rxMissing: false, cod: true };
  assert.equal(checkoutStep({ ...all, hasAddress: false, quoted: false }), 'ADDRESS');
  assert.equal(checkoutStep({ ...all, serviceable: false, quoted: false }), 'AREA');
  assert.equal(checkoutStep({ ...all, quoted: false }), 'WAIT');
  assert.equal(checkoutStep({ ...all, hereOk: false }), 'HERE');
  assert.equal(checkoutStep({ ...all, rxMissing: true }), 'PRESCRIPTION');
  assert.equal(checkoutStep(all), 'READY');
  assert.equal(checkoutStep({ ...all, cod: false }), 'READY_ONLINE');
});
test('paySentence: wallet money is always said', () => {
  const w = { payCashAll: (c) => `C ${c}`, payBoth: (a, c) => `B ${a} ${c}`, payWallet: (a) => `W ${a}` };
  assert.equal(paySentence({ grandTotal: '75.00', walletUsed: '0.00' }, 'en', w), 'C 75 rupees');
  assert.equal(paySentence({ grandTotal: '25.00', walletUsed: '50.00' }, 'en', w), 'B 50 rupees 25 rupees');
  assert.equal(paySentence({ grandTotal: '0.00', walletUsed: '75.00' }, 'en', w), 'W 75 rupees');
});
