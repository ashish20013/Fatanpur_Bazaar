// v2 P3a — A34 automatic best seller (pure).
const test = require('node:test');
const assert = require('node:assert/strict');
const { pickBestOffer } = require('../dist');
const o = (offerId, sellerId, pricePaise, stock, rating = 0, packMin = null) => ({ offerId, sellerId, pricePaise, stock, rating, packMin });

test('OFFER-01 only the default seller → it wins; no stock anywhere → null', () => {
  assert.equal(pickBestOffer([o(null, 1, 5000, 3)]).sellerId, 1);
  assert.equal(pickBestOffer([o(null, 1, 5000, 0), o(7, 2, 4000, 0)]), null);
});

test('OFFER-02 out-of-stock offers never compete, however cheap', () => {
  assert.equal(pickBestOffer([o(null, 1, 5000, 5), o(7, 2, 100, 0)]).sellerId, 1);
});

test('OFFER-03 equal stock/speed/rating → lower price wins (price weight)', () => {
  const best = pickBestOffer([o(null, 1, 5000, 20, 4, 10), o(7, 2, 4500, 20, 4, 10)]);
  assert.equal(best.offerId, 7);
});

test('OFFER-04 pinned seller wins while it has stock; falls back when it runs out', () => {
  const offers = [o(null, 1, 5000, 20), o(7, 2, 4500, 20)];
  assert.equal(pickBestOffer(offers, undefined, 1).sellerId, 1);
  assert.equal(pickBestOffer([o(null, 1, 5000, 0), o(7, 2, 4500, 20)], undefined, 1).sellerId, 2);
});

test('OFFER-05 exact tie → default seller, then lower offer id (stable)', () => {
  assert.equal(pickBestOffer([o(9, 3, 5000, 20), o(null, 1, 5000, 20)]).offerId, null);
  assert.equal(pickBestOffer([o(9, 3, 5000, 20), o(7, 2, 5000, 20)]).offerId, 7);
});

test('OFFER-06 weights come from the caller (price weight 0 → speed decides)', () => {
  const w = { stock: 0, speed: 1, price: 0, rating: 0 };
  assert.equal(pickBestOffer([o(null, 1, 1000, 20, 0, 30), o(7, 2, 9000, 20, 0, 5)], w).offerId, 7);
});
