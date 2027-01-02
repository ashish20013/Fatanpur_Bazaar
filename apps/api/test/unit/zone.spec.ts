import test from 'node:test';
import assert from 'node:assert/strict';
import { validateZone } from '../../src/domain/zone-validate';
import { circleToPolygon, zoneContains } from '../../src/common/utils/geo';
import { STORE, PICKER, at } from '../fixtures/villages';

const poly = (ring: number[][]) => ({ type: 'Polygon' as const, coordinates: [ring] });

test('GEO-13 self-intersecting polygon rejected with Hindi message', () => {
  const bow = [[81.9, 25.7], [82.0, 25.8], [82.0, 25.7], [81.9, 25.8], [81.9, 25.7]];
  const r = validateZone({ mode: 'POLYGON', centerLat: STORE.lat, centerLng: STORE.lng, polygon: poly(bow) }, STORE);
  assert.ok(!r.ok && r.code === 'SELF_INTERSECT' && r.messageHi.includes('कट'));
});
test('GEO-14 store centre outside the zone rejected (polygon + radius)', () => {
  const far = circleToPolygon(at(20, 90), 3);
  const r = validateZone({ mode: 'POLYGON', centerLat: STORE.lat, centerLng: STORE.lng, polygon: poly(far) }, STORE);
  assert.ok(!r.ok && r.code === 'STORE_OUTSIDE');
  const c = at(9, 0);
  const rr = validateZone({ mode: 'RADIUS', centerLat: c.lat, centerLng: c.lng, radiusKm: 6 }, STORE);
  assert.ok(!rr.ok && rr.code === 'STORE_OUTSIDE');
});
test('polygon validation: swapped [lat,lng], <3 points, area bounds, open ring REJECTED (C71)', () => {
  const ring = circleToPolygon(STORE, 6).map(([lng, lat]) => [lat, lng]);
  const s = validateZone({ mode: 'POLYGON', centerLat: STORE.lat, centerLng: STORE.lng, polygon: poly(ring) }, STORE);
  assert.ok(!s.ok && s.code === 'SWAPPED');
  const two = validateZone({ mode: 'POLYGON', centerLat: STORE.lat, centerLng: STORE.lng, polygon: poly([[81.95, 25.74], [81.96, 25.75], [81.95, 25.74]]) }, STORE);
  assert.ok(!two.ok && two.code === 'FEW_POINTS');
  const tiny = circleToPolygon(STORE, 0.2);
  const t = validateZone({ mode: 'POLYGON', centerLat: STORE.lat, centerLng: STORE.lng, polygon: poly(tiny) }, STORE);
  assert.ok(!t.ok && t.code === 'AREA');
  const open = circleToPolygon(STORE, 6).slice(0, -1);
  const bad = validateZone({ mode: 'POLYGON', centerLat: STORE.lat, centerLng: STORE.lng, polygon: poly(open) }, STORE);
  assert.ok(!bad.ok && bad.code === 'OPEN_RING' && bad.where?.ring === 0, 'never silently closed');
  const closed = validateZone({ mode: 'POLYGON', centerLat: STORE.lat, centerLng: STORE.lng, polygon: poly(circleToPolygon(STORE, 6)) }, STORE);
  assert.ok(closed.ok && closed.geometry?.type === 'Polygon');
  assert.ok(!validateZone({ mode: 'RADIUS', centerLat: STORE.lat, centerLng: STORE.lng, radiusKm: 40 }, STORE).ok);
});
test('GEO-15 shrinking the zone reports which ACTIVE villages fall outside', () => {
  const small = validateZone({ mode: 'RADIUS', centerLat: STORE.lat, centerLng: STORE.lng, radiusKm: 3 }, STORE);
  assert.ok(small.ok);
  const zone = { mode: 'RADIUS' as const, centerLat: STORE.lat, centerLng: STORE.lng, radiusKm: 3, ring: null, bbox: null };
  const outside = PICKER.filter((v) => v.isActive && v.lat !== null && !zoneContains(zone, { lat: v.lat, lng: v.lng as number })).map((v) => v.nameHi);
  assert.deepEqual(outside, ['भगेसर', 'कटरा', 'रामपुर']);
});

test('GEO-16 MultiPolygon with a hole: saved as-is, hole excluded, store must be inside', () => {
  const outer = circleToPolygon(STORE, 6);
  const far = circleToPolygon(at(20, 0), 2);
  const holeAt = at(3, 90);
  const hole = circleToPolygon(holeAt, 1).reverse();
  const geometry = { type: 'MultiPolygon' as const, coordinates: [[outer, hole], [far]] };
  const v = validateZone({ mode: 'POLYGON', centerLat: STORE.lat, centerLng: STORE.lng, polygon: geometry }, STORE);
  assert.ok(v.ok && v.geometry === geometry);
  const shape = { mode: 'POLYGON' as const, centerLat: STORE.lat, centerLng: STORE.lng, radiusKm: null, ring: v.ok ? v.ring : null, geometry, bbox: v.ok ? v.bbox : null };
  assert.equal(zoneContains(shape, holeAt), false, 'point in the hole is outside');
  assert.equal(zoneContains(shape, at(20, 0)), true, 'second polygon counts');
  assert.equal(zoneContains(shape, at(5, 180)), true);
  const holeOut = { type: 'Polygon' as const, coordinates: [outer, circleToPolygon(at(30, 0), 1)] };
  const h = validateZone({ mode: 'POLYGON', centerLat: STORE.lat, centerLng: STORE.lng, polygon: holeOut }, STORE);
  assert.ok(!h.ok && h.code === 'HOLE_OUTSIDE' && h.where?.ring === 1);
});
