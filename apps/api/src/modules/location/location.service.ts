import { Inject, Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import { bestFix, checkPoint, googleMapsUrl, pointInMapsUrl, samePoint, type LatLngPoint } from '@fb/shared-types';
import { KNEX } from '../../database/knex.provider';
import { AppError, notFound, rule } from '../../common/errors';
import { haversineKm, roundKm, zoneContains } from '../../common/utils/geo';
import { inIndia } from '../../common/utils/india';
import { SettingsService } from '../settings/settings.service';
import { ServiceAreaService } from '../service-area/service-area.service';
import { AuditService } from '../audit/audit.service';
import type { AuthUser } from '../../common/types';

/**
 * A52 — the location system (MASTER §11). Three things kept apart (§11.6):
 *  DEVICE_FIX     → location_fixes (what the phone said)
 *  DELIVERY_PIN   → addresses.latitude/longitude + pin_source/confirmed (what a person placed and confirmed)
 *                   STORE pickup pin → settings center_lat/lng + store_pin_* (default seller = the shop)
 *  APPROACH_POINT → approach_points (a road point a vehicle can reach; never overwrites a pin)
 * The backend decides; anything the client checked is only for the screen (§11.5).
 */

export type PinSource = 'GPS_CONFIRMED' | 'MAP_PIN' | 'MANUAL' | 'LEGACY';

export interface PinInput {
  lat: number;
  lng: number;
  /** the DEVICE_FIX the GPS suggestion came from, if any */
  deviceFixId?: number | null;
}

export interface PinDecision {
  lat: number;
  lng: number;
  source: PinSource;
  /** only a GPS reading confirmed unmoved keeps its accuracy; a hand-placed pin never gets one (§11.4, C70) */
  accuracyM: number | null;
  deviceFixId: number | null;
}

const POINT_MSG: Record<string, { hi: string; en: string }> = {
  NOT_A_NUMBER: { hi: 'जगह के अंक सही नहीं हैं — नक्शे पर दोबारा पिन लगाएं', en: 'Location is not a valid number — place the pin again' },
  OUT_OF_RANGE: { hi: 'जगह के अंक सही नहीं हैं — नक्शे पर दोबारा पिन लगाएं', en: 'Location is out of range — place the pin again' },
  SWAPPED: { hi: 'अक्षांश और देशांतर उल्टे हैं', en: 'Latitude and longitude are swapped' },
  OUTSIDE_INDIA: { hi: 'यह जगह भारत में नहीं है — नक्शे पर सही जगह पिन लगाएं', en: 'This location is not in India — place the pin at the right place' },
};

/** finite → range → India box → India outline (+5 km). Throws a 400 with a field and a plain message. */
export function assertPointInIndia(p: { lat: unknown; lng: unknown }, field = 'pin'): LatLngPoint {
  const problem = checkPoint(p.lat, p.lng) ?? (inIndia({ lat: p.lat as number, lng: p.lng as number }) ? null : 'OUTSIDE_INDIA');
  if (problem) {
    const m = POINT_MSG[problem];
    throw new AppError('VALIDATION_FAILED', {}, { field, hi: m.hi, data: { code: problem, messageEn: m.en } });
  }
  return { lat: p.lat as number, lng: p.lng as number };
}

@Injectable()
export class LocationService {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    private readonly settings: SettingsService,
    private readonly sa: ServiceAreaService,
    private readonly audit: AuditService,
  ) {}

  async policy(): Promise<{ maxAgeMs: number; thresholdM: number }> {
    return {
      maxAgeMs: (await this.settings.int('gps_max_age_sec', 120)) * 1000,
      thresholdM: await this.settings.int('gps_accuracy_threshold_m', 500),
    };
  }

  /**
   * C188 — Google's short links say nothing by themselves, so they are followed: https to Google Maps addresses only,
   * each hop checked, four at most, and no page is ever read — only the address it points to.
   */
  async fromGoogleLink(raw: string): Promise<{ lat: number; lng: number }> {
    let g = googleMapsUrl(raw);
    if (!g) throw rule('सिर्फ़ Google Maps का लिंक चलेगा', { field: 'url' }, 'Only a Google Maps link is accepted');
    for (let hop = 0; g.short && hop < 4; hop++) {
      const res: Response | null = await fetch(g.url, { redirect: 'manual', signal: AbortSignal.timeout(6000) }).catch(() => null);
      await res?.body?.cancel().catch(() => undefined);
      const to: string | null | undefined = res?.headers.get('location');
      const next: ReturnType<typeof googleMapsUrl> = to ? googleMapsUrl(new URL(to, g.url).href) : null;
      if (!next) throw rule('यह लिंक नहीं खुला — नक्शे पर पिन लगाएं', { field: 'url' }, 'This link did not open — put the pin on the map');
      g = next;
    }
    const p = g.short ? null : pointInMapsUrl(g.url);
    if (!p) throw rule('इस लिंक में सही जगह नहीं है — Google Maps में जगह को दबाकर रखें, पिन लगे तब Share करें', { field: 'url' }, 'This link has no exact spot — press and hold the spot in Google Maps, then share the pin');
    assertPointInIndia(p);
    return p;
  }

  /**
   * DEVICE_FIX. Only a usable reading is kept (fresh, valid, in India, ≤ threshold). A worse one is answered
   * "not usable" and NOT stored — it is never used, not even as a suggestion (§11.4), so there is no reason to keep it.
   */
  async recordFix(
    user: AuthUser,
    b: { lat: number; lng: number; accuracyM: number; capturedAt: number; platform: 'WEB' | 'ANDROID' | 'IOS'; purpose?: 'ADDRESS' | 'STORE' | 'OTHER' },
  ): Promise<{ usable: true; fixId: number; accuracyM: number } | { usable: false; reason: string; accuracyM: number | null }> {
    const now = Date.now();
    const verdict = bestFix([{ lat: b.lat, lng: b.lng, accuracyM: b.accuracyM, at: b.capturedAt }], now, await this.policy());
    if (!verdict.usable) return { usable: false, reason: verdict.reason, accuracyM: verdict.bestAccuracyM };
    if (!inIndia({ lat: b.lat, lng: b.lng })) return { usable: false, reason: 'OUTSIDE_INDIA', accuracyM: null };
    const [id] = await this.db('location_fixes').insert({
      user_id: user.id,
      purpose: b.purpose ?? 'ADDRESS',
      platform: b.platform,
      lat: b.lat,
      lng: b.lng,
      accuracy_m: Math.min(65535, Math.round(b.accuracyM)),
      captured_at: new Date(b.capturedAt),
    });
    return { usable: true, fixId: Number(id), accuracyM: Math.round(b.accuracyM) };
  }

  /**
   * The person placed the pin and pressed "यही सही जगह है". The SERVER decides what it is (C70):
   * exactly on a fresh reading of theirs → GPS_CONFIRMED (keeps that accuracy); anywhere else → MAP_PIN (no accuracy).
   */
  async decidePin(userId: number, pin: PinInput, field = 'pin'): Promise<PinDecision> {
    const p = assertPointInIndia(pin, field);
    if (pin.deviceFixId) {
      const fix = (await this.db('location_fixes').where({ id: pin.deviceFixId, user_id: userId }).first('id', 'lat', 'lng', 'accuracy_m', 'created_at')) as
        | { id: number; lat: string; lng: string; accuracy_m: number; created_at: Date }
        | undefined;
      // someone else's reading, or one from long ago, is simply not linked
      const fresh = fix && Date.now() - new Date(fix.created_at).getTime() <= 24 * 3600_000;
      if (fix && fresh) {
        const unmoved = samePoint(p, { lat: Number(fix.lat), lng: Number(fix.lng) });
        return { lat: p.lat, lng: p.lng, source: unmoved ? 'GPS_CONFIRMED' : 'MAP_PIN', accuracyM: unmoved ? Number(fix.accuracy_m) : null, deviceFixId: Number(fix.id) };
      }
    }
    return { lat: p.lat, lng: p.lng, source: 'MAP_PIN', accuracyM: null, deviceFixId: null };
  }

  // ───────────── STORE pickup pin (default seller "Fatanpur Bazaar") ─────────────

  async storeLocation(): Promise<{ lat: string; lng: string; source: string | null; confirmedAt: string | null; confirmedBy: number | null }> {
    return {
      lat: (await this.settings.raw('center_lat')) ?? '25.7420000',
      lng: (await this.settings.raw('center_lng')) ?? '81.9540000',
      source: (await this.settings.str('store_pin_source', '')) || null,
      confirmedAt: (await this.settings.str('store_pin_confirmed_at', '')) || null,
      confirmedBy: Number(await this.settings.str('store_pin_confirmed_by', '')) || null,
    };
  }

  /**
   * Admin places the shop's pin on the map and confirms. The shop must stay inside at least one active zone
   * (A8.6: a zone that does not contain the shop is invalid). Village distances are derived from the shop,
   * so they are recomputed in the same transaction. Audited.
   */
  async saveStoreLocation(b: { lat: number; lng: number }, actor: AuthUser, ip: string): Promise<unknown> {
    const p = assertPointInIndia(b);
    const zones = await this.sa.zones();
    if (zones.length && !zones.some((z) => zoneContains(z, p))) {
      throw new AppError('BUSINESS_RULE', { reason: 'दुकान की यह जगह किसी भी चालू डिलीवरी क्षेत्र के अंदर नहीं है — पहले क्षेत्र ठीक करें', reasonEn: 'This shop location is outside every active delivery zone — fix the zone first' });
    }
    const before = await this.storeLocation();
    const now = new Date();
    const stamp = new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 19).replace('T', ' ');
    const after = { center_lat: String(b.lat), center_lng: String(b.lng), store_pin_source: 'STORE_CONFIRMED', store_pin_confirmed_at: stamp, store_pin_confirmed_by: String(actor.id) };
    let villages = 0;
    await this.db.transaction(async (trx) => {
      for (const [key, value] of Object.entries(after)) await trx('settings').where({ key }).update({ value, updated_by: actor.id });
      const rows = (await trx('villages').whereNotNull('latitude').select('id', 'latitude', 'longitude')) as { id: number; latitude: string; longitude: string }[];
      for (const v of rows) {
        await trx('villages').where({ id: v.id }).update({ distance_km: roundKm(haversineKm(p, { lat: Number(v.latitude), lng: Number(v.longitude) })) });
      }
      villages = rows.length;
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'location.store_pin', entityType: 'setting', entityId: 'store_pin', before, after: { ...after, villagesRecomputed: villages }, ip }, trx);
    });
    this.settings.invalidate();
    this.sa.invalidate();
    return { saved: true, villagesRecomputed: villages, ...(await this.storeLocation()) };
  }

  // ───────────── APPROACH_POINT ─────────────

  async approachPoints(q: { status?: string; ownerType?: string; ownerId?: number }): Promise<unknown[]> {
    const qb = this.db('approach_points as ap')
      .leftJoin('addresses as a', (j) => j.on('a.id', '=', 'ap.owner_id').andOnVal('ap.owner_type', '=', 'ADDRESS'))
      .leftJoin('villages as v', 'v.id', 'a.village_id')
      .select(
        'ap.id', 'ap.owner_type as ownerType', 'ap.owner_id as ownerId', 'ap.lat', 'ap.lng', 'ap.source', 'ap.status', 'ap.note',
        'ap.created_at as createdAt', 'ap.verified_at as verifiedAt',
        'a.latitude as pinLat', 'a.longitude as pinLng', 'a.line1 as addressLine', 'v.name as villageName', 'v.name_hi as villageNameHi',
      )
      .orderBy('ap.created_at', 'desc')
      .limit(50);
    if (q.status) qb.where('ap.status', q.status);
    if (q.ownerType) qb.where('ap.owner_type', q.ownerType);
    if (q.ownerId) qb.where('ap.owner_id', q.ownerId);
    return qb;
  }

  async addApproachPoint(b: { ownerType: 'ADDRESS' | 'STORE'; ownerId: number; lat: number; lng: number; note?: string | null }, actor: AuthUser, ip: string): Promise<{ id: number }> {
    const p = assertPointInIndia(b);
    if (b.ownerType === 'ADDRESS' && !(await this.db('addresses').where({ id: b.ownerId }).first('id'))) throw notFound();
    const row = { owner_type: b.ownerType, owner_id: b.ownerType === 'STORE' ? 0 : b.ownerId, lat: p.lat, lng: p.lng, source: 'ADMIN', status: 'UNVERIFIED', note: b.note ?? null, created_by: actor.id };
    const id = await this.db.transaction(async (trx) => {
      const [aid] = await trx('approach_points').insert(row);
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'location.approach_add', entityType: 'approach_point', entityId: Number(aid), after: row, ip }, trx);
      return Number(aid);
    });
    return { id };
  }

  async reviewApproachPoint(id: number, status: 'VERIFIED' | 'REJECTED', note: string | null, actor: AuthUser, ip: string): Promise<{ id: number; status: string }> {
    const before = await this.db('approach_points').where({ id }).first();
    if (!before) throw notFound();
    const patch = { status, verified_by: actor.id, verified_at: this.db.fn.now(), ...(note ? { note } : {}) };
    await this.db.transaction(async (trx) => {
      await trx('approach_points').where({ id }).update(patch);
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: `location.approach_${status.toLowerCase()}`, entityType: 'approach_point', entityId: id, before, after: { status, note }, ip }, trx);
    });
    return { id, status };
  }

  /** The approach point a rider should use for an address: the newest VERIFIED one, else none. */
  async verifiedApproachFor(addressId: number, trx?: Knex.Transaction): Promise<number | null> {
    const r = (await (trx ?? this.db)('approach_points').where({ owner_type: 'ADDRESS', owner_id: addressId, status: 'VERIFIED' }).orderBy('verified_at', 'desc').first('id')) as { id: number } | undefined;
    return r ? Number(r.id) : null;
  }

  // ───────────── admin review of customer pins (§11.12) ─────────────

  /** Addresses that need a look: pin never confirmed (LEGACY / old data) or saved outside every zone. Read-only. */
  async pinReview(page: number, perPage: number): Promise<{ items: unknown[]; total: number }> {
    const base = this.db('addresses as a')
      .leftJoin('villages as v', 'v.id', 'a.village_id')
      .whereNull('a.deleted_at')
      .whereNotNull('a.latitude')
      .where((w) => w.whereNull('a.pin_source').orWhere('a.pin_source', 'LEGACY').orWhereNull('a.zone_id'));
    const [{ n }] = (await base.clone().count({ n: '*' })) as { n: number }[];
    const items = await base
      .clone()
      .select(
        'a.id', 'a.latitude as lat', 'a.longitude as lng', 'a.pin_source as pinSource', 'a.pin_confirmed_at as pinConfirmedAt', 'a.gps_accuracy_m as gpsAccuracyM',
        'a.zone_id as zoneId', 'a.line1', 'a.landmark', 'v.name as villageName', 'v.name_hi as villageNameHi', 'a.updated_at as updatedAt',
      )
      .orderBy('a.updated_at', 'desc')
      .limit(perPage)
      .offset((page - 1) * perPage);
    return { items, total: Number(n) };
  }
}
