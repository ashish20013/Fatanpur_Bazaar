/**
 * A52 — location rules shared by the API, the website and the app (MASTER §11).
 *
 * Three things are kept apart and never mixed (§11.6):
 *  - a DEVICE_FIX is what the phone/browser reported (lat, lng, accuracy, when);
 *  - a DELIVERY_PIN is what a person placed on the map and confirmed ("यही सही जगह है");
 *  - an APPROACH_POINT is a separate road point a vehicle can reach.
 * Nothing here ever rounds a coordinate (§11.7) and nothing "repairs" a geometry (§11.5): bad input is
 * rejected with the exact place that is wrong.
 *
 * Pure functions only — no I/O, no India boundary data (that file lives in the API, never in a bundle).
 */

export interface LatLngPoint {
  lat: number;
  lng: number;
}

/** Rough box around India incl. islands — the cheap first check before the real boundary (API). */
export const INDIA_BBOX = { minLat: 6.0, maxLat: 37.5, minLng: 68.0, maxLng: 97.5 } as const;

export function inIndiaBox(p: LatLngPoint): boolean {
  return p.lat >= INDIA_BBOX.minLat && p.lat <= INDIA_BBOX.maxLat && p.lng >= INDIA_BBOX.minLng && p.lng <= INDIA_BBOX.maxLng;
}

export type PointProblem = 'NOT_A_NUMBER' | 'OUT_OF_RANGE' | 'OUTSIDE_INDIA' | 'SWAPPED';

/** finite → world range → India box. `SWAPPED` when the pair only makes sense the other way round. */
export function checkPoint(lat: unknown, lng: unknown): PointProblem | null {
  if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) return 'NOT_A_NUMBER';
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return 'OUT_OF_RANGE';
  if (!inIndiaBox({ lat, lng })) return inIndiaBox({ lat: lng, lng: lat }) ? 'SWAPPED' : 'OUTSIDE_INDIA';
  return null;
}

// ─── GPS readings ────────────────────────────────────────────────────────────────────────────

export interface DeviceReading {
  lat: number;
  lng: number;
  /** metres, as the device reported it */
  accuracyM: number;
  /** device time of the reading, epoch ms */
  at: number;
}

export interface FixPolicy {
  /** readings older than this are never used (§11.2: a stale cached reading is never final) */
  maxAgeMs: number;
  /** above this the reading is ignored completely, not even a suggestion (§11.4, default 500 m) */
  thresholdM: number;
}

export type FixVerdict =
  | { usable: true; reading: DeviceReading }
  | { usable: false; reason: 'NONE' | 'STALE' | 'TOO_INACCURATE' | 'INVALID'; bestAccuracyM: number | null };

/**
 * Pick the reading to suggest from several: fresh and valid ones only, then the smallest accuracy
 * radius, then the newest. Readings from the future (clock skew > 60 s) are invalid.
 */
export function bestFix(readings: readonly DeviceReading[], now: number, policy: FixPolicy): FixVerdict {
  if (readings.length === 0) return { usable: false, reason: 'NONE', bestAccuracyM: null };
  const valid = readings.filter((r) => checkPoint(r.lat, r.lng) === null && Number.isFinite(r.accuracyM) && r.accuracyM >= 0 && r.at <= now + 60_000);
  if (valid.length === 0) return { usable: false, reason: 'INVALID', bestAccuracyM: null };
  const fresh = valid.filter((r) => now - r.at <= policy.maxAgeMs);
  if (fresh.length === 0) return { usable: false, reason: 'STALE', bestAccuracyM: null };
  const sorted = [...fresh].sort((a, b) => a.accuracyM - b.accuracyM || b.at - a.at);
  const best = sorted[0];
  if (best.accuracyM > policy.thresholdM) return { usable: false, reason: 'TOO_INACCURATE', bestAccuracyM: Math.round(best.accuracyM) };
  return { usable: true, reading: best };
}

// ─── GeoJSON (zones, boundaries) ─────────────────────────────────────────────────────────────

export type Position = number[];
export type LinearRing = Position[];
export interface PolygonGeometry {
  type: 'Polygon';
  coordinates: LinearRing[];
}
export interface MultiPolygonGeometry {
  type: 'MultiPolygon';
  coordinates: LinearRing[][];
}
export type AreaGeometry = PolygonGeometry | MultiPolygonGeometry;

export type GeometryProblemCode =
  | 'BAD_TYPE'
  | 'BAD_POSITION'
  | 'SWAPPED'
  | 'OUTSIDE_INDIA'
  | 'FEW_POSITIONS'
  | 'OPEN_RING'
  | 'SELF_INTERSECT'
  | 'HOLE_OUTSIDE';

export interface GeometryProblem {
  code: GeometryProblemCode;
  /** where: polygon index, ring index (0 = outer), position index — whichever apply */
  polygon?: number;
  ring?: number;
  position?: number;
  messageHi: string;
  messageEn: string;
}

const where = (p: number, r: number, i?: number): { hi: string; en: string } => ({
  hi: `हिस्सा ${p + 1}, ${r === 0 ? 'बाहरी रेखा' : `छेद ${r}`}${i === undefined ? '' : `, बिंदु ${i + 1}`}`,
  en: `part ${p + 1}, ${r === 0 ? 'outer ring' : `hole ${r}`}${i === undefined ? '' : `, point ${i + 1}`}`,
});

function orient(a: Position, b: Position, c: Position): number {
  const v = (b[1] - a[1]) * (c[0] - b[0]) - (b[0] - a[0]) * (c[1] - b[1]);
  return v === 0 ? 0 : v > 0 ? 1 : 2;
}
function onSeg(a: Position, b: Position, c: Position): boolean {
  return b[0] <= Math.max(a[0], c[0]) && b[0] >= Math.min(a[0], c[0]) && b[1] <= Math.max(a[1], c[1]) && b[1] >= Math.min(a[1], c[1]);
}
function segmentsCross(p1: Position, q1: Position, p2: Position, q2: Position): boolean {
  const o1 = orient(p1, q1, p2);
  const o2 = orient(p1, q1, q2);
  const o3 = orient(p2, q2, p1);
  const o4 = orient(p2, q2, q1);
  if (o1 !== o2 && o3 !== o4) return true;
  return (o1 === 0 && onSeg(p1, p2, q1)) || (o2 === 0 && onSeg(p1, q2, q1)) || (o3 === 0 && onSeg(p2, p1, q2)) || (o4 === 0 && onSeg(p2, q1, q2));
}

/** Closed ring (last == first). Adjacent edges and the closing pair are skipped. O(n²) — zones are small. */
export function ringSelfIntersects(ring: LinearRing): boolean {
  const n = ring.length - 1;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (j === i + 1 || (i === 0 && j === n - 1)) continue;
      if (segmentsCross(ring[i], ring[i + 1], ring[j], ring[j + 1])) return true;
    }
  }
  return false;
}

/** Ray casting on [lng, lat] positions. */
export function pointInRing(p: LatLngPoint, ring: LinearRing): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > p.lat !== yj > p.lat && p.lng < ((xj - xi) * (p.lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Inside the outer ring and in none of its holes, for any polygon of the geometry. */
export function pointInGeometry(p: LatLngPoint, g: AreaGeometry): boolean {
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  return polys.some((rings) => rings.length > 0 && pointInRing(p, rings[0]) && !rings.slice(1).some((h) => pointInRing(p, h)));
}

/**
 * Strict GeoJSON check for a service area (§11.5 / §11.11). Returns the FIRST problem, with where it is.
 * `inside` (optional) is the extra "is this position in India" test — the API passes the real boundary.
 */
export function validateGeometry(g: unknown, inside: (p: LatLngPoint) => boolean = inIndiaBox): GeometryProblem | null {
  const geo = g as { type?: unknown; coordinates?: unknown };
  if (!geo || (geo.type !== 'Polygon' && geo.type !== 'MultiPolygon') || !Array.isArray(geo.coordinates) || geo.coordinates.length === 0) {
    return { code: 'BAD_TYPE', messageHi: 'सिर्फ़ GeoJSON Polygon या MultiPolygon चलेगा', messageEn: 'Only a GeoJSON Polygon or MultiPolygon is accepted' };
  }
  const polys = (geo.type === 'Polygon' ? [geo.coordinates] : geo.coordinates) as unknown[];
  for (let pi = 0; pi < polys.length; pi++) {
    const rings = polys[pi];
    if (!Array.isArray(rings) || rings.length === 0) {
      return { code: 'BAD_TYPE', polygon: pi, messageHi: `हिस्सा ${pi + 1} खाली है`, messageEn: `Part ${pi + 1} is empty` };
    }
    for (let ri = 0; ri < rings.length; ri++) {
      const ring = rings[ri] as unknown;
      const w = where(pi, ri);
      if (!Array.isArray(ring)) return { code: 'BAD_TYPE', polygon: pi, ring: ri, messageHi: `${w.hi}: रेखा नहीं है`, messageEn: `${w.en}: not a ring` };
      for (let i = 0; i < ring.length; i++) {
        const pos = ring[i] as unknown;
        const wp = where(pi, ri, i);
        if (!Array.isArray(pos) || pos.length < 2 || pos.length > 3 || !pos.every((n) => typeof n === 'number' && Number.isFinite(n))) {
          return { code: 'BAD_POSITION', polygon: pi, ring: ri, position: i, messageHi: `${wp.hi}: [देशांतर, अक्षांश] संख्या नहीं है`, messageEn: `${wp.en}: not a [lng, lat] number pair` };
        }
        const [lng, lat] = pos as number[];
        const problem = checkPoint(lat, lng);
        if (problem === 'SWAPPED') {
          return { code: 'SWAPPED', polygon: pi, ring: ri, position: i, messageHi: `${wp.hi}: उल्टा है — GeoJSON में [देशांतर, अक्षांश] यानी [lng, lat] होता है`, messageEn: `${wp.en}: swapped — GeoJSON order is [lng, lat]` };
        }
        if (problem || !inside({ lat, lng })) {
          return { code: 'OUTSIDE_INDIA', polygon: pi, ring: ri, position: i, messageHi: `${wp.hi}: भारत के बाहर है`, messageEn: `${wp.en}: outside India` };
        }
      }
      if (ring.length < 4) {
        return { code: 'FEW_POSITIONS', polygon: pi, ring: ri, messageHi: `${w.hi}: कम से कम 4 बिंदु चाहिए (पहला = आख़िरी)`, messageEn: `${w.en}: needs at least 4 positions (first = last)` };
      }
      const first = ring[0] as number[];
      const last = ring[ring.length - 1] as number[];
      if (first[0] !== last[0] || first[1] !== last[1]) {
        return { code: 'OPEN_RING', polygon: pi, ring: ri, messageHi: `${w.hi}: रेखा बंद नहीं है — पहला और आख़िरी बिंदु एक होना चाहिए`, messageEn: `${w.en}: ring is not closed — first and last position must be equal` };
      }
      const distinct = new Set((ring as number[][]).slice(0, -1).map((p) => `${p[0]},${p[1]}`)).size;
      if (distinct < 3) {
        return { code: 'FEW_POSITIONS', polygon: pi, ring: ri, messageHi: `${w.hi}: कम से कम 3 अलग बिंदु चाहिए`, messageEn: `${w.en}: needs at least 3 distinct points` };
      }
      if (ringSelfIntersects(ring as LinearRing)) {
        return { code: 'SELF_INTERSECT', polygon: pi, ring: ri, messageHi: `${w.hi}: रेखाएं आपस में कट रही हैं`, messageEn: `${w.en}: edges cross each other` };
      }
      if (ri > 0) {
        const outer = rings[0] as LinearRing;
        const bad = (ring as number[][]).findIndex((p) => !pointInRing({ lng: p[0], lat: p[1] }, outer));
        if (bad >= 0) {
          const wp = where(pi, ri, bad);
          return { code: 'HOLE_OUTSIDE', polygon: pi, ring: ri, position: bad, messageHi: `${wp.hi}: छेद बाहरी रेखा के बाहर है`, messageEn: `${wp.en}: hole lies outside the outer ring` };
        }
      }
    }
  }
  return null;
}

/** Same coordinates, to DB precision (7 dp) — used to tell "confirmed the GPS suggestion" from "moved the pin". */
export function samePoint(a: LatLngPoint, b: LatLngPoint): boolean {
  return Math.abs(a.lat - b.lat) < 5e-8 && Math.abs(a.lng - b.lng) < 5e-8;
}
