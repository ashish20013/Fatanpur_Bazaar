/**
 * The maths of every map on the website and in the app (Web Mercator, 256 px tiles; no map library).
 * A view is a centre in world units (0…1 on both axes) and a zoom that may be between two tile levels, so a pinch is smooth.
 */
export const TILE = 256;
export const MIN_Z = 5;
export const MAX_Z = 19;
/** a pinch or the + button may go one step past the last tiles: the picture is only enlarged */
const MAX_VIEW_Z = 20;
export const DEFAULT_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

export interface MapPoint {
  lat: number;
  lng: number;
}
export interface MapViewState {
  x: number;
  y: number;
  z: number;
}
export interface MapTile {
  key: string;
  src: string;
  left: number;
  top: number;
  size: number;
}

export function toWorld(p: MapPoint): { x: number; y: number } {
  const s = Math.sin((Math.max(-85, Math.min(85, p.lat)) * Math.PI) / 180);
  return { x: (p.lng + 180) / 360, y: 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI) };
}
export function fromWorld(w: { x: number; y: number }): MapPoint {
  const n = Math.PI * (1 - 2 * w.y);
  return { lat: (180 / Math.PI) * Math.atan(Math.sinh(n)), lng: w.x * 360 - 180 };
}
const px = (z: number): number => TILE * 2 ** z;
const clampZ = (z: number): number => Math.max(MIN_Z, Math.min(MAX_VIEW_Z, z));

export const viewAt = (p: MapPoint, z: number): MapViewState => ({ ...toWorld(p), z: clampZ(z) });

/** The finger moved by (dx, dy) pixels: the map goes with it. */
export const panBy = (v: MapViewState, dx: number, dy: number): MapViewState => ({ ...v, x: v.x - dx / px(v.z), y: Math.max(0, Math.min(1, v.y - dy / px(v.z))) });

/** Zoom so that the place under (ox, oy), measured from the middle of the box, stays under it. */
export function zoomTo(v: MapViewState, z: number, ox = 0, oy = 0): MapViewState {
  const nz = clampZ(z);
  return { x: v.x + ox / px(v.z) - ox / px(nz), y: v.y + oy / px(v.z) - oy / px(nz), z: nz };
}

/** Where a coordinate is drawn inside a box of w × h. */
export function toScreen(v: MapViewState, p: MapPoint, w: number, h: number): { x: number; y: number } {
  const m = toWorld(p);
  return { x: (m.x - v.x) * px(v.z) + w / 2, y: (m.y - v.y) * px(v.z) + h / 2 };
}

/** What Google's map shows (corner to corner, in degrees) as our view. Its own middle latitude is an average, not the middle of the screen. */
export function viewOfRegion(r: { latitude: number; longitude: number; latitudeDelta: number; longitudeDelta: number }, w: number): MapViewState {
  const top = toWorld({ lat: r.latitude + r.latitudeDelta / 2, lng: r.longitude });
  const bottom = toWorld({ lat: r.latitude - r.latitudeDelta / 2, lng: r.longitude });
  return { x: top.x, y: (top.y + bottom.y) / 2, z: clampZ(Math.log2((w * 360) / (TILE * r.longitudeDelta))) };
}

/** The closest view that shows every point with room for the pin heads. */
export function fit(points: MapPoint[], w: number, h: number, pad = 48, maxZ = 17): MapViewState {
  const m = points.map(toWorld);
  const [x0, x1] = [Math.min(...m.map((p) => p.x)), Math.max(...m.map((p) => p.x))];
  const [y0, y1] = [Math.min(...m.map((p) => p.y)), Math.max(...m.map((p) => p.y))];
  const room = (len: number, box: number): number => (len === 0 ? Infinity : Math.log2(Math.max(40, box - pad * 2) / (len * TILE)));
  const z = clampZ(Math.min(maxZ, room(x1 - x0, w), room(y1 - y0, h)));
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2 - 12 / px(z), z }; // pins stand above their point: a little lower
}

/** The tiles that cover the box. Between two levels the nearest one is stretched. */
export function tilesOf(v: MapViewState, w: number, h: number, template = DEFAULT_TILE_URL): MapTile[] {
  const z = Math.max(MIN_Z, Math.min(MAX_Z, Math.round(v.z)));
  const n = 2 ** z;
  const size = px(v.z) / n;
  const x0 = v.x * px(v.z) - w / 2;
  const y0 = v.y * px(v.z) - h / 2;
  const out: MapTile[] = [];
  for (let tx = Math.floor(x0 / size); tx * size < x0 + w; tx++) {
    for (let ty = Math.max(0, Math.floor(y0 / size)); ty < n && ty * size < y0 + h; ty++) {
      const wx = ((tx % n) + n) % n;
      out.push({ key: `${z}/${tx}/${ty}`, src: template.replace('{z}', String(z)).replace('{x}', String(wx)).replace('{y}', String(ty)), left: tx * size - x0, top: ty * size - y0, size });
    }
  }
  return out;
}

/** Straight distance in metres: a hint only, never stored and never used for money. */
export function metresApart(a: MapPoint, b: MapPoint): number {
  const rad = (d: number): number => (d * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h));
}
