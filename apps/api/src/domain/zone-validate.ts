import { pointInGeometry, validateGeometry, type AreaGeometry } from '@fb/shared-types';
import { bboxOf, circleToPolygon, haversineKm, polygonAreaKm2, type BBox, type LatLng, type Ring } from '../common/utils/geo';
import { inIndia } from '../common/utils/india';

/**
 * A8.6 save-time validation — a bad boundary can switch the business off, so be strict.
 * v2 P2.5b (§11.5/11.11, C71): Polygon AND MultiPolygon with holes; the geometry is checked by the shared
 * `validateGeometry` against the real India outline; an open ring is REJECTED (never silently closed);
 * the error says which part/ring/point is wrong. A8.6 rules (store inside, 0.5–500 km², radius 1–15) unchanged.
 */
export interface ZoneDraft {
  mode: 'RADIUS' | 'POLYGON';
  centerLat: number;
  centerLng: number;
  radiusKm?: number | null;
  polygon?: AreaGeometry | null;
}
export type ZoneValidation =
  | { ok: true; ring: Ring | null; geometry: AreaGeometry | null; bbox: BBox; areaKm2: number }
  | {
      ok: false;
      code: 'FEW_POINTS' | 'SWAPPED' | 'SELF_INTERSECT' | 'STORE_OUTSIDE' | 'AREA' | 'RADIUS' | 'BAD_GEOJSON' | 'OPEN_RING' | 'OUTSIDE_INDIA' | 'HOLE_OUTSIDE';
      messageHi: string;
      messageEn?: string;
      where?: { polygon?: number; ring?: number; position?: number };
    };

const fail = (code: Exclude<ZoneValidation, { ok: true }>['code'], messageHi: string): ZoneValidation => ({ ok: false, code, messageHi });

const CODE_MAP = {
  BAD_TYPE: 'BAD_GEOJSON',
  BAD_POSITION: 'BAD_GEOJSON',
  SWAPPED: 'SWAPPED',
  OUTSIDE_INDIA: 'OUTSIDE_INDIA',
  FEW_POSITIONS: 'FEW_POINTS',
  OPEN_RING: 'OPEN_RING',
  SELF_INTERSECT: 'SELF_INTERSECT',
  HOLE_OUTSIDE: 'HOLE_OUTSIDE',
} as const;

export function validateZone(d: ZoneDraft, store: LatLng): ZoneValidation {
  if (d.mode === 'RADIUS') {
    const r = Number(d.radiusKm);
    if (!Number.isFinite(r) || r < 1 || r > 15) return fail('RADIUS', 'दायरा 1 से 15 किमी के बीच होना चाहिए');
    const center = { lat: d.centerLat, lng: d.centerLng };
    if (!inIndia(center)) return fail('SWAPPED', 'केंद्र का अक्षांश/देशांतर गलत है');
    if (haversineKm(center, store) > r) return fail('STORE_OUTSIDE', 'दुकान ही दायरे से बाहर है');
    const ring = circleToPolygon(center, r, 64);
    return { ok: true, ring: null, geometry: null, bbox: bboxOf(ring), areaKm2: Math.PI * r * r };
  }
  const problem = validateGeometry(d.polygon, inIndia);
  if (problem) {
    return { ok: false, code: CODE_MAP[problem.code], messageHi: problem.messageHi, messageEn: problem.messageEn, where: { polygon: problem.polygon, ring: problem.ring, position: problem.position } };
  }
  const geometry = d.polygon as AreaGeometry;
  const polys = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  const toRing = (r: number[][]): Ring => r.map((p) => [p[0], p[1]]);
  if (!pointInGeometry(store, geometry)) return fail('STORE_OUTSIDE', 'दुकान ही दायरे से बाहर है');
  const areaKm2 = polys.reduce((sum, rings) => sum + polygonAreaKm2(toRing(rings[0])) - rings.slice(1).reduce((h, r) => h + polygonAreaKm2(toRing(r)), 0), 0);
  if (areaKm2 < 0.5 || areaKm2 > 500) return fail('AREA', `क्षेत्रफल ${areaKm2.toFixed(1)} वर्ग किमी — 0.5 से 500 के बीच होना चाहिए`);
  const all: Ring = polys.flatMap((rings) => toRing(rings[0]));
  return { ok: true, ring: toRing(polys[0][0]), geometry, bbox: bboxOf(all), areaKm2 };
}
