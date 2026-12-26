/**
 * Tiny slippy-map maths shared by MapPicker (drag the map under a fixed pin) and PinPreview (a small,
 * still map of a saved pin). No map library: ~0 KB extra JS. Web Mercator, 256 px tiles.
 * The tile URL comes from Global Admin (`map_tile_url`, C73) — default OpenStreetMap; the CSP allows the
 * host given at build time (MAP_TILE_ORIGIN).
 */
export const TILE = 256;
export const MIN_Z = 11;
export const MAX_Z = 19;
export const DEFAULT_TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

export function project(lat: number, lng: number, z: number): { x: number; y: number } {
  const w = TILE * 2 ** z;
  const s = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  return { x: ((lng + 180) / 360) * w, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * w };
}

export function unproject(x: number, y: number, z: number): { lat: number; lng: number } {
  const w = TILE * 2 ** z;
  const lng = (x / w) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / w;
  return { lat: (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))), lng };
}

/** Tiles covering a box of size w×h whose centre is at world pixel (cx, cy). */
export function tilesFor(cx: number, cy: number, z: number, w: number, h: number, template = DEFAULT_TILE_URL): { key: string; src: string; left: number; top: number }[] {
  const x0 = cx - w / 2;
  const y0 = cy - h / 2;
  const n = 2 ** z;
  const out: { key: string; src: string; left: number; top: number }[] = [];
  for (let tx = Math.floor(x0 / TILE); tx <= Math.floor((x0 + w) / TILE); tx++) {
    for (let ty = Math.floor(y0 / TILE); ty <= Math.floor((y0 + h) / TILE); ty++) {
      if (ty < 0 || ty >= n) continue;
      const wx = ((tx % n) + n) % n;
      out.push({ key: `${z}/${tx}/${ty}`, src: template.replace('{z}', String(z)).replace('{x}', String(wx)).replace('{y}', String(ty)), left: tx * TILE - x0, top: ty * TILE - y0 });
    }
  }
  return out;
}
