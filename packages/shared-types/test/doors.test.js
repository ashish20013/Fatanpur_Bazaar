const { test } = require('node:test');
const assert = require('node:assert/strict');
const { DOORS, doorOpen, categoryHref, joinRoleOf, joinOpen, joinHref } = require('../dist');

test('a feature category opens its own page, goods open their shelf', () => {
  assert.equal(categoryHref({ slug: 'list', feature: 'list_shopping' }), '/list');
  assert.equal(categoryHref({ slug: 'bhav-mandi', feature: 'mandi_rates' }), '/bhav/mandi');
  assert.equal(categoryHref({ slug: 'kirana', feature: null }), '/kirana');
  assert.equal(categoryHref({ slug: 'x', feature: 'toString' }), '/x');
});

test('open = its switch; rides need a fare too; the app asks for its own switch', () => {
  for (const k of Object.keys(DOORS)) assert.equal(doorOpen(k, {}), false, k);
  assert.equal(doorOpen('rides', { feature_rides_enabled: '1' }), false);
  const s = { feature_rides_enabled: '1', ride_bike_enabled: '1', ride_rate_bike_per_km: '8', feature_doctor_enabled: '1' };
  assert.deepEqual([doorOpen('rides', s), doorOpen('rides', s, true), doorOpen('doctor', s), doorOpen('doctor', s, true)], [true, false, true, false]);
});

test('who registers: the owner’s choice first, else what the category sells', () => {
  const c = { joinRole: null, itemType: 'PRODUCT', workerBooking: false, doctorBooking: false };
  assert.equal(joinRoleOf(c), 'SELLER');
  assert.equal(joinRoleOf({ ...c, itemType: 'SERVICE' }), null);
  assert.equal(joinRoleOf({ ...c, workerBooking: true }), 'WORKER');
  assert.equal(joinRoleOf({ ...c, doctorBooking: true }), 'DOCTOR');
  assert.equal(joinRoleOf({ ...c, joinRole: 'DELIVERY_BOY' }), 'DELIVERY_BOY');
  assert.equal(joinRoleOf({ ...c, joinRole: 'NONE' }), null);
  assert.equal(joinRoleOf({ ...c, joinRole: 'ADMIN' }), null, 'never a staff role');
});

test('registration is closed while applications are off', () => {
  assert.equal(joinOpen('SELLER', {}), false);
  const s = { feature_partner_apply_enabled: '1' };
  assert.deepEqual(['SELLER', 'DELIVERY_BOY', 'WORKER', 'DOCTOR', 'SCHOOL'].map((r) => joinOpen(r, s)), [true, true, true, false, false]);
  assert.equal(joinHref('SCHOOL', 'school'), '/school/add');
  assert.equal(joinHref('WORKER', 'ghar-sewa'), '/mera/partner?role=WORKER&category=ghar-sewa');
});
