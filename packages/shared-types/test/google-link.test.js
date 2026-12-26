const test = require('node:test');
const assert = require('node:assert/strict');
const { googleMapsUrl, pointInMapsUrl, cheapestPack, inOtherVillage } = require('../dist');

const at = (s) => {
  const g = googleMapsUrl(s);
  return g && !g.short ? pointInMapsUrl(g.url) : g ? 'SHORT' : null;
};

test('Google Maps links: the pin wins over the middle of the map', () => {
  assert.deepEqual(at('https://www.google.com/maps/place/Dukan/@25.70,81.90,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d25.7421234!4d81.9545678!16s'), { lat: 25.7421234, lng: 81.9545678 });
  assert.deepEqual(at('https://www.google.com/maps?q=25.7421234,81.9545678'), { lat: 25.7421234, lng: 81.9545678 });
  assert.deepEqual(at('https://www.google.com/maps/search/?api=1&query=25.74%2C81.95'), { lat: 25.74, lng: 81.95 });
  assert.deepEqual(at('https://www.google.com/maps/search/25.742,+81.954?entry=tts'), { lat: 25.742, lng: 81.954 });
  assert.deepEqual(at('https://maps.google.com/?q=loc:25.742,81.954'), { lat: 25.742, lng: 81.954 });
  assert.deepEqual(at('https://www.google.co.in/maps/@25.742,81.954,18z'), { lat: 25.742, lng: 81.954 });
  assert.equal(at('मेरा घर https://maps.app.goo.gl/AbCd123'), 'SHORT');
  assert.equal(at('https://www.google.com/maps/place/Raniganj'), null);
});
test('every other link is refused', () => {
  for (const s of ['', 'ghar', '25.7,81.9', 'http://www.google.com/maps?q=25.7,81.9', 'https://google.com.evil.in/maps?q=25.7,81.9', 'https://evil.in/maps?q=25.7,81.9', 'https://www.google.com/search?q=25.7,81.9', 'https://goo.gl/abc', 'https://a:b@www.google.com/maps?q=25.7,81.9', 'https://www.google.com:8443/maps?q=25.7,81.9', 'https://mappls.com/x', 'https://maps.apple.com/?ll=25.7,81.9']) assert.equal(at(s), null, s);
});
test('cheapest pack in stock', () => {
  const p = (price, inStock = true) => ({ price, inStock });
  assert.equal(cheapestPack([p('25.00'), p('9.00'), p('115.00')]), 1);
  assert.equal(cheapestPack([p('25.00'), p('9.00', false)]), 0);
  assert.equal(cheapestPack([p('25.00', false)]), 0);
});
test('phone in another village than the one chosen', () => {
  const v = { lat: 25.742, lng: 81.954 };
  assert.equal(inOtherVillage({ lat: 25.75, lng: 81.96 }, v), false);
  assert.equal(inOtherVillage({ lat: 25.80, lng: 81.954 }, v), true);
  assert.equal(inOtherVillage({ lat: 26.8, lng: 80.9 }, null), false);
});
