import { Inject, Injectable, Logger } from '@nestjs/common';
import { CACHE, type ICacheProvider } from '../../common/cache/cache.provider';
import type { RoadRoute } from '@fb/shared-types';
import { onGoogleMap } from '../../common/client';
import { SettingsService } from '../settings/settings.service';
import { MapsService } from './maps.service';

/** A point exactly as stored (DECIMAL strings from the DB); routing never changes or rounds it (MASTER §11.7). */
export type GeoPoint = { lat: string; lng: string };

export type RouteResult = RoadRoute;
/** One person's view of a trip that is on: is he the rider, where is the rider, where is he going (null = nowhere right now). */
export type Leg = { rider: boolean; at: GeoPoint | null; to: 'PICKUP' | 'DROP' | null; target: GeoPoint | null };

/**
 * v2 P5b — one routing contract for the rider's maps (MASTER §11.8, C118).
 *
 * C253 — a screen that shows Google's map gets Google's road while Google is on; it is never stored or cached (their terms).
 * Every other screen, and everybody once Google rests, gets our own setup, chosen in the Global Admin panel
 * (`routing_provider`): STRAIGHT (default — no server needed) or VALHALLA (the shared `geo` service on the internal
 * network, `routing_url`). Any failure, timeout or an unknown answer falls back to the straight line with its label —
 * a route is never invented.
 */
@Injectable()
export class RoutingService {
  private readonly log = new Logger('Routing');

  constructor(
    private readonly settings: SettingsService,
    private readonly maps: MapsService,
    @Inject(CACHE) private readonly cache: ICacheProvider,
  ) {}

  async route(from: GeoPoint, to: GeoPoint): Promise<RouteResult> {
    const a = { lat: Number(from.lat), lng: Number(from.lng) };
    const b = { lat: Number(to.lat), lng: Number(to.lng) };
    const straight: RouteResult = { kind: 'STRAIGHT', by: null, straightM: Math.round(haversineM(a, b)), roadM: null, durationS: null, line: [[a.lng, a.lat], [b.lng, b.lat]] };
    if (onGoogleMap()) {
      const g = await this.maps.road(a, b);
      if (g === 'NONE') return straight;
      if (g) return { ...straight, kind: 'ROAD', by: 'GOOGLE', roadM: g.m, durationS: g.s, line: g.line };
    }
    const [provider, url, timeoutMs, cacheSec] = await Promise.all([
      this.settings.str('routing_provider', 'STRAIGHT'),
      this.settings.str('routing_url', ''),
      this.settings.int('routing_timeout_ms', 2000),
      this.settings.int('routing_cache_sec', 600),
    ]);
    if (provider !== 'VALHALLA' || !/^https?:\/\/[^\s/]+(:\d+)?(\/\S*)?$/.test(url)) return straight;
    const key = `route:v:${from.lat},${from.lng}>${to.lat},${to.lng}`;
    const hit = this.cache.get<RouteResult>(key);
    if (hit) return hit;
    try {
      const road = await this.valhalla(url.replace(/\/$/, ''), a, b, Math.min(Math.max(timeoutMs, 300), 10_000));
      const out: RouteResult = { ...straight, kind: 'ROAD', by: 'OSM', roadM: road.m, durationS: road.s, line: road.line };
      this.cache.set(key, out, Math.max(cacheSec, 0) * 1000);
      return out;
    } catch (e) {
      this.log.warn(`route fell back to straight line: ${(e as Error).message}`);
      return straight;
    }
  }

  private async valhalla(base: string, a: { lat: number; lng: number }, b: { lat: number; lng: number }, timeoutMs: number): Promise<{ m: number; s: number; line: [number, number][] }> {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await fetch(`${base}/route`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        redirect: 'error',
        signal: ctl.signal,
        body: JSON.stringify({
          locations: [{ lat: a.lat, lon: a.lng }, { lat: b.lat, lon: b.lng }],
          costing: 'motorcycle',
          directions_options: { units: 'kilometers' },
          directions_type: 'none',
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const j = (await res.json()) as { trip?: { summary?: { length?: number; time?: number }; legs?: { shape?: string }[] } };
      const len = j.trip?.summary?.length;
      const time = j.trip?.summary?.time;
      const shape = j.trip?.legs?.[0]?.shape;
      if (typeof len !== 'number' || typeof time !== 'number' || typeof shape !== 'string') throw new Error('unexpected answer');
      const line = decodePolyline6(shape);
      if (line.length < 2) throw new Error('empty shape');
      return { m: Math.round(len * 1000), s: Math.round(time), line };
    } finally {
      clearTimeout(timer);
    }
  }
}

export function haversineM(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6_371_000;
  const toRad = (d: number): number => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Valhalla's encoded polyline (precision 6) → [lng, lat] pairs. Used only for drawing the road line. */
export function decodePolyline6(s: string): [number, number][] {
  const out: [number, number][] = [];
  let i = 0;
  let lat = 0;
  let lng = 0;
  const next = (): number => {
    let result = 0;
    let shift = 0;
    let byte: number;
    do {
      if (i >= s.length) throw new Error('bad polyline');
      byte = s.charCodeAt(i++) - 63;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20);
    return result & 1 ? ~(result >> 1) : result >> 1;
  };
  while (i < s.length) {
    lat += next();
    lng += next();
    out.push([lng / 1e6, lat / 1e6]);
  }
  return out;
}
