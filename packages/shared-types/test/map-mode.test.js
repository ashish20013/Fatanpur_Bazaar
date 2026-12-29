const { test } = require('node:test');
const assert = require('node:assert/strict');
const m = require('../dist/map-mode');

// 1 km east, then 1 km north, near the bazaar
const E1 = 0.009985;
const N1 = 0.008993;
const line = [[81.954, 25.742], [81.954 + E1, 25.742], [81.954 + E1, 25.742 + N1]];
const route = { kind: 'ROAD', by: 'GOOGLE', straightM: 1414, roadM: 2000, durationS: 400, line };
const near = (a, b, by) => assert.ok(Math.abs(a - b) <= by, `${a} ~ ${b}`);

test('what is left of the road from where he stands', () => {
  near(m.onRoad(line, { lat: 25.742, lng: 81.954 }).leftM, 2000, 10);
  const half = m.onRoad(line, { lat: 25.74203, lng: 81.954 + E1 / 2 });
  near(half.leftM, 1500, 10);
  near(half.offM, 3.3, 0.5);
  assert.equal(half.ahead.length, 3);
  near(m.onRoad(line, { lat: 25.742 + N1, lng: 81.954 + E1 }).leftM, 0, 1);
});
test('minutes and km shrink with the road, and say nothing when he is off it or there is no road', () => {
  assert.deepEqual([m.etaOf(route, { lat: 25.742, lng: 81.954 }).min, m.etaOf(route, { lat: 25.742, lng: 81.954 + E1 / 2 }).min, m.etaOf(route, { lat: 25.742 + N1, lng: 81.954 + E1 }).min], [7, 5, 1]);
  near(m.etaOf(route, { lat: 25.742, lng: 81.954 + E1 }).km, 1, 0.01);
  assert.equal(m.etaOf(route, { lat: 25.75, lng: 81.94 }), null);
  assert.equal(m.etaOf({ ...route, kind: 'STRAIGHT', by: null, roadM: null, durationS: null }, { lat: 25.742, lng: 81.954 }), null);
  assert.equal(m.etaOf(null, { lat: 25.742, lng: 81.954 }), null);
});
test('one question for the whole way; a new one only for a new step, another road (not at once), or seldom where there is none', () => {
  const on = { lat: 25.742, lng: 81.956 };
  const off = { lat: 25.75, lng: 81.95 };
  const last = { for: 'a', at: 1_000_000 };
  const ask = (id, road, p, after) => m.askRoad(last, id, road, p, 1_000_000 + after);
  assert.equal(ask('b', route, on, 0), true);
  assert.equal(ask('a', route, on, 3_600_000), false);
  assert.deepEqual([ask('a', route, off, 60_000), ask('a', route, off, 91_000)], [false, true]);
  assert.deepEqual([ask('a', null, on, 60_000), ask('a', null, on, 301_000)], [false, true]);
});
test('Google\'s address is used in Google mode only, and the coordinate goes through untouched', () => {
  const p = { lat: '25.7431234', lng: '81.9551234' };
  assert.match(m.navLink('GOOGLE', p, true), /google\.com\/maps\/dir\/.*25\.7431234,81\.9551234$/);
  for (const mode of ['OSM', null]) for (const phone of [true, false]) assert.doesNotMatch(m.navLink(mode, p, phone) + m.placeLink(mode, p), /google/);
  assert.equal(m.navLink('OSM', p, true), 'geo:25.7431234,81.9551234?q=25.7431234,81.9551234');
});
