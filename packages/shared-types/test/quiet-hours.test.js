const test = require('node:test');
const assert = require('node:assert/strict');
const { isQuiet, quietHours, quietText } = require('../dist');

const at = (ist) => Date.parse(`2026-12-31T${ist}:00+05:30`);
const night = quietHours({ quiet_hours_enabled: '1' });

test('the night runs from 11 pm to 4 am India time, across midnight', () => {
  assert.deepEqual(['22:59', '23:00', '00:30', '03:59', '04:00', '12:00'].map((t) => isQuiet(night, at(t))), [false, true, true, true, false, false]);
});
test('a window inside one day, no window, and the switch off', () => {
  const noon = quietHours({ quiet_hours_enabled: '1', quiet_hours_from: '13:00', quiet_hours_till: '14:30' });
  assert.deepEqual(['12:59', '13:00', '14:29', '14:30'].map((t) => isQuiet(noon, at(t))), [false, true, true, false]);
  assert.equal(isQuiet({ on: true, from: '05:00', till: '05:00' }, at('05:00')), false);
  assert.equal(isQuiet(quietHours({ quiet_hours_enabled: '0' }), at('01:00')), false);
});
test('the caller is told when the night ends', () => {
  assert.match(quietText(night, 'hi'), /रात 11 से सुबह 4 बजे/);
  assert.match(quietText(night, 'en'), /11 pm to 4 am/);
});
