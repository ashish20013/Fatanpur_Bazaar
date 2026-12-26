import { legacyPositive, resolveArea, type AreaLevel } from '@fb/shared-types';
import { haversineKm, roundKm, zoneContains, type LatLng, type ZoneShape } from '../common/utils/geo';

/**
 * A8.3 decision matrix. Pure: callers load villages/zones/settings and pass them in.
 *
 * Three rules that must never break:
 *  1. An ACTIVE village always wins — GPS "6.3 km" does not block a listed village.
 *  2. Bad GPS (accuracy > threshold, or none) never blocks — it asks for a village instead.
 *  3. Outside ≠ dead end — callers always get servedAreas + nearestServedKm for the sorry screen.
 */
export interface VillageForCheck {
  id: number;
  name: string;
  nameHi: string | null;
  isActive: boolean;
  lat: number | null;
  lng: number | null;
  distanceKm: number | null;
  deliveryFee: number; // paise; 0 → fall through to zone/settings
  minOrder: number; // paise; 0 → fall through
  etaMinutes: number; // 0 → fall through
  zoneId: number | null;
  /** A30 — explicit rule columns (rule_*; NULL = from the level above). Paise for money. */
  rules?: AreaLevel;
}
export interface ZoneForCheck extends ZoneShape {
  id: number;
  priority: number;
  deliveryFee: number; // paise (schema: NOT NULL)
  minOrder: number; // paise
  etaMinutes: number;
  /** A30 — explicit rule columns (rule_*). Paise for money. */
  rules?: AreaLevel;
}
export interface ServiceSettings {
  gpsAccuracyThresholdM: number;
  defaultDeliveryFee: number; // paise
  defaultMinOrder: number; // paise
  defaultEtaMinutes: number;
  prepMinutes: number;
  minutesPerKm: number;
  etaBufferMinutes: number;
  store: LatLng;
  /** A31 global COD switch (settings.cod_enabled) — the last level of the area COD rule. */
  codEnabled?: boolean;
}
export interface CheckInput {
  villageId?: number | null;
  /** A30 — ilaka inside the village (its rules win) */
  localityId?: number | null;
  lat?: number | null;
  lng?: number | null;
  accuracyM?: number | null;
}
export type CheckMethod = 'VILLAGE' | 'POLYGON' | 'RADIUS' | 'UNKNOWN';
export type CheckReason =
  | 'VILLAGE_ACTIVE'
  | 'VILLAGE_INACTIVE'
  | 'VILLAGE_UNKNOWN'
  | 'GPS_INSIDE'
  | 'GPS_OUTSIDE'
  | 'GPS_UNRELIABLE'
  | 'NO_INPUT';

export interface CheckResult {
  serviceable: boolean;
  method: CheckMethod;
  reason: CheckReason;
  zone: ZoneForCheck | null;
  village: VillageForCheck | null;
  needsVillagePick: boolean;
  flagNewArea: boolean;
  distanceKm: number | null;
  etaMinutes: number;
  deliveryFee: number;
  minOrder: number;
  /** A30 — COD allowed in this ilaka / gaon / zone (global switch and the rest are A31, in the quote). */
  codEnabled: boolean;
  servedAreas: string[];
  nearestServedKm: number | null;
}

export function findZone(zones: readonly ZoneForCheck[], pt: LatLng): ZoneForCheck | null {
  const ordered = [...zones].sort((a, b) => a.priority - b.priority || a.id - b.id);
  return ordered.find((z) => zoneContains(z, pt)) ?? null;
}

/** A8.8 — never returns NaN/empty ETA: distance may be null (no GPS). */
export function computeEta(distanceKm: number | null, zone: ZoneForCheck | null, village: VillageForCheck | null, s: ServiceSettings): number {
  if (distanceKm !== null && Number.isFinite(distanceKm)) {
    return s.prepMinutes + Math.ceil(distanceKm * s.minutesPerKm) + s.etaBufferMinutes;
  }
  return zone?.etaMinutes || village?.etaMinutes || s.defaultEtaMinutes;
}

/**
 * A30 (v2 P2.5a) — ilaka → gaon → zone → settings, most specific first. Explicit `rule_*` columns use
 * NULL = "from above" and 0 = "nothing" (free / no minimum). The old NOT NULL village columns still count
 * when > 0 (0 there always meant "default"); the matched zone's old value is used as it is (as before).
 */
export function feeAndMin(
  zone: ZoneForCheck | null,
  village: VillageForCheck | null,
  s: ServiceSettings,
  locality: AreaLevel = {},
): { deliveryFee: number; minOrder: number; codEnabled: boolean; etaOverride: number | null } {
  const v = village?.rules ?? {};
  const z = zone?.rules ?? {};
  const deliveryFee = Number(
    resolveArea('deliveryFee', [locality, v, { deliveryFee: legacyPositive(village?.deliveryFee) }, z, zone ? { deliveryFee: zone.deliveryFee } : {}, { deliveryFee: s.defaultDeliveryFee }]),
  );
  const minOrder = Number(
    resolveArea('minOrder', [locality, v, { minOrder: legacyPositive(village?.minOrder) }, z, zone ? { minOrder: zone.minOrder } : {}, { minOrder: s.defaultMinOrder }]),
  );
  const codEnabled = Boolean(resolveArea('codEnabled', [locality, v, z, { codEnabled: true }]));
  // An ETA the admin set explicitly wins over the distance estimate ("admin ka hi chalega", A30).
  const eta = resolveArea('etaMinutes', [locality, v, z]);
  return { deliveryFee, minOrder, codEnabled, etaOverride: eta === null ? null : Math.min(1440, Math.max(1, Number(eta))) };
}

function servedSummary(villages: readonly VillageForCheck[], pt: LatLng | null): { servedAreas: string[]; nearestServedKm: number | null } {
  const active = villages.filter((v) => v.isActive);
  const servedAreas = active.slice(0, 8).map((v) => v.nameHi ?? v.name);
  let nearest: number | null = null;
  if (pt) {
    for (const v of active) {
      if (v.lat === null || v.lng === null) continue;
      const d = haversineKm(pt, { lat: v.lat, lng: v.lng });
      if (nearest === null || d < nearest) nearest = d;
    }
  }
  return { servedAreas, nearestServedKm: nearest === null ? null : roundKm(nearest) };
}

export function checkServiceability(
  input: CheckInput,
  villages: readonly VillageForCheck[],
  zones: readonly ZoneForCheck[],
  s: ServiceSettings,
  locality: AreaLevel = {},
): CheckResult {
  const hasGps = typeof input.lat === 'number' && typeof input.lng === 'number' && Number.isFinite(input.lat) && Number.isFinite(input.lng);
  const pt: LatLng | null = hasGps ? { lat: input.lat as number, lng: input.lng as number } : null;
  // Missing accuracy is treated as unreliable: "location nahi mili" ≠ "aap bahar hain".
  const gpsReliable = pt !== null && typeof input.accuracyM === 'number' && input.accuracyM <= s.gpsAccuracyThresholdM;
  const summary = servedSummary(villages, pt);
  const base = { ...summary, flagNewArea: false, needsVillagePick: false };

  // ── 1. Village chosen → village decides (GPS irrelevant for the verdict) ──
  if (input.villageId) {
    const village = villages.find((v) => v.id === input.villageId) ?? null;
    if (village) {
      const distanceKm =
        pt && gpsReliable
          ? roundKm(haversineKm(s.store, pt))
          : village.distanceKm ?? (village.lat !== null && village.lng !== null ? roundKm(haversineKm(s.store, { lat: village.lat, lng: village.lng })) : null);
      const zone = (village.zoneId !== null ? zones.find((z) => z.id === village.zoneId) : undefined) ?? (village.lat !== null && village.lng !== null ? findZone(zones, { lat: village.lat, lng: village.lng }) : null);
      const { deliveryFee, minOrder, codEnabled, etaOverride } = feeAndMin(zone ?? null, village, s, locality);
      return {
        ...base,
        serviceable: village.isActive,
        method: 'VILLAGE',
        reason: village.isActive ? 'VILLAGE_ACTIVE' : 'VILLAGE_INACTIVE',
        zone: zone ?? null,
        village,
        distanceKm,
        etaMinutes: etaOverride ?? computeEta(village.isActive ? village.distanceKm ?? distanceKm : distanceKm, zone ?? null, village, s),
        deliveryFee,
        minOrder,
        codEnabled,
      };
    }
    // Unknown id falls through to GPS — same as "मेरा गाँव इसमें नहीं है".
  }

  // ── 2. No village: GPS must be present AND accurate, otherwise ask for a village ──
  if (!pt || !gpsReliable) {
    const { deliveryFee, minOrder, codEnabled } = feeAndMin(null, null, s);
    return {
      ...base,
      serviceable: false,
      method: 'UNKNOWN',
      reason: pt ? 'GPS_UNRELIABLE' : input.villageId ? 'VILLAGE_UNKNOWN' : 'NO_INPUT',
      zone: null,
      village: null,
      needsVillagePick: true,
      distanceKm: null,
      etaMinutes: computeEta(null, null, null, s),
      deliveryFee,
      minOrder,
      codEnabled,
    };
  }

  // ── 3. Accurate GPS → zone test ──
  const zone = findZone(zones, pt);
  const distanceKm = roundKm(haversineKm(s.store, pt));
  const { deliveryFee, minOrder, codEnabled, etaOverride } = feeAndMin(zone, null, s);
  const method: CheckMethod = zone ? zone.mode : zones.some((z) => z.mode === 'POLYGON') ? 'POLYGON' : 'RADIUS';
  return {
    ...base,
    serviceable: zone !== null,
    method,
    reason: zone ? 'GPS_INSIDE' : 'GPS_OUTSIDE',
    zone,
    village: null,
    flagNewArea: zone !== null, // served, but the village isn't on our list → admin review
    distanceKm,
    etaMinutes: etaOverride ?? computeEta(distanceKm, zone, null, s),
    deliveryFee,
    minOrder,
    codEnabled,
  };
}
