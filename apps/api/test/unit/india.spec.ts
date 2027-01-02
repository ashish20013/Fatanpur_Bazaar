import test from 'node:test';
import assert from 'node:assert/strict';
import { inIndia } from '../../src/common/utils/india';
import { mapsUrl, navUrl } from '../../src/common/utils/geo';

// A52 / C72 — the real India outline (Natural Earth 1:10m) + 5 km buffer for generalised coasts/islands.
test('INDIA-01 inside: service area, metros, coast, islands', () => {
  for (const [lat, lng] of [[25.742, 81.954], [28.61, 77.21], [18.944, 72.823], [9.966, 76.243], [8.078, 77.541], [9.288, 79.313], [11.623, 92.726]]) {
    assert.equal(inIndia({ lat, lng }), true, `${lat},${lng}`);
  }
});
test('INDIA-02 outside: neighbours, far away, swapped pair', () => {
  for (const [lat, lng] of [[27.717, 85.324], [31.55, 74.34], [23.81, 90.41], [6.93, 79.85], [51.5, -0.12], [81.954, 25.742]]) {
    assert.equal(inIndia({ lat, lng }), false, `${lat},${lng}`);
  }
});
test('INDIA-03 map links carry the DB value unchanged (no rounding, C74)', () => {
  assert.equal(mapsUrl('25.7420123', '81.9540987'), 'https://www.google.com/maps/search/?api=1&query=25.7420123,81.9540987');
  assert.ok(navUrl('25.7420123', '81.9540987')?.includes('destination=25.7420123,81.9540987'));
  assert.equal(mapsUrl(null, '81.9'), null);
});
