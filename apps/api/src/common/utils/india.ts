import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inIndiaBox, pointInGeometry, type LatLngPoint, type MultiPolygonGeometry } from '@fb/shared-types';

/**
 * A52 / C72 — "is this point in India?" against the real outline (Natural Earth 1:10m, src/data), not just a box.
 * The outline is generalised (coasts cut by a few hundred metres, Rameswaram island by ~2 km), so a point within
 * BUFFER_KM of it also counts. Only a guardrail: the service area decides where we actually deliver.
 * Loaded once, lazily; lives only in the API — never in a web/app bundle.
 */
const BUFFER_KM = 5;

let boundary: MultiPolygonGeometry | null = null;
function load(): MultiPolygonGeometry {
  if (!boundary) {
    const raw = JSON.parse(readFileSync(join(__dirname, '../../data/india-boundary.geojson'), 'utf8')) as { geometry: MultiPolygonGeometry };
    boundary = raw.geometry;
  }
  return boundary;
}

/** Distance in km from a point to a segment (equirectangular — fine at a few km). */
function segKm(p: LatLngPoint, a: number[], b: number[]): number {
  const kx = Math.cos((p.lat * Math.PI) / 180);
  const ax = (a[0] - p.lng) * kx;
  const ay = a[1] - p.lat;
  const bx = (b[0] - p.lng) * kx;
  const by = b[1] - p.lat;
  const dx = bx - ax;
  const dy = by - ay;
  const len = dx * dx + dy * dy;
  const t = len ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len)) : 0;
  return Math.hypot(ax + t * dx, ay + t * dy) * 111.32;
}

export function inIndia(p: LatLngPoint): boolean {
  if (!inIndiaBox(p)) return false;
  const g = load();
  if (pointInGeometry(p, g)) return true;
  const deg = BUFFER_KM / 111.32 + 0.01;
  for (const poly of g.coordinates) {
    for (const ring of poly) {
      for (let i = 1; i < ring.length; i++) {
        const a = ring[i - 1];
        const b = ring[i];
        // cheap reject: segment far away in latitude
        if (Math.min(a[1], b[1]) - deg > p.lat || Math.max(a[1], b[1]) + deg < p.lat) continue;
        if (segKm(p, a, b) <= BUFFER_KM) return true;
      }
    }
  }
  return false;
}
