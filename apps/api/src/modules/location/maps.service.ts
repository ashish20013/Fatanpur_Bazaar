import { Inject, Injectable, Logger } from '@nestjs/common';
import type { MapAdminStatus, MapMode, MapOpen, MapReason, MapSku, MapUsage } from '@fb/shared-types';
import { ENV, type Env } from '../../config/config.module';
import { SettingsService } from '../settings/settings.service';

type SwitchState = { mode: MapMode; reason: MapReason | null; until: number | null; monthEnds: number; usage: MapUsage[] };
export type MapNow = { mode: MapMode; reason: MapReason | null; until: number | null };
export type Road = { m: number; s: number; line: [number, number][] };
type P = { lat: number; lng: number };

const STATE_MS = 5_000;
const KEYS = ['google_maps_web_key', 'google_maps_android_key'] as const;
/** Only basic road data: distance, time, line. A wider mask would be a dearer service with a much smaller free share. */
const FIELDS = 'routes.distanceMeters,routes.duration,routes.polyline.geoJsonLinestring';

/**
 * C253 (owner 29 Dec) — Google's map first, our own OpenStreetMap setup when the free share is nearly used.
 *
 * The counting is done by ONE shared service on the server (`mapswitch`, infra/shared/georoute): Google's free share belongs to
 * the billing account, so every project asks there before each use. Anything unclear — no answer, a missing key, a refusal —
 * means OSM. While one is on, nothing of the other is used: picture, road and navigation follow the same answer.
 */
@Injectable()
export class MapsService {
  private readonly log = new Logger('Maps');
  /** Live and staging count apart, both against the same common share. */
  private readonly project: string;
  private readonly google: string;
  private cached: { at: number; v: Promise<SwitchState | null> } | null = null;

  constructor(
    private readonly settings: SettingsService,
    @Inject(ENV) env: Env,
  ) {
    this.project = (new URL(env.ALLOWED_ORIGINS[0] ?? 'http://local').hostname.replace(/[^a-z0-9]+/gi, '-').toLowerCase() || 'local').slice(0, 40);
    this.google = (env.NODE_ENV !== 'production' && process.env.GOOGLE_ROUTES_URL) || 'https://routes.googleapis.com';
  }

  // ── which map ──
  async now(): Promise<MapNow> {
    const off = (reason: MapReason): MapNow => ({ mode: 'OSM', reason, until: null });
    if ((await this.settings.str('map_mode', 'AUTO')) !== 'AUTO') return off('OFF');
    const k = await this.keys();
    if (!k.web || !k.android || !k.server) return off('KEYS');
    const s = await this.state();
    return s ? { mode: s.mode, reason: s.reason, until: s.until } : off('SWITCH');
  }

  async keys(): Promise<MapAdminStatus['keys']> {
    const [web, android] = await Promise.all(KEYS.map((k) => this.settings.str(k, '')));
    return { web: Boolean(web), android: Boolean(android), server: await this.settings.hasSecret('google_maps_server_key') };
  }

  /** The website is about to make a new Google map: counted first, and the key is given only with a yes. */
  async open(): Promise<MapOpen> {
    if ((await this.now()).mode !== 'GOOGLE' || !(await this.take('web_map'))) return { mode: 'OSM' };
    return { mode: 'GOOGLE', key: await this.settings.str('google_maps_web_key', '') };
  }

  // ── road ──
  /** 'NONE' = Google knows no road between the two; null = Google is not to be used (any more) for this question. */
  async road(a: P, b: P): Promise<Road | 'NONE' | null> {
    if ((await this.now()).mode !== 'GOOGLE') return null;
    for (let i = 0; i < 2; i++) {
      if (!(await this.take('routes'))) return null;
      try {
        return await this.ask(a, b);
      } catch (e) {
        const kind = e instanceof Refused ? e.kind : 'DOWN';
        this.log.warn(`Google route: ${kind} ${(e as Error).message}`);
        // one hiccup is asked again; a refusal, or a second hiccup, moves everything to OSM for a while
        if (kind === 'DOWN' && i === 0) continue;
        await this.failed('routes', kind);
        return null;
      }
    }
    return null;
  }

  private async ask(a: P, b: P): Promise<Road | 'NONE'> {
    const at = (p: P): unknown => ({ location: { latLng: { latitude: p.lat, longitude: p.lng } } });
    const res = await fetch(`${this.google}/directions/v2:computeRoutes`, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(Math.min(Math.max(await this.settings.int('routing_timeout_ms', 2000), 1500), 10_000)),
      headers: { 'content-type': 'application/json', 'x-goog-api-key': await this.settings.secret('google_maps_server_key'), 'x-goog-fieldmask': FIELDS },
      body: JSON.stringify({ origin: at(a), destination: at(b), travelMode: 'DRIVE', routingPreference: 'TRAFFIC_UNAWARE', polylineEncoding: 'GEO_JSON_LINESTRING' }),
    });
    if (res.status === 429) throw new Refused('QUOTA', '429');
    // a wrong key is answered with 400, a key locked to another address or a service not switched on with 403
    if ([400, 401, 403].includes(res.status)) throw new Refused('DENIED', String(res.status));
    if (!res.ok) throw new Error(String(res.status));
    const r = ((await res.json()) as { routes?: { distanceMeters?: number; duration?: string; polyline?: { geoJsonLinestring?: { coordinates?: [number, number][] } } }[] }).routes?.[0];
    if (!r) return 'NONE';
    const line = r.polyline?.geoJsonLinestring?.coordinates;
    const s = Number.parseInt(r.duration ?? '', 10);
    if (typeof r.distanceMeters !== 'number' || !Number.isFinite(s) || !line || line.length < 2) throw new Error('unexpected answer');
    return { m: r.distanceMeters, s, line };
  }

  // ── the shared counter ──
  private async take(sku: MapSku): Promise<boolean> {
    const [percent, day] = await Promise.all([this.settings.int('map_switch_percent', 90), this.settings.int('map_day_limit', 1800)]);
    const r = await this.call<{ ok: boolean }>('/v1/take', { sku, percent, day });
    if (!r?.ok) this.cached = null;
    return r?.ok === true;
  }
  private async failed(sku: MapSku, kind: 'QUOTA' | 'DENIED' | 'DOWN'): Promise<void> {
    await this.call('/v1/fail', { sku, kind });
    this.cached = null;
  }
  async raise(sku: MapSku, used: number): Promise<boolean> {
    const r = await this.call('/v1/raise', { sku, used });
    this.cached = null;
    return r !== null;
  }
  async resume(): Promise<boolean> {
    const r = await this.call('/v1/resume', {});
    this.cached = null;
    return r !== null;
  }
  private state(): Promise<SwitchState | null> {
    if (!this.cached || Date.now() - this.cached.at > STATE_MS) this.cached = { at: Date.now(), v: this.call<SwitchState>('/v1/state', null) };
    return this.cached.v;
  }

  private async call<T>(path: string, body: Record<string, unknown> | null): Promise<T | null> {
    const base = (await this.settings.str('map_switch_url', '')).replace(/\/$/, '');
    if (!base) return null;
    try {
      const res = await fetch(body ? base + path : `${base}${path}?project=${this.project}`, {
        signal: AbortSignal.timeout(1500),
        redirect: 'error',
        ...(body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ project: this.project, ...body }) } : {}),
      });
      return res.ok ? ((await res.json()) as T) : null;
    } catch {
      return null;
    }
  }

  // ── for the owner ──
  async status(): Promise<MapAdminStatus> {
    this.cached = null;
    const [now, s, keys, tiles, road] = await Promise.all([this.now(), this.state(), this.keys(), this.settings.str('map_tile_url', ''), this.settings.str('routing_provider', 'STRAIGHT')]);
    const iso = (ms: number | null | undefined): string | null => (ms ? new Date(ms).toISOString() : null);
    const host = URL.canParse(tiles) ? new URL(tiles).host : '';
    return { mode: now.mode, reason: now.reason, until: iso(now.until), monthEnds: iso(s?.monthEnds), switchOk: s !== null, usage: s?.usage ?? [], keys, backup: { tiles: host, road: road === 'VALHALLA' ? 'VALHALLA' : 'STRAIGHT' } };
  }

  /** Two real points near the bazaar, one counted question: does the server's key work? */
  async test(): Promise<{ ok: boolean; m: number | null; why: string | null }> {
    if (!(await this.settings.hasSecret('google_maps_server_key'))) return { ok: false, m: null, why: 'KEYS' };
    if (!(await this.take('routes'))) return { ok: false, m: null, why: (await this.state())?.reason ?? 'SWITCH' };
    const lat = Number(await this.settings.str('center_lat', '25.7420')) || 25.742;
    const lng = Number(await this.settings.str('center_lng', '81.9540')) || 81.954;
    try {
      const r = await this.ask({ lat, lng }, { lat: lat + 0.02, lng: lng + 0.02 });
      return { ok: true, m: r === 'NONE' ? null : r.m, why: null };
    } catch (e) {
      return { ok: false, m: null, why: e instanceof Refused ? `GOOGLE_${e.kind}` : 'GOOGLE_DOWN' };
    }
  }

  /** One small OSM picture a day: if our second map stops working we should know before it is needed. */
  async backupTileOk(): Promise<boolean> {
    const url = (await this.settings.str('map_tile_url', '')).replace('{z}', '14').replace('{x}', '11921').replace('{y}', '6973').replace('{s}', 'a');
    if (!url) return false;
    for (let i = 0; i < 2; i++) {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(8000), headers: { 'user-agent': `${this.project} map check`, referer: 'https://fatanpurbazaar.com/' } });
        if (res.ok && (res.headers.get('content-type') ?? '').startsWith('image/')) return true;
      } catch {
        // asked once more below
      }
    }
    return false;
  }
}

class Refused extends Error {
  constructor(
    readonly kind: 'QUOTA' | 'DENIED',
    why: string,
  ) {
    super(why);
  }
}
