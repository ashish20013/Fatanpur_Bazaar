// v2 P2.5b — A52 / MASTER §11 location rules (pure).
const test = require('node:test');
const assert = require('node:assert/strict');
const g = require('../dist');

const NOW = Date.parse('2026-12-13T10:00:00Z');
const policy = { maxAgeMs: 120_000, thresholdM: 500 };
// A small square around Fatanpur Bazaar, [lng, lat], closed.
const SQ = [[81.94, 25.73], [81.97, 25.73], [81.97, 25.76], [81.94, 25.76], [81.94, 25.73]];

test('GEO-01 checkPoint: India ok · swapped pair · outside · garbage', () => {
  assert.equal(g.checkPoint(25.742, 81.954), null);
  assert.equal(g.checkPoint(81.954, 25.742), 'SWAPPED');
  assert.equal(g.checkPoint(51.5, -0.12), 'OUTSIDE_INDIA');
  assert.equal(g.checkPoint(Number.NaN, 81), 'NOT_A_NUMBER');
  assert.equal(g.checkPoint('25.7', 81), 'NOT_A_NUMBER');
  assert.equal(g.checkPoint(95, 81), 'OUT_OF_RANGE');
});

test('GEO-02 bestFix: freshest most accurate wins; >500 m ignored; stale never used', () => {
  const r = (accuracyM, agoS, lat = 25.742) => ({ lat, lng: 81.954, accuracyM, at: NOW - agoS * 1000 });
  const v = g.bestFix([r(40, 5), r(12, 3, 25.7421), r(12, 9)], NOW, policy);
  assert.equal(v.usable, true);
  assert.equal(v.reading.accuracyM, 12);
  assert.equal(v.reading.lat, 25.7421, 'same accuracy → newer one');
  assert.deepEqual(g.bestFix([r(800, 2), r(1200, 1)], NOW, policy), { usable: false, reason: 'TOO_INACCURATE', bestAccuracyM: 800 });
  assert.equal(g.bestFix([r(10, 300)], NOW, policy).reason, 'STALE');
  assert.equal(g.bestFix([], NOW, policy).reason, 'NONE');
  assert.equal(g.bestFix([{ lat: 81.954, lng: 25.742, accuracyM: 5, at: NOW }], NOW, policy).reason, 'INVALID');
  assert.equal(g.bestFix([r(5, -600)], NOW, policy).reason, 'INVALID', 'reading 10 min in the future');
  // exactly at the threshold is still usable
  assert.equal(g.bestFix([r(500, 1)], NOW, policy).usable, true);
});

test('GEO-03 validateGeometry: good Polygon and MultiPolygon with a hole pass', () => {
  assert.equal(g.validateGeometry({ type: 'Polygon', coordinates: [SQ] }), null);
  const hole = [[81.95, 25.74], [81.955, 25.74], [81.955, 25.745], [81.95, 25.745], [81.95, 25.74]];
  const other = SQ.map(([x, y]) => [x + 0.1, y]);
  assert.equal(g.validateGeometry({ type: 'MultiPolygon', coordinates: [[SQ, hole], [other]] }), null);
});

test('GEO-04 validateGeometry: open ring rejected, never silently closed', () => {
  const p = g.validateGeometry({ type: 'Polygon', coordinates: [SQ.slice(0, -1)] });
  assert.equal(p.code, 'OPEN_RING');
  assert.equal(p.ring, 0);
});

test('GEO-05 validateGeometry: swapped, <4 positions, self-intersection, hole outside, bad type, garbage', () => {
  const sw = g.validateGeometry({ type: 'Polygon', coordinates: [SQ.map(([x, y]) => [y, x])] });
  assert.equal(sw.code, 'SWAPPED');
  assert.equal(sw.position, 0);
  assert.equal(g.validateGeometry({ type: 'Polygon', coordinates: [[SQ[0], SQ[1], SQ[0]]] }).code, 'FEW_POSITIONS');
  const bow = [[81.94, 25.73], [81.97, 25.76], [81.97, 25.73], [81.94, 25.76], [81.94, 25.73]];
  assert.equal(g.validateGeometry({ type: 'Polygon', coordinates: [bow] }).code, 'SELF_INTERSECT');
  const outsideHole = SQ.map(([x, y]) => [x + 1, y]);
  const h = g.validateGeometry({ type: 'Polygon', coordinates: [SQ, outsideHole] });
  assert.equal(h.code, 'HOLE_OUTSIDE');
  assert.equal(h.ring, 1);
  assert.equal(g.validateGeometry({ type: 'Point', coordinates: [81.9, 25.7] }).code, 'BAD_TYPE');
  assert.equal(g.validateGeometry({ type: 'Polygon', coordinates: [[[81.94, 'x'], ...SQ]] }).code, 'BAD_POSITION');
  const london = [[-0.2, 51.5], [-0.1, 51.5], [-0.1, 51.6], [-0.2, 51.5]];
  assert.equal(g.validateGeometry({ type: 'Polygon', coordinates: [london] }).code, 'OUTSIDE_INDIA');
  // the caller's stricter "inside" test is used (the API passes the real India boundary)
  assert.equal(g.validateGeometry({ type: 'Polygon', coordinates: [SQ] }, () => false).code, 'OUTSIDE_INDIA');
});

test('GEO-06 pointInGeometry respects holes and every polygon', () => {
  const hole = [[81.95, 25.74], [81.955, 25.74], [81.955, 25.745], [81.95, 25.745], [81.95, 25.74]];
  const geo = { type: 'MultiPolygon', coordinates: [[SQ, hole], [SQ.map(([x, y]) => [x + 0.1, y])]] };
  assert.equal(g.pointInGeometry({ lat: 25.735, lng: 81.945 }, geo), true);
  assert.equal(g.pointInGeometry({ lat: 25.742, lng: 81.952 }, geo), false, 'inside the hole');
  assert.equal(g.pointInGeometry({ lat: 25.735, lng: 82.045 }, geo), true, 'second polygon');
  assert.equal(g.pointInGeometry({ lat: 25.9, lng: 81.945 }, geo), false);
});

test('GEO-07 samePoint is DB precision (7 dp), no rounding beyond it', () => {
  assert.equal(g.samePoint({ lat: 25.7420001, lng: 81.9540001 }, { lat: 25.7420001, lng: 81.9540001 }), true);
  assert.equal(g.samePoint({ lat: 25.7420001, lng: 81.954 }, { lat: 25.7420002, lng: 81.954 }), false);
});
