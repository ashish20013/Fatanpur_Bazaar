import { unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { Inject, Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import { ENV, type Env } from '../../config/config.module';
import { KNEX } from '../../database/knex.provider';
import { notFound } from '../../common/errors';
import { localPhone } from '../../common/utils/phone';
import { mapsUrl } from '../../common/utils/geo';
import { Log } from '../../common/logger';
import { AppError } from '../../common/errors';
import { samePoint, TERMINAL_STATUSES, type AccountHold, type AddressView } from '@fb/shared-types';
import { EXTRA_COLUMNS, extrasRow, extrasView, type ExtrasInput } from './address-extras';
import { SettingsService } from '../settings/settings.service';
import { ServiceAreaService } from '../service-area/service-area.service';
import { IdentityService } from '../identity/identity.service';
import { assertPointInIndia, LocationService, type PinDecision } from '../location/location.service';

export interface AddressInput extends ExtrasInput {
  label?: string;
  receiverName: string;
  phone: string;
  line1?: string | null;
  landmark?: string | null;
  villageId?: number | null;
  areaText?: string | null;
  lat?: number | null;
  lng?: number | null;
  accuracyM?: number | null;
  /** A52 — confirmed map pin (new clients). */
  pin?: { lat: number; lng: number; deviceFixId?: number | null } | null;
  isDefault?: boolean;
}

const HOUSE = ' का घर';
/**
 * C188 (owner 26 Dec) — the house is no longer typed: in a village it is known by the guardian's name, and the pin says
 * where. A line the customer once wrote himself is kept.
 */
function houseLine(b: AddressInput, old?: string): string {
  const typed = b.line1?.trim();
  if (typed && typed.length >= 3) return typed;
  if (old && !old.endsWith(HOUSE)) return old;
  return `${(b.guardianName?.trim() || b.receiverName).slice(0, 200)}${HOUSE}`;
}

@Injectable()
export class UsersService {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    @Inject(ENV) private readonly env: Env,
    private readonly sa: ServiceAreaService,
    private readonly settings: SettingsService,
    private readonly identity: IdentityService,
    private readonly location: LocationService,
  ) {}

  async profile(userId: number): Promise<unknown> {
    const u = await this.db('users').where({ id: userId }).first('id', 'name', 'phone', 'email', 'login_email', 'role', 'language', 'referral_code as referralCode', 'phone_verified as phoneVerified', 'created_at as createdAt');
    const { login_email: login, ...rest } = u as { login_email: string | null; phone: string };
    return { ...rest, phone: localPhone(u.phone), loginEmail: Boolean(login) };
  }

  /** PATCH /users/me — name/email/language only. `role` is not in the schema, so it can't arrive here. */
  async updateProfile(userId: number, b: { name?: string; email?: string | null; language?: 'hi' | 'en' }): Promise<unknown> {
    const patch: Record<string, unknown> = {};
    if (b.name !== undefined) patch.name = b.name;
    if (b.language !== undefined) patch.language = b.language;
    if (Object.keys(patch).length) await this.db('users').where({ id: userId }).update(patch);
    // the address that opens the account changes only with a code (auth/link/mail)
    if (b.email !== undefined) await this.db('users').where({ id: userId }).whereNull('login_email').update({ email: b.email });
    return this.profile(userId);
  }

  async addresses(userId: number, onlyId?: number): Promise<AddressView[]> {
    const q = this.db('addresses as a')
      .leftJoin('villages as v', 'v.id', 'a.village_id')
      .leftJoin('address_area_flags as f', 'f.address_id', 'a.id')
      .leftJoin('address_extras as x', 'x.address_id', 'a.id')
      .where('a.user_id', userId)
      .whereNull('a.deleted_at')
      .orderBy('a.is_default', 'desc')
      .orderBy('a.id', 'desc')
      .select('a.id', 'a.label', 'a.receiver_name as receiverName', 'a.phone', 'a.line1', 'a.landmark', 'a.village_id as villageId', 'v.name as villageName', 'v.name_hi as villageNameHi', 'v.is_active as villageActive', 'a.latitude as lat', 'a.longitude as lng', 'a.distance_km as distanceKm', 'a.is_serviceable as isServiceable', 'a.is_default as isDefault', 'f.area_text as areaText', 'a.pin_source as pinSource', 'a.pin_confirmed_at as pinConfirmedAt')
      .select(EXTRA_COLUMNS.map((c) => `x.${c}`));
    if (onlyId) q.where('a.id', onlyId);
    const rows = (await q) as Record<string, unknown>[];
    return rows.map((r) => {
      const lat = r.lat === null ? null : Number(r.lat);
      const lng = r.lng === null ? null : Number(r.lng);
      return {
        id: Number(r.id),
        label: String(r.label),
        receiverName: String(r.receiverName),
        phone: localPhone(String(r.phone)),
        line1: String(r.line1),
        landmark: (r.landmark as string | null) ?? null,
        villageId: r.villageId === null ? null : Number(r.villageId),
        villageName: (r.villageName as string | null) ?? null,
        villageNameHi: (r.villageNameHi as string | null) ?? null,
        areaText: (r.areaText as string | null) ?? null,
        lat,
        lng,
        distanceKm: r.distanceKm === null ? null : Number(r.distanceKm),
        // Live re-evaluation: a village switched off after saving must also disable the address at checkout.
        isServiceable: Number(r.isServiceable) === 1 && (r.villageId === null || Number(r.villageActive) === 1),
        isDefault: Number(r.isDefault) === 1,
        mapsUrl: mapsUrl(r.lat as string | null, r.lng as string | null),
        pinSource: (r.pinSource as AddressView['pinSource']) ?? null,
        pinConfirmedAt: r.pinConfirmedAt ? new Date(r.pinConfirmedAt as string).toISOString() : null,
        ...extrasView(r),
      };
    });
  }

  /**
   * A8.4(2) — WARN but save. An out-of-area address is saved (the user never re-types the form);
   * it is flagged and disabled at checkout instead.
   */
  async saveAddress(userId: number, id: number | null, b: AddressInput): Promise<AddressView & { serviceability: unknown }> {
    const threshold = await this.settings.int('gps_accuracy_threshold_m', 500);
    /*
     * v2 P2.5b (A52, §11.3/11.6) — a confirmed pin. The server decides its source (C70): on the customer's own fresh
     * GPS reading, unmoved → GPS_CONFIRMED with that accuracy; anything else → MAP_PIN with NO accuracy.
     */
    let pin: PinDecision | null = b.pin ? await this.location.decidePin(userId, b.pin) : null;
    // Editing other fields of an address re-sends the same pin: an UNCHANGED pin keeps how it was confirmed
    // (source, accuracy, confirmed-at) — re-saving must not turn a GPS-confirmed pin into a "hand pin".
    let keepPin: Record<string, unknown> | null = null;
    if (pin && id && !b.pin?.deviceFixId) {
      const old = (await this.db('addresses').where({ id, user_id: userId }).first('latitude', 'longitude', 'pin_source', 'pin_confirmed_at', 'pin_confirmed_by', 'device_fix_id', 'gps_accuracy_m')) as Record<string, unknown> | undefined;
      if (old && old.latitude !== null && old.pin_source && old.pin_source !== 'LEGACY' && samePoint(pin, { lat: Number(old.latitude), lng: Number(old.longitude) })) {
        keepPin = old;
        pin = { ...pin, source: old.pin_source as PinDecision['source'], accuracyM: old.gps_accuracy_m === null ? null : Number(old.gps_accuracy_m), deviceFixId: (old.device_fix_id as number | null) ?? null };
      }
    }
    // Older app builds (C69): lat/lng(/accuracy) without a confirmed pin. Still accepted, marked LEGACY.
    // A hand-placed legacy pin is trusted for the area check but never stored with an accuracy (C70).
    const legacyMapPin = !pin && b.locationMethod === 'MAP_PIN' && typeof b.lat === 'number' && typeof b.lng === 'number';
    const gpsOk = pin !== null || legacyMapPin || (typeof b.lat === 'number' && typeof b.lng === 'number' && typeof b.accuracyM === 'number' && b.accuracyM <= threshold);
    const lat = pin ? pin.lat : gpsOk ? (b.lat as number) : null;
    const lng = pin ? pin.lng : gpsOk ? (b.lng as number) : null;
    if (lat !== null && lng !== null && !pin) assertPointInIndia({ lat, lng });
    const storedAccuracy = pin ? pin.accuracyM : legacyMapPin ? null : typeof b.accuracyM === 'number' ? b.accuracyM : null;
    const checkAccuracy = pin || legacyMapPin ? 0 : (b.accuracyM ?? undefined);
    // Owner rule: every address must tell the rider WHERE — a usable pin, or the route written out.
    if (await this.settings.bool('require_location', true)) {
      const described = (b.directions ?? '').trim().length >= 10;
      if (!gpsOk && !described) throw new AppError('VALIDATION_FAILED', {}, { field: 'directions', hi: 'लोकेशन ज़रूरी है — "मेरी लोकेशन लें" दबाएं, नक्शे पर पिन लगाएं, या आने का रास्ता लिखें' });
    }
    // A placed pin is where the customer said, on purpose → counts as exact FOR THE AREA CHECK only (stored without accuracy).
    const check = await this.sa.check({ villageId: b.villageId ?? undefined, lat: lat ?? b.lat ?? undefined, lng: lng ?? b.lng ?? undefined, accuracyM: checkAccuracy });
    const kept = id ? ((await this.db('addresses').where({ id, user_id: userId }).first('line1', 'landmark')) as { line1: string; landmark: string | null } | undefined) : undefined;
    const row = {
      label: (b.label ?? 'Ghar').slice(0, 40),
      receiver_name: b.receiverName,
      phone: `91${b.phone}`,
      line1: houseLine(b, kept?.line1),
      landmark: b.landmark === undefined ? (kept?.landmark ?? null) : b.landmark,
      village_id: check.village?.id ?? null,
      // Bad GPS is ignored entirely (A8 rule 2) — never stored as if it were a real pin. Coordinates go to the DB
      // exactly as sent; DECIMAL(10,7) is the truth from here on (§11.7).
      latitude: lat,
      longitude: lng,
      gps_accuracy_m: storedAccuracy === null ? null : Math.min(65535, Math.round(storedAccuracy)),
      pin_source: pin ? pin.source : lat !== null ? 'LEGACY' : null,
      pin_confirmed_at: keepPin ? keepPin.pin_confirmed_at : pin ? this.db.fn.now() : null,
      pin_confirmed_by: keepPin ? keepPin.pin_confirmed_by : pin ? userId : null,
      device_fix_id: pin ? pin.deviceFixId : null,
      distance_km: check.distanceKm,
      is_serviceable: check.serviceable ? 1 : 0,
      zone_id: check.zone?.id ?? null,
      check_method: check.method,
    };
    const addressId = await this.db.transaction(async (trx) => {
      let aid = id;
      if (id) {
        const n = await trx('addresses').where({ id, user_id: userId }).whereNull('deleted_at').update(row);
        if (!n) throw notFound();
      } else {
        const [{ n }] = (await trx('addresses').where({ user_id: userId }).whereNull('deleted_at').count({ n: '*' })) as { n: number }[];
        [aid] = await trx('addresses').insert({ ...row, user_id: userId, is_default: Number(n) === 0 || b.isDefault ? 1 : 0 });
        // a new account has no name: the one on his first address is his until he changes it (login asks for the code alone)
        if (Number(n) === 0) await trx('users').where({ id: userId }).where((q) => void q.whereNull('name').orWhere('name', '')).update({ name: String(row.receiver_name).slice(0, 100) });
      }
      if (b.isDefault) {
        await trx('addresses').where({ user_id: userId }).whereNot({ id: aid as number }).update({ is_default: 0 });
        await trx('addresses').where({ id: aid as number }).update({ is_default: 1 });
      }
      if (b.areaText || check.flagNewArea) {
        await trx.raw(
          'INSERT INTO address_area_flags (address_id, area_text, flag_new_area) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE area_text = VALUES(area_text), flag_new_area = VALUES(flag_new_area), reviewed_at = NULL',
          [aid, b.areaText?.slice(0, 200) ?? null, check.flagNewArea ? 1 : 0],
        );
      }
      // The whole service area is one district; whatever the client sends is ignored.
      const district = await this.settings.str('default_district', 'प्रतापगढ़');
      const method = pin ? (pin.source === 'GPS_CONFIRMED' ? 'GPS' : 'MAP_PIN') : (b.locationMethod ?? (gpsOk ? 'GPS' : 'DESCRIBED'));
      const extras = extrasRow({ ...b, district, locationMethod: method });
      await trx.raw(
        `INSERT INTO address_extras (address_id, ${EXTRA_COLUMNS.join(', ')}) VALUES (${EXTRA_COLUMNS.map(() => '?').concat('?').join(', ')})
         ON DUPLICATE KEY UPDATE ${EXTRA_COLUMNS.map((c) => `${c} = VALUES(${c})`).join(', ')}`,
        [aid, ...EXTRA_COLUMNS.map((c) => extras[c])],
      );
      return aid as number;
    });
    this.identity.invalidate(userId);
    const [view] = await this.addresses(userId, addressId);
    return { ...(view as AddressView), serviceability: this.sa.toApi(check) };
  }

  /** C247 — checkout: only the spot changes, everything else written in the address stays as it is. */
  async movePin(userId: number, id: number, pin: NonNullable<AddressInput['pin']>): Promise<AddressView> {
    const [a] = await this.addresses(userId, id);
    if (!a) throw notFound();
    return this.saveAddress(userId, id, { ...a, villageId: a.villageId ?? undefined, areaText: a.areaText ?? undefined, isDefault: undefined, pin });
  }

  async deleteAddress(userId: number, id: number): Promise<void> {
    // Soft delete: orders.address_id is a hard FK and history must survive.
    const n = await this.db('addresses').where({ id, user_id: userId }).whereNull('deleted_at').update({ deleted_at: this.db.fn.now(), is_default: 0 });
    if (!n) throw notFound();
  }

  /**
   * What the customer will lose, shown BEFORE they confirm deletion.
   *
   * ⚠️ A delete button that just works is the wrong design here. Many of these customers are
   * ordering online for the first time; "खाता बंद करें" can be pressed by mistake, and wallet
   * money or a van already on its way are not things to discover afterwards. So the app asks for
   * this first and shows it on the confirmation screen, and the delete itself refuses in exactly
   * the two cases below rather than silently destroying something that matters.
   */
  async deletionPreview(userId: number): Promise<{
    canDelete: boolean;
    blockedReason: string | null;
    holds: AccountHold[];
    activeOrders: number;
    walletBalance: string;
    orders: number;
    addresses: number;
  }> {
    const active = (await this.db('orders')
      .where({ customer_id: userId })
      .whereNotIn('status', [...TERMINAL_STATUSES])
      .count({ n: '*' })
      .first()) as { n: number } | undefined;
    const total = (await this.db('orders').where({ customer_id: userId }).count({ n: '*' }).first()) as { n: number } | undefined;
    const addr = (await this.db('addresses').where({ user_id: userId }).whereNull('deleted_at').count({ n: '*' }).first()) as { n: number } | undefined;
    const wallet = (await this.db('wallets').where({ user_id: userId }).first('balance')) as { balance: string } | undefined;

    const activeOrders = Number(active?.n ?? 0);
    const balance = Number(wallet?.balance ?? 0);
    const holds = await this.openThings(userId, activeOrders, balance);
    const blockedReason = holds[0]?.reason ?? null;

    return {
      canDelete: holds.length === 0,
      blockedReason,
      holds: holds.map((h) => h.code),
      activeOrders,
      walletBalance: balance.toFixed(2),
      orders: Number(total?.n ?? 0),
      addresses: Number(addr?.n ?? 0),
    };
  }

  /** Whatever still ties a customer to the shop: work in progress and money that is his. An account goes only when this is empty. */
  private async openThings(userId: number, activeOrders: number, balance: number): Promise<{ code: AccountHold; reason: string }[]> {
    const holds: { code: AccountHold; reason: string }[] = [];
    if (activeOrders > 0) holds.push({ code: 'ORDERS', reason: `आपका ${activeOrders} ऑर्डर अभी चल रहा है। वह पूरा या रद्द होने के बाद खाता बंद कर सकते हैं।` });
    if (await this.db('bulk_requests').where({ customer_id: userId, status: 'PAID' }).first('id')) holds.push({ code: 'BIG_ORDER', reason: 'आपका एक बड़ा ऑर्डर (भुगतान हो चुका) अभी पहुँचना बाकी है। उसके बाद खाता बंद कर सकते हैं।' });
    if (await this.db('bulk_refunds as f').join('bulk_requests as r', 'r.id', 'f.request_id').where('r.customer_id', userId).whereNot('f.status', 'SENT').first('f.id')) holds.push({ code: 'BIG_ORDER_REFUND', reason: 'आपके बड़े ऑर्डर का पैसा अभी आपको लौटाया जा रहा है। वह पहुँचने के बाद खाता बंद कर सकते हैं।' });
    if (await this.db('rides').where({ customer_id: userId }).whereIn('status', ['SEARCHING', 'ACCEPTED', 'ARRIVED', 'STARTED']).first('id')) holds.push({ code: 'RIDE', reason: 'आपकी एक सवारी अभी चल रही है। उसके पूरा या रद्द होने के बाद खाता बंद कर सकते हैं।' });
    if (await this.db('med_orders').where({ customer_id: userId }).whereIn('status', ['PLACED', 'ACCEPTED', 'OUT']).first('id')) holds.push({ code: 'MEDICINE', reason: 'दवा का एक ऑर्डर (भुगतान हो चुका) अभी पहुँचना बाकी है। उसके मिलने या रद्द होने के बाद खाता बंद कर सकते हैं।' });
    if (await this.db('care_bookings').where({ customer_id: userId }).whereIn('status', ['BOOKED', 'ACCEPTED', 'COMING', 'DONE']).first('id')) holds.push({ code: 'TEST', reason: 'जाँच की एक बुकिंग (भुगतान हो चुका) अभी बाकी है। रिपोर्ट मिलने या रद्द होने के बाद खाता बंद कर सकते हैं।' });
    if (await this.db('deals').where((w) => w.where({ customer_id: userId }).orWhere({ provider_id: userId })).whereIn('status', ['PAID', 'STARTED']).first('id')) holds.push({ code: 'DEAL', reason: 'एक पक्की बुकिंग अभी बाकी है। उसके पूरा या रद्द होने के बाद खाता बंद कर सकते हैं।' });
    if (await this.db('consultations').where({ patient_id: userId, status: 'CONFIRMED' }).first('id')) holds.push({ code: 'CONSULTATION', reason: 'डॉक्टर से आपका परामर्श बुक है। उसके पूरा या रद्द होने के बाद खाता बंद कर सकते हैं।' });
    if (await this.db('subscriptions').where({ user_id: userId }).where((q) => q.where('status', 'ACTIVE').orWhere('refund_status', 'PENDING')).first('id')) holds.push({ code: 'PLAN', reason: 'आपका एक प्लान चल रहा है या उसका पैसा लौटाना बाकी है। उसके बाद खाता बंद कर सकते हैं।' });
    if (await this.db('wallet_withdrawals').where({ user_id: userId, status: 'REQUESTED' }).first('id')) holds.push({ code: 'WITHDRAWAL', reason: 'आपका पैसा बैंक में भेजा जा रहा है। वह पहुँचने के बाद खाता बंद कर सकते हैं।' });
    if (balance > 0) holds.push({ code: 'WALLET', reason: `आपके वॉलेट में ₹${balance.toFixed(2)} बचे हैं। पहले उन्हें किसी ऑर्डर में इस्तेमाल कर लें या बैंक में मंगा लें — खाता बंद होने पर वह पैसा वापस नहीं मिलेगा।` });
    return holds;
  }

  /**
   * Account deletion — Google Play's User Data policy requires this for any app that lets people
   * create an account, and it is the right thing to offer regardless.
   *
   * ⚠️ The row is NOT deleted, and that is deliberate. `orders.customer_id` is a hard foreign key
   * and those orders are tax records the shop has to keep (the privacy policy says so). What is
   * destroyed is everything that identifies the person: the phone number is overwritten, the name,
   * email and photo are cleared, saved addresses and prescription files go, and every session and
   * push token is revoked so no device can act as them again.
   *
   * ⚠️ The phone number is REPLACED, not nulled — the column is NOT NULL and unique, and leaving
   * the real number behind would defeat the entire point of a deletion request. The replacement is
   * derived from the id, so it stays unique and the number itself is gone for good; the same person
   * signing up again later gets a brand-new account.
   */
  async deleteOwnAccount(userId: number, reason: string | null): Promise<{ deleted: true }> {
    const pre = await this.deletionPreview(userId);
    if (!pre.canDelete) throw new AppError('BUSINESS_RULE', { reason: pre.blockedReason ?? 'खाता अभी बंद नहीं हो सकता' });

    const user = (await this.db('users').where({ id: userId }).first('id', 'role')) as { id: number; role: string } | undefined;
    if (!user) throw notFound();
    // Staff accounts are managed by the owner (last-admin lock, active-delivery checks, audit).
    // Letting a rider delete himself from his phone would walk around all of it.
    if (user.role !== 'CUSTOMER') {
      throw new AppError('BUSINESS_RULE', { reason: 'स्टाफ़ खाता यहाँ से बंद नहीं होता — एडमिन से कहें', reasonEn: 'Staff accounts are closed by the admin' });
    }

    await this.erase(userId, reason ?? 'customer requested deletion');
    Log.warn('user.self_deleted', { userId });
    return { deleted: true };
  }

  /** Takes the person out of the account; the caller has made sure nothing is still open. */
  async erase(userId: number, reason: string, partner?: (trx: Knex.Transaction) => Promise<void>): Promise<void> {
    const files: string[] = [];
    await this.db.transaction(async (trx) => {
      await partner?.(trx);
      await trx('users').where({ id: userId }).update({
        phone: `DEL${userId}`,
        name: null,
        email: null,
        login_email: null,
        login_email_at: null,
        avatar_url: null,
        phone_verified: 0,
        status: 'DELETED',
        disabled_at: trx.fn.now(),
        disable_reason: reason.slice(0, 255),
        removal_requested_at: null,
      });
      // Every device loses access immediately — tokens outlive the request otherwise.
      await trx('auth_sessions').where({ user_id: userId }).whereNull('revoked_at').update({ revoked_at: trx.fn.now(), revoke_reason: 'account_deleted' });
      await trx('device_tokens').where({ user_id: userId }).delete();
      await trx('user_shelf').where({ user_id: userId }).delete();
      await trx('list_photos').where({ user_id: userId, status: 'NEW' }).update({ status: 'CLOSED', handled_at: trx.fn.now() }); // the pictures go tonight (list-photos:purge)
      // P11d — open big orders are closed; the place and name go, the money record stays
      await trx('bulk_requests').where({ customer_id: userId }).whereIn('status', ['NEW', 'CONTACTED', 'QUOTED']).update({ status: 'CANCELLED', cancelled_at: trx.fn.now(), cancelled_by_role: 'CUSTOMER', cancel_reason: 'खाता बंद किया' });
      await trx('bulk_requests').where({ customer_id: userId }).update({ ship_name: '-', ship_phone: '-', ship_line1: '-', ship_landmark: null, ship_lat: null, ship_lng: null, note: null });
      await this.eraseTraces(trx, userId, files, Boolean(partner));
      // Health data goes first and completely; the row stays only so the retention cron can see
      // the file was already dealt with.
      files.push(...((await trx('prescriptions').where({ user_id: userId }).whereNull('purged_at').pluck('file_path')) as string[]));
      await trx('prescriptions').where({ user_id: userId }).update({ purged_at: trx.fn.now(), file_path: '' });
    });
    // After the commit: the rows no longer name these files, so nothing else would ever remove them.
    for (const f of files.filter(Boolean)) {
      await unlink(join(this.env.STORAGE_PATH, f)).catch((e: NodeJS.ErrnoException) => e.code !== 'ENOENT' && Log.error('user.delete_file_failed', { userId, err: e.message }));
    }

    /*
     * ⚠️ The guard's 30-second user cache has to be dropped HERE, by hand.
     *
     * JwtAuthGuard re-reads the user from the database on every request, but keeps the answer for
     * 30 seconds. Without this line a customer who just deleted their account could keep using
     * the app for up to half a minute — the access token is still signed and valid, and the cache
     * still says ACTIVE. Thirty seconds is the right trade-off for an admin disabling someone;
     * it is the wrong answer for "I pressed delete and it is still logged in".
     */
    this.identity.invalidate(userId);
  }

  /**
   * C178 — what the "close my account" page and the privacy policy promise: name, number, addresses and places, chats,
   * photos of papers and notifications go everywhere, not only from `users`. Rows that carry money (orders, rides, big
   * orders) stay without the person in them. A doctor's consultation and prescription stay as they are: the doctor has
   * to keep that record. An SOS stays: it is a safety record.
   */
  private async eraseTraces(trx: Knex.Transaction, userId: number, files: string[], keepPapers: boolean): Promise<void> {
    const own = trx('addresses').where({ user_id: userId }).select('id');
    await trx('address_extras').whereIn('address_id', own.clone()).delete();
    await trx('address_area_flags').whereIn('address_id', own.clone()).delete();
    await trx('addresses').where({ user_id: userId }).update({ receiver_name: '-', phone: '-', line1: '-', landmark: null, latitude: null, longitude: null, distance_km: null, gps_accuracy_m: null, device_fix_id: null, is_default: 0, deleted_at: trx.raw('COALESCE(deleted_at, NOW())') });
    await trx('orders').where({ customer_id: userId }).update({ ship_name: '-', ship_phone: '-', ship_line1: '-', ship_landmark: null, ship_lat: null, ship_lng: null, customer_note: null });
    await trx('ride_locations').whereIn('ride_id', trx('rides').where({ customer_id: userId }).select('id')).delete();
    await trx('work_ads').where({ worker_id: userId }).update({ archived_at: trx.fn.now(), about: null });
    await trx('med_orders').where({ customer_id: userId }).whereIn('status', ['OPEN', 'TAKEN', 'UNPAID']).update({ status: 'CANCELLED', cancelled_at: trx.fn.now(), cancelled_by_role: 'SYSTEM', cancel_reason: 'खाता बंद हुआ' });
    await trx('med_orders').where({ customer_id: userId }).update({ ship_name: '-', ship_line1: '-', ship_landmark: null, ship_lat: null, ship_lng: null, note: null });
    const tests = trx('care_bookings').where({ customer_id: userId }).select('id');
    files.push(...((await trx('care_reports').whereIn('booking_id', tests.clone()).pluck('file_path')) as string[]));
    await trx('care_reports').whereIn('booking_id', tests.clone()).delete();
    await trx('care_bookings').where({ customer_id: userId, status: 'UNPAID' }).update({ status: 'CANCELLED', cancelled_at: trx.fn.now(), cancelled_by_role: 'SYSTEM', cancel_reason: 'खाता बंद हुआ' });
    await trx('care_bookings').where({ customer_id: userId }).update({ patient_name: '-', patient_age: 0, patient_sex: 'O', ship_name: null, ship_line1: null, ship_landmark: null, ship_lat: null, ship_lng: null, note: null });
    await trx('deals').where({ customer_id: userId }).update({ pickup_lat: null, pickup_lng: null, pickup_label: null, drop_lat: null, drop_lng: null, drop_label: null, note: null });
    await trx('deals').where((w) => w.where({ customer_id: userId }).orWhere({ provider_id: userId })).whereIn('status', ['TALK', 'AGREED']).update({ status: 'CANCELLED', cancelled_at: trx.fn.now(), cancelled_by_role: 'SYSTEM', cancel_reason: 'खाता बंद हुआ' });
    await trx('rides').where({ customer_id: userId }).update({ pickup_lat: 0, pickup_lng: 0, pickup_label: '-', pickup_fix_id: null, drop_lat: 0, drop_lng: 0, drop_label: '-', passenger_note: null, last_lat: null, last_lng: null });
    await trx('location_fixes').where({ user_id: userId }).delete();

    await trx('conversation_messages').whereIn('conversation_id', trx('conversations').where({ user_id: userId }).select('id')).delete();
    await trx('conversations').where({ user_id: userId }).update({ last_preview: null, status: 'CLOSED' });
    await trx('support_messages').whereIn('thread_id', trx('support_threads').where({ user_id: userId }).select('id')).delete();
    await trx('support_threads').where({ user_id: userId }).update({ last_preview: null, status: 'CLOSED' });

    // C273 — what he put on the notice board goes with him, and so do his talks about land
    const photos = (await trx('board_posts').where({ created_by: userId }).whereNotNull('photo_url').select('photo_url', 'photo_url_sm')) as { photo_url: string; photo_url_sm: string }[];
    files.push(...photos.flatMap((p) => [p.photo_url, p.photo_url_sm]).map((url) => url.replace(this.env.PUBLIC_UPLOAD_URL, 'uploads')));
    await trx('board_posts').where({ created_by: userId }).delete();
    await trx('board_posters').where({ user_id: userId }).delete();
    await trx('board_votes').where({ user_id: userId }).delete();
    await trx('conversation_messages').whereIn('conversation_id', trx('conversations').where({ partner_id: userId, kind: 'LAND' }).select('id')).delete();
    await trx('conversations').where({ partner_id: userId, kind: 'LAND' }).update({ last_preview: null, status: 'CLOSED' });

    await trx('wallet_withdrawals').where({ user_id: userId }).update({ dest_enc: null, dest_hint: '-' });
    await trx('push_subscriptions').where({ user_id: userId }).delete();
    await trx('notifications').where({ user_id: userId }).delete();
    await trx('stock_alerts').where({ user_id: userId }).delete();
    await trx('cart_items').whereIn('cart_id', trx('carts').where({ user_id: userId }).select('id')).delete();
    await trx('search_logs').where({ user_id: userId }).update({ user_id: null });
    await trx('enquiries').where({ user_id: userId }).update({ name: null, village: null });
    await trx('service_area_requests').where({ user_id: userId }).update({ phone: null, latitude: null, longitude: null });

    // A partner's papers belong to the business record (tax, food and drug licences) and stay with it.
    if (keepPapers) return;
    files.push(...((await trx('kyc_documents').where({ user_id: userId }).pluck('file_path')) as string[]));
    await trx('kyc_documents').where({ user_id: userId }).delete();
    await trx('partner_applications').where({ user_id: userId, status: 'PENDING' }).update({ status: 'WITHDRAWN' });
    await trx('partner_applications').where({ user_id: userId }).update({ full_name: '-', village_text: '-', shop_address: null, gstin: null, fssai: null, aadhaar_last4: null, pin_lat: null, pin_lng: null, bank_enc: null, bank_last4: null, bank_ifsc: null, about: null, ip_address: null, doctor_reg_no: null });
  }
}
