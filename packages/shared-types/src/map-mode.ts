import { metresApart, type MapPoint } from './map-view';

/**
 * C253 (owner 29 Dec) — one map at a time: either everything is Google's (picture, road, navigation app) or everything is our
 * OpenStreetMap setup. The server decides, from what is left of Google's free share; a screen only asks.
 */
export type MapMode = 'GOOGLE' | 'OSM';
export type MapSku = 'web_map' | 'routes';
/** Why it is OSM now. OFF, KEYS, SWITCH come from this project; the others from the shared count. */
export type MapReason = 'OFF' | 'KEYS' | 'SWITCH' | 'MONTH' | 'DAY' | 'GOOGLE_QUOTA' | 'GOOGLE_DENIED' | 'GOOGLE_DOWN';
export interface MapOpen {
  mode: MapMode;
  /** the website's key; only while Google is on (it is locked to our address in Google Cloud) */
  key?: string;
}
export interface MapUsage {
  sku: MapSku;
  free: number;
  month: number;
  monthLimit: number;
  day: number;
  dayLimit: number;
  /** this project's part of the month */
  mine: number;
}
export interface MapAdminStatus {
  mode: MapMode;
  reason: MapReason | null;
  until: string | null;
  monthEnds: string | null;
  switchOk: boolean;
  usage: MapUsage[];
  keys: { web: boolean; android: boolean; server: boolean };
  /** what takes over when Google rests */
  backup: { tiles: string; road: 'VALHALLA' | 'STRAIGHT' };
}

export interface RoadRoute {
  /** ROAD = a real road route; STRAIGHT = the straight-line estimate shown with its label (§11.8). */
  kind: 'ROAD' | 'STRAIGHT';
  /** Whose road it is. A road is drawn only on the map of the same house; null = our own straight line. */
  by: MapMode | null;
  /** Straight-line distance between the two points (always), metres. */
  straightM: number;
  /** Road distance (ROAD only), metres. */
  roadM: number | null;
  /** Road time (ROAD only), seconds. No time is guessed for a straight line. */
  durationS: number | null;
  /** [lng, lat] pairs (GeoJSON order) for drawing. STRAIGHT = just the two ends. */
  line: [number, number][];
}
/** The road the rider still has in front of him, for whoever waits and for the rider himself. */
export interface LiveRoute {
  to: 'PICKUP' | 'DROP';
  route: RoadRoute;
}

/** Turn-by-turn navigation in the phone's own app: Google Maps in Google mode, otherwise whichever map app the phone has. */
export function navLink(mode: MapMode | null, p: { lat: number | string; lng: number | string }, phone: boolean): string {
  if (mode === 'GOOGLE') return `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}`;
  if (phone) return `geo:${p.lat},${p.lng}?q=${p.lat},${p.lng}`;
  return `https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lng}#map=17/${p.lat}/${p.lng}`;
}
/** Only to look at a place on a big map. */
export const placeLink = (mode: MapMode | null, p: { lat: number | string; lng: number | string }): string =>
  mode === 'GOOGLE' ? `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}` : navLink('OSM', p, false);

export interface OnRoad {
  /** how far he is from the road, metres */
  offM: number;
  /** what is left of the road from here to its end, metres */
  leftM: number;
  /** the part still ahead, from where he is */
  ahead: [number, number][];
}
/** Where on the road he is now. The server's one route is enough for the whole trip while he stays on it. */
export function onRoad(line: [number, number][], p: MapPoint): OnRoad {
  const k = Math.cos((p.lat * Math.PI) / 180);
  const at = ([lng, lat]: [number, number]): MapPoint => ({ lat, lng });
  let best = { d: Infinity, i: 0, q: line[0] ?? ([p.lng, p.lat] as [number, number]) };
  for (let i = 0; i + 1 < line.length; i++) {
    const [a, b] = [line[i]!, line[i + 1]!];
    // flat maths around him: exact enough over the length of one piece of road
    const [dx, dy] = [(b[0] - a[0]) * k, b[1] - a[1]];
    const len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((p.lng - a[0]) * k * dx + (p.lat - a[1]) * dy) / len)) : 0;
    const q: [number, number] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const d = metresApart(p, at(q));
    if (d < best.d) best = { d, i, q };
  }
  const ahead: [number, number][] = [best.q, ...line.slice(best.i + 1)];
  let leftM = 0;
  for (let i = 0; i + 1 < ahead.length; i++) leftM += metresApart(at(ahead[i]!), at(ahead[i + 1]!));
  return { offM: line.length > 1 ? best.d : Infinity, leftM, ahead };
}

/** Farther from the road than this he has taken another one: ask again. */
const OFF_ROAD_M = 150;
/** …but never more often than this: every question to Google is counted. */
const ASK_AGAIN_MS = 90_000;
/** where no road was found the question is repeated seldom */
const NOTHING_MS = 5 * 60_000;

/** One question lasts for the whole way, as long as he stays on that road. `last` = what was asked and when; `id` = this trip, step and map. */
export function askRoad(last: { for: string; at: number }, id: string, road: RoadRoute | null | undefined, p: MapPoint, now = Date.now()): boolean {
  if (last.for !== id) return true;
  if (road?.kind !== 'ROAD') return now - last.at >= NOTHING_MS;
  return now - last.at >= ASK_AGAIN_MS && onRoad(road.line, p).offM > OFF_ROAD_M;
}

/** Minutes and km still to go; null while nothing honest can be said (no road, or he is not on it). */
export function etaOf(r: RoadRoute | null | undefined, p: MapPoint): { min: number; km: number; ahead: [number, number][] } | null {
  if (!r || r.kind !== 'ROAD' || !r.roadM || r.durationS === null) return null;
  const o = onRoad(r.line, p);
  if (o.offM > OFF_ROAD_M) return null;
  const whole = onRoad(r.line, { lng: r.line[0]![0], lat: r.line[0]![1] }).leftM || r.roadM;
  const share = Math.min(1, o.leftM / whole);
  return { min: Math.max(1, Math.round((r.durationS * share) / 60)), km: (r.roadM * share) / 1000, ahead: o.ahead };
}

/** ≈ = our own estimate, not a measured road (a ride booked on Google's map keeps no distance of Google's, C253). */
export const rideKm = (r: { distanceM: number; distanceKind: 'ROAD' | 'STRAIGHT' }): string => `${r.distanceKind === 'STRAIGHT' ? '≈ ' : ''}${(r.distanceM / 1000).toFixed(1)}`;
