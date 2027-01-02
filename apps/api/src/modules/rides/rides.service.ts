import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type { Knex } from 'knex';
import { RIDE_VEHICLE_KINDS, quietEnds, type RideOptionsView, type RideQuote, type RideStatus, type RideVehicleKind, type RideView, type RiderRideView } from '@fb/shared-types';
import { KNEX } from '../../database/knex.provider';
import { ENV, type Env } from '../../config/config.module';
import { AppError, conflict, notFound } from '../../common/errors';
import { fromPaise, percentOf, toPaise } from '../../common/utils/money';
import { signToken, verifyToken } from '../../common/utils/hash';
import { fourDigitCode } from '../../common/utils/ids';
import { istDate, istYmd, toSqlDateTime } from '../../common/utils/time';
import type { AuthUser } from '../../common/types';
import { Log } from '../../common/logger';
import { AuditService } from '../audit/audit.service';
import { CronService } from '../jobs/cron.service';
import { EscalationsService } from '../escalations/escalations.service';
import { RingsService } from '../escalations/rings.service';
import { LocationService, assertPointInIndia } from '../location/location.service';
import { RoutingService, haversineM, type Leg, type RouteResult } from '../location/routing.service';
import { NotificationService } from '../notifications/notification.service';
import { PaymentsService } from '../payments/payments.service';
import { ServiceAreaService } from '../service-area/service-area.service';
import { SettingsService } from '../settings/settings.service';
import { TrackingGateway } from '../tracking/tracking.gateway';
import { WalletService } from '../wallet/wallet.service';
import { DEFAULT_TRACK_CONFIG, evaluatePing, newTrackState, type TrackState } from '../../domain/tracking-filter';
import { inIndia } from '../../common/utils/india';
import { RideVehiclesService } from './ride-vehicles.service';

type Row = Record<string, unknown>;
export const RIDE_PREFIX = 'RD-';
const ACTIVE_RIDER: RideStatus[] = ['ACCEPTED', 'ARRIVED', 'STARTED'];
const rule = (hi: string, en: string, field?: string): AppError => new AppError('BUSINESS_RULE', { reason: hi, reasonEn: en }, field ? { field } : undefined);
const iso = (v: unknown): string | null => (v ? new Date(v as string).toISOString() : null);

export type PointIn = { lat: number; lng: number; label: string };
/** what the fare needs of a route */
type Way = Pick<RouteResult, 'kind' | 'by' | 'straightM' | 'roadM'>;
export type QuoteInput = { kind: RideVehicleKind; pickup: PointIn & { villageId?: number | null }; drop: PointIn; routeToken?: string };
export type BookInput = QuoteInput & { pickupFixId?: number | null; payMethod: 'WALLET' | 'ONLINE'; quotedFare: string; note?: string; /** null = now */ startsAt?: Date | null };

/** Two booked rides of one rider (or one customer) are at least this far apart. */
const APART_MIN = 60;
const rideWhen = (v: unknown): string => new Date(v as string).toLocaleString('hi-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });

/** C300 — a ride booked for later is nobody's work until shortly before its hour: it blocks nothing and shows no position. */
export const rideOnNow = (q: Knex.QueryBuilder, leadMin: number): void => void q.whereRaw("(starts_at IS NULL OR status <> 'ACCEPTED' OR starts_at <= NOW() + INTERVAL ? MINUTE)", [leadMin]);

/**
 * v2 P10b (C161, C163, A69) — bike / auto / taxi rides.
 *
 *  - quote: the server works out the distance (road route when the routing service answers, otherwise straight
 *    line × detour factor, labelled) and the fare = max(min fare, km × rate of that vehicle), rounded UP to a rupee;
 *    the km is never rounded. Pickup must be in our service area, drop anywhere in India up to the max km.
 *  - book: the client's quoted fare must equal the server's again (else 409 — the customer says yes to the new fare);
 *    paid in full first (wallet now, or Cashfree RD-… within a few minutes). Paid → SEARCHING → riders on duty
 *    with a READY vehicle of that kind are rung in turns (C191); the first to take it wins (row lock). Nobody →
 *    escalation to the admin (C152): he assigns a rider or cancels with a full refund — never automatic.
 *  - rider: arrived → customer tells the 4-digit code → started → finished → his share (fare − commission, 0 %
 *    unless set) to his wallet / payout list. He may give a ride back before it starts → it searches again.
 *  - cancel: customer before a rider takes it → full refund; after → refund minus the cancel fee (to the rider);
 *    once started it cannot be cancelled by the customer (customer care). Admin cancel → full refund.
 */
@Injectable()
export class RidesService implements OnModuleInit {
  /** v2 P10c — one filter state per ride (throttle, dedupe, sparse breadcrumbs), like A19 for deliveries */
  private readonly track = new Map<number, TrackState>();

  constructor(
    @Inject(KNEX) private readonly db: Knex,
    @Inject(ENV) private readonly env: Env,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly notify: NotificationService,
    private readonly payments: PaymentsService,
    private readonly wallet: WalletService,
    private readonly cron: CronService,
    private readonly escalations: EscalationsService,
    private readonly rings: RingsService,
    private readonly routing: RoutingService,
    private readonly location: LocationService,
    private readonly area: ServiceAreaService,
    private readonly gateway: TrackingGateway,
    private readonly vehicles: RideVehiclesService,
  ) {}

  onModuleInit(): void {
    this.payments.registerExternal(RIDE_PREFIX, (ref, id, amt) => this.captured(ref, id, amt));
    this.cron.register({ name: 'rides:sweep', schedule: { fast: true }, run: async () => `${await this.sweep()} changed` });
  }

  private async gate(): Promise<void> {
    if (!(await this.settings.feature('rides'))) throw notFound();
  }

  private async kindOn(kind: RideVehicleKind): Promise<{ on: boolean; rate: string }> {
    const k = kind.toLowerCase();
    const [on, rate] = await Promise.all([this.settings.bool(`ride_${k}_enabled`, false), this.settings.str(`ride_rate_${k}_per_km`, '0')]);
    const r = Number(rate);
    return { on: on && Number.isFinite(r) && r > 0, rate: Number.isFinite(r) ? r.toFixed(2) : '0.00' };
  }

  /** Public: what can be booked right now (for the booking page). */
  async options(): Promise<RideOptionsView> {
    const on = await this.settings.feature('rides');
    const kinds: RideOptionsView['kinds'] = [];
    for (const k of RIDE_VEHICLE_KINDS) {
      const x = await this.kindOn(k);
      if (x.on) kinds.push({ kind: k, ratePerKm: x.rate });
    }
    return {
      daysAhead: await this.settings.int('ride_days_ahead', 7),
      on: on && kinds.length > 0,
      kinds: on ? kinds : [],
      minFare: Number(await this.settings.str('ride_min_fare', '20')).toFixed(2),
      maxKm: await this.settings.int('ride_max_km', 40),
      cancelFee: Number(await this.settings.str('ride_cancel_fee', '0')).toFixed(2),
    };
  }

  /**
   * The PIN decides (a confirmed map pin, so its accuracy is not in question): inside our zones / radius, or — village
   * first, like A8 — within `ride_pickup_village_km` of the chosen active village. A village id alone is never enough.
   */
  async pickupServed(p: { lat: number; lng: number }, villageId: number | null): Promise<boolean> {
    if ((await this.area.check({ lat: p.lat, lng: p.lng, accuracyM: 0 })).serviceable) return true;
    if (!villageId) return false;
    const v = (await this.area.villages()).find((x) => x.id === villageId);
    if (!v?.isActive || v.lat === null || v.lng === null) return false;
    return haversineM(p, { lat: Number(v.lat), lng: Number(v.lng) }) <= Math.max(0, await this.settings.num('ride_pickup_village_km', 5)) * 1000;
  }

  /** How long before its hour a booked ride becomes the rider's work. */
  lead(): Promise<number> {
    return this.settings.int('ride_lead_minutes', 30);
  }

  /** Booked rides near this hour: he cannot be in two places. */
  private near(q: Knex.QueryBuilder, at: Date): Knex.QueryBuilder {
    return q.whereNotNull('starts_at').whereRaw('ABS(TIMESTAMPDIFF(MINUTE, starts_at, ?)) < ?', [toSqlDateTime(at), APART_MIN]);
  }

  /** Why this rider cannot take the ride: `ON_RIDE` = he is on another now, `BOOKED` = another one near that hour. */
  private async clash(conn: Knex | Knex.Transaction, riderId: number, startsAt: Date | null): Promise<'ON_RIDE' | 'BOOKED' | null> {
    const mine = (): Knex.QueryBuilder => conn('rides').where({ rider_id: riderId }).whereIn('status', ACTIVE_RIDER);
    const lead = await this.lead();
    const later = startsAt !== null && startsAt.getTime() - Date.now() > lead * 60_000;
    if (!later && (await mine().where((w) => rideOnNow(w, lead)).first('id'))) return 'ON_RIDE';
    return (await this.near(mine(), startsAt ?? new Date()).first('id')) ? 'BOOKED' : null;
  }

  /** Riders who could take a ride of this kind: on duty, vehicle ready, no other ride at that time, not the person booking. */
  private async freeRiders(kind: RideVehicleKind, customerId: number | null, anyDuty = false, startsAt: Date | null = null): Promise<{ riderId: number; vehicleId: number; rideOnly: boolean }[]> {
    const ready = await this.vehicles.readyRiders(kind, undefined, this.db, anyDuty);
    const out: { riderId: number; vehicleId: number; rideOnly: boolean }[] = [];
    for (const x of ready) if (x.riderId !== customerId && !(await this.clash(this.db, x.riderId, startsAt))) out.push(x);
    return out;
  }

  /** Our own estimate of the road from the straight line. */
  private async detour(): Promise<number> {
    return Math.min(3, Math.max(1, Number(await this.settings.str('ride_detour_factor', '1.3')) || 1.3));
  }

  /**
   * C253 — the way is measured once: another vehicle for the same trip and the booking itself come back with our signed
   * note of it, so the fare he saw is the fare he pays even if the map behind it has changed in between.
   */
  private async way(p: { lat: number; lng: number }, d: { lat: number; lng: number }, token?: string): Promise<{ r: Way; token: string }> {
    const ends = `${p.lat},${p.lng}>${d.lat},${d.lng}`;
    const old = token ? verifyToken<Way & { ends: string; till: number }>(token, this.env.APP_SECRET) : null;
    if (old && old.ends === ends && old.till > Date.now()) return { r: old, token: token! };
    const x = await this.routing.route({ lat: String(p.lat), lng: String(p.lng) }, { lat: String(d.lat), lng: String(d.lng) });
    const r: Way = { kind: x.kind, by: x.by, straightM: x.straightM, roadM: x.roadM };
    return { r, token: signToken({ ...r, ends, till: Date.now() + 10 * 60_000 }, this.env.APP_SECRET) };
  }

  async quote(b: QuoteInput, customerId: number | null = null): Promise<RideQuote> {
    await this.gate();
    const k = await this.kindOn(b.kind);
    if (!k.on) throw rule('यह सवारी अभी चालू नहीं है', 'This ride type is not on right now', 'kind');
    const p = assertPointInIndia(b.pickup, 'pickup');
    const d = assertPointInIndia(b.drop, 'drop');
    if (!(await this.pickupServed(p, b.pickup.villageId ?? null))) throw rule('यहाँ से अभी सवारी नहीं मिलती — पिकअप हमारे गाँवों में होना चाहिए', 'Rides are not available from here — the pickup must be in our villages', 'pickup');
    const { r, token } = await this.way(p, d, b.routeToken);
    if (r.straightM < 200) throw rule('पिकअप और छोड़ने की जगह बहुत पास है', 'Pickup and drop are too close', 'drop');
    const distanceM = r.kind === 'ROAD' && r.roadM !== null ? r.roadM : Math.round(r.straightM * (await this.detour()));
    const maxKm = await this.settings.int('ride_max_km', 40);
    if (distanceM > maxKm * 1000) throw rule(`${maxKm} km से लंबी सवारी नहीं`, `No rides longer than ${maxKm} km`, 'drop');
    const minFare = toPaise(Number(await this.settings.str('ride_min_fare', '20')).toFixed(2));
    // fare in paise = metres × (₹/km × 100) / 1000, then up to a whole rupee — integer maths, no float money
    const byKm = Math.ceil((distanceM * toPaise(k.rate)) / 1000 / 100) * 100;
    const fare = Math.max(minFare, byKm);
    return {
      kind: b.kind,
      distanceM,
      straightM: r.straightM,
      distanceKind: r.kind === 'ROAD' && r.roadM !== null ? 'ROAD' : 'STRAIGHT',
      ratePerKm: k.rate,
      minFare: fromPaise(minFare),
      fare: fromPaise(fare),
      routeToken: token,
      ridersOnline: (await this.freeRiders(b.kind, customerId)).length,
    };
  }

  async book(u: AuthUser, b: BookInput): Promise<RideView> {
    const q = await this.quote(b, u.id);
    if (q.fare !== Number(b.quotedFare).toFixed(2)) throw conflict(`किराया बदल गया है — अब ₹${q.fare}। दोबारा देखकर पक्का करें`, { fare: q.fare }, `The fare changed — now ₹${q.fare}. Check and confirm again`);
    if (b.payMethod === 'ONLINE' && !(await this.payments.gatewayReady()).ready) throw new AppError('PAYMENT_METHOD_UNAVAILABLE', { reason: 'ऑनलाइन भुगतान अभी चालू नहीं है — वॉलेट से दें', reasonEn: 'Online payment is not on yet — pay from the wallet' });
    const at = b.startsAt ?? null;
    if (at) await this.assertTime(at);
    const pin = await this.location.decidePin(u.id, { lat: b.pickup.lat, lng: b.pickup.lng, deviceFixId: b.pickupFixId ?? null }, 'pickup');
    const pct = Math.min(50, Math.max(0, Number(await this.settings.str('ride_commission_pct', '0')) || 0));
    const fare = toPaise(q.fare);
    const share = fare - percentOf(fare, pct);
    // C253 — Google's distance is not ours to store: such a ride keeps its fare and our own estimate of the way
    const google = verifyToken<Way>(q.routeToken, this.env.APP_SECRET)?.by === 'GOOGLE';
    const kept = google ? { m: Math.round(q.straightM * (await this.detour())), kind: 'STRAIGHT' } : { m: q.distanceM, kind: q.distanceKind };
    const no = await this.db.transaction(async (trx) => {
      // C165 — one booking at a time per person: lock the person first, then look (a double tap waits here and is refused)
      await trx('users').where({ id: u.id }).forUpdate().first('id');
      const mine = (): Knex.QueryBuilder => trx('rides').where({ customer_id: u.id }).whereIn('status', ['PENDING_PAYMENT', 'SEARCHING', ...ACTIVE_RIDER]);
      if (Number(((await mine().whereNotNull('starts_at').count({ n: '*' })) as { n: number }[])[0]!.n) >= 5) throw conflict('आपकी 5 सवारी पहले से बुक हैं। एक पूरी या रद्द होने पर नई बुक करें', undefined, 'You already have 5 booked rides. Finish or cancel one first');
      const open = await (at ? this.near(mine(), at) : mine().where((w) => w.whereNull('starts_at').orWhere('starts_at', '<=', trx.raw('NOW() + INTERVAL ? MINUTE', [APART_MIN])))).first('ride_number');
      if (open) throw conflict(`आपकी एक सवारी पहले से चल रही है (${String(open.ride_number)})`, { rideNumber: open.ride_number }, `You already have a ride going (${String(open.ride_number)})`);
      await trx.raw('INSERT INTO ride_number_seq (day, n) VALUES (?, LAST_INSERT_ID(1)) ON DUPLICATE KEY UPDATE n = LAST_INSERT_ID(n + 1)', [istDate()]);
      const seq = Number(((await trx.raw('SELECT LAST_INSERT_ID() AS n')) as [{ n: number }[]])[0][0].n);
      const number = `${RIDE_PREFIX}${istYmd()}-${String(seq).padStart(4, '0')}`;
      const paidNow = b.payMethod === 'WALLET';
      if (paidNow) await this.wallet.debit(trx, u.id, fare, 'ORDER_PAYMENT', number, 'सवारी का किराया');
      await trx('rides').insert({
        ride_number: number,
        customer_id: u.id,
        vehicle_kind: b.kind,
        pickup_lat: pin.lat,
        pickup_lng: pin.lng,
        pickup_source: pin.source === 'GPS_CONFIRMED' ? 'GPS_CONFIRMED' : 'MAP_PIN',
        pickup_fix_id: pin.deviceFixId,
        pickup_label: b.pickup.label.trim(),
        pickup_village_id: b.pickup.villageId ?? null,
        drop_lat: b.drop.lat,
        drop_lng: b.drop.lng,
        drop_label: b.drop.label.trim(),
        distance_m: kept.m,
        straight_m: q.straightM,
        distance_kind: kept.kind,
        rate_per_km: q.ratePerKm,
        min_fare: q.minFare,
        fare: q.fare,
        commission_pct: pct.toFixed(2),
        rider_share: fromPaise(share),
        pay_method: b.payMethod,
        amount_paid: paidNow ? q.fare : '0.00',
        status: paidNow ? 'SEARCHING' : 'PENDING_PAYMENT',
        ride_otp: fourDigitCode(),
        passenger_note: b.note?.trim() || null,
        starts_at: at ? toSqlDateTime(at) : null,
        paid_at: paidNow ? trx.fn.now() : null,
        searching_since: paidNow ? trx.fn.now() : null,
      });
      return number;
    });
    await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'ride.book', entityType: 'ride', entityId: no, after: { kind: b.kind, fare: q.fare, distanceM: q.distanceM, pay: b.payMethod, startsAt: at?.toISOString() ?? null } });
    const r = await this.row(no);
    if (r.status === 'SEARCHING') await this.ring(r);
    return this.customerView(await this.row(no));
  }

  async pay(u: AuthUser, no: string, client: 'web' | 'app'): Promise<unknown> {
    await this.gate();
    const r = await this.own(u, no);
    if (r.status !== 'PENDING_PAYMENT') throw conflict('इस सवारी का भुगतान हो चुका है या यह बंद है', undefined, 'This ride is already paid or closed');
    const returnUrl = client === 'app' ? `${this.env.APP_URL}/pay/done?o=${encodeURIComponent(no)}` : `${this.env.APP_URL}/mera/rides/${encodeURIComponent(no)}?check=1`;
    return { ...(await this.payments.externalSession({ ref: no, amount: String(r.fare), userId: u.id, returnUrl })), rideNumber: no };
  }

  async check(u: AuthUser, no: string): Promise<RideView> {
    const r = await this.own(u, no);
    if (r.status === 'PENDING_PAYMENT' || r.status === 'EXPIRED') await this.payments.externalReconcile(no).catch((e) => Log.warn('ride.reconcile_failed', { err: String(e) }));
    return this.customerView(await this.row(no));
  }

  /** Cashfree said paid: in full while waiting → searching; late or short → all of it back to the wallet. */
  private async captured(no: string, gatewayPaymentId: string | null, amountPaise: number | null): Promise<void> {
    const res = await this.db.transaction(async (trx) => {
      const r = (await trx('rides').where({ ride_number: no }).forUpdate().first()) as Row | undefined;
      if (!r) return null;
      if (r.gateway_payment_id && r.gateway_payment_id === String(gatewayPaymentId)) return null;
      if (!(await this.payments.firstSeen(trx, no, gatewayPaymentId, amountPaise))) return null;
      const got = amountPaise ?? 0;
      const fare = toPaise(String(r.fare));
      if (r.paid_at) {
        // C165 — already paid (wallet or an earlier payment): the extra payment goes back whole; the ride's own money is untouched
        if (!gatewayPaymentId || got <= 0) return null;
        await this.wallet.credit(trx, Number(r.customer_id), got, 'ORDER_REFUND', no, 'सवारी: दोबारा आया पैसा वापस');
        return 'back';
      }
      if (r.status === 'PENDING_PAYMENT' && got >= fare) {
        await trx('rides').where({ id: r.id }).update({ status: 'SEARCHING', amount_paid: fromPaise(fare), gateway_payment_id: gatewayPaymentId, paid_at: trx.fn.now(), searching_since: trx.fn.now() });
        // the extra goes back now, so what the ride holds is exactly the fare — a later cancel cannot return it a second time (C165)
        if (got > fare) await this.wallet.credit(trx, Number(r.customer_id), got - fare, 'ORDER_REFUND', no, 'सवारी: ज़्यादा आया पैसा वापस');
        return 'ok';
      }
      await trx('rides').where({ id: r.id }).update({ amount_paid: fromPaise(got), gateway_payment_id: gatewayPaymentId, refunded_amount: fromPaise(got), paid_at: trx.fn.now(), ...(r.status === 'PENDING_PAYMENT' ? { status: 'CANCELLED', cancelled_at: trx.fn.now(), cancelled_by_role: 'SYSTEM', cancel_reason: 'कम भुगतान आया' } : {}) });
      if (got > 0) await this.wallet.credit(trx, Number(r.customer_id), got, 'ORDER_REFUND', no, 'सवारी का पैसा वापस');
      return 'back';
    });
    if (res === 'ok') await this.ring(await this.row(no));
    if (res === 'back') {
      const r = await this.row(no);
      await this.notify.send({ userId: Number(r.customer_id), type: 'ride.refunded', title: 'सवारी का पैसा वॉलेट में', body: `${no}: भुगतान देर से / कम आया — पूरा पैसा आपके वॉलेट में`, linkUrl: `/mera/rides/${no}`, channels: ['IN_APP', 'PUSH'] }).catch(() => undefined);
    }
  }

  private async assertTime(at: Date): Promise<void> {
    const days = await this.settings.int('ride_days_ahead', 7);
    if (days <= 0) throw rule('आगे के लिए बुकिंग अभी बंद है', 'Booking for later is off right now', 'startsAt');
    if (at.getTime() < Date.now() + 30 * 60_000) throw rule('कम से कम 30 मिनट आगे का समय चुनें, या "अभी चाहिए" दबाएँ', 'Choose a time at least 30 minutes from now, or book it for now', 'startsAt');
    if (at.getTime() > Date.now() + days * 86_400_000) throw rule(`${days} दिन से आगे की सवारी बुक नहीं होती`, `Rides can be booked up to ${days} days ahead`, 'startsAt');
  }

  private async ringPlan(): Promise<{ delivery: number; gapDelivery: number; only: number; gapOnly: number }> {
    const [delivery, gapDelivery, only, gapOnly] = await Promise.all([
      this.settings.int('ride_ring_delivery_times', 2),
      this.settings.int('ride_ring_delivery_gap', 2),
      this.settings.int('ride_ring_only_times', 2),
      this.settings.int('ride_ring_only_gap', 1),
    ]);
    return { delivery: Math.max(0, delivery), gapDelivery: Math.max(1, gapDelivery), only: Math.max(0, only), gapOnly: Math.max(1, gapOnly) };
  }

  /**
   * C191, C299 — whose phone rings, and when: our own delivery boys on duty first (twice, 2 minutes apart), then the
   * outside riders (twice, a minute apart), then the admin. A group with nobody free, or where everybody has said
   * "I am busy", is passed over at once. A ride for later, booked at night, begins to ring in the morning. `ring_step` is claimed before ringing, so two runs of the clock never ring twice.
   */
  private async ring(r: Row): Promise<void> {
    const night = r.starts_at ? await this.notify.quietNow() : null;
    if (night) {
      await this.db('rides').where({ id: r.id, status: 'SEARCHING' }).update({ next_ring_at: toSqlDateTime(quietEnds(night) ?? new Date()) });
      return;
    }
    const plan = await this.ringPlan();
    const busy = await this.rings.declined('RIDE', Number(r.id));
    const free = (await this.freeRiders(r.vehicle_kind as RideVehicleKind, Number(r.customer_id), false, r.starts_at ? new Date(r.starts_at as string) : null)).filter((x) => !busy.has(x.riderId));
    const was = Number(r.ring_step);
    let step = was;
    if (step < plan.delivery && !free.some((x) => !x.rideOnly)) step = plan.delivery;
    if (step >= plan.delivery && step < plan.delivery + plan.only && !free.some((x) => x.rideOnly)) step = plan.delivery + plan.only;
    if (step >= plan.delivery + plan.only) return this.escalate(r, step);
    const turnOfDelivery = step < plan.delivery;
    const claimed = await this.db('rides').where({ id: r.id, status: 'SEARCHING', ring_step: was }).update({ ring_step: step + 1, next_ring_at: this.db.raw('NOW() + INTERVAL ? MINUTE', [turnOfDelivery ? plan.gapDelivery : plan.gapOnly]) });
    if (!claimed) return;
    for (const x of free.filter((f) => f.rideOnly !== turnOfDelivery)) {
      await this.notify
        .send({
          userId: x.riderId,
          type: 'ride.offer',
          title: r.starts_at ? `🔔 सवारी: ${rideWhen(r.starts_at)}` : '🔔 नई सवारी',
          body: `${String(r.pickup_label).slice(0, 60)} → ${String(r.drop_label).slice(0, 60)} — पहले लेने वाले को मिलेगी`,
          linkUrl: '/delivery/rides',
          channels: ['IN_APP', 'PUSH'],
          data: { kind: 'ride_offer', rideNumber: String(r.ride_number), ring: '1' },
          dedupeKey: `ride:offer:${String(r.ride_number)}:${x.riderId}:${r.searching_since ? new Date(r.searching_since as string).getTime() : 0}:${step}`,
        })
        .catch(() => undefined);
      this.gateway.emitChat(x.riderId, 'ride.offer', { rideNumber: String(r.ride_number) });
    }
  }

  /** Nobody took it → the admin: give it to a rider, or "all riders busy" (full refund). Once per search. */
  private async escalate(r: Row, step: number): Promise<void> {
    const c = await this.db('rides').where({ id: r.id, status: 'SEARCHING' }).whereNull('escalated_at').update({ escalated_at: this.db.fn.now(), ring_step: step, next_ring_at: null });
    if (!c) return;
    await this.escalations.open('RIDE', { type: 'ride', id: Number(r.id), label: String(r.ride_number) }, 'NO_RIDER', r.searching_since as Date);
    await this.notify
      .sendToPermission('rides.verify', {
        type: 'ride.escalated',
        title: '🔔 सवारी किसी ने नहीं ली',
        body: `${String(r.ride_number)} · ${String(r.pickup_label).slice(0, 60)} — राइडर दें, या "सभी राइडर व्यस्त" दबाकर पैसा लौटाएँ`,
        linkUrl: '/admin/rides',
        channels: ['IN_APP', 'PUSH'],
        data: { kind: 'ride_escalated', rideNumber: String(r.ride_number), ring: '1' },
        dedupeKey: `ride:esc:${String(r.ride_number)}:${r.searching_since ? new Date(r.searching_since as string).getTime() : 0}`,
      })
      .catch(() => undefined);
  }

  // ── customer ──
  async mine(u: AuthUser): Promise<RideView[]> {
    const rows = (await this.db('rides').where({ customer_id: u.id }).orderBy('id', 'desc').limit(50)) as Row[];
    return Promise.all(rows.map((r) => this.customerView(r)));
  }

  async one(u: AuthUser, no: string): Promise<RideView> {
    return this.customerView(await this.own(u, no));
  }

  /** The part of the ride that is on now, for the person who rides or drives it (C253). */
  async leg(u: AuthUser, no: string): Promise<Leg> {
    const r = (await this.db('rides').where({ ride_number: no }).first()) as Row | undefined;
    const rider = Number(r?.rider_id) === u.id;
    if (!r || (!rider && Number(r.customer_id) !== u.id)) throw notFound();
    const to = r.status === 'ACCEPTED' ? 'PICKUP' : r.status === 'STARTED' ? 'DROP' : null;
    const at = r.last_lat !== null && r.last_at ? await this.livePoint(r) : null;
    return { rider, at: at && !at.stale ? at : null, to, target: to === 'PICKUP' ? { lat: String(r.pickup_lat), lng: String(r.pickup_lng) } : { lat: String(r.drop_lat), lng: String(r.drop_lng) } };
  }

  async cancelByCustomer(u: AuthUser, no: string, reason: string | undefined, ip: string): Promise<RideView> {
    const out = await this.db.transaction(async (trx) => {
      const r = (await trx('rides').where({ ride_number: no, customer_id: u.id }).forUpdate().first()) as Row | undefined;
      if (!r) throw notFound();
      if (r.status === 'PENDING_PAYMENT') {
        await trx('rides').where({ id: r.id }).update({ status: 'CANCELLED', cancelled_at: trx.fn.now(), cancelled_by_role: 'CUSTOMER', cancel_reason: reason?.trim() || null });
        return { r, fee: 0 };
      }
      if (!['SEARCHING', 'ACCEPTED', 'ARRIVED'].includes(String(r.status))) throw conflict('यह सवारी अब रद्द नहीं हो सकती — कस्टमर केयर से बात करें', { status: r.status }, 'This ride can no longer be cancelled — talk to customer care');
      const feeSet = toPaise(Number(await this.settings.str('ride_cancel_fee', '0')).toFixed(2));
      const fee = r.status === 'SEARCHING' ? 0 : Math.min(feeSet, toPaise(String(r.amount_paid)));
      await this.closePaid(trx, r, 'CUSTOMER', reason?.trim() || 'ग्राहक ने रद्द की', u.id, ip, fee);
      return { r, fee };
    });
    if (out.r.rider_id) await this.notify.send({ userId: Number(out.r.rider_id), type: 'ride.cancelled', title: 'सवारी रद्द', body: `${no} — ग्राहक ने रद्द की${out.fee ? ` · आपको ₹${fromPaise(out.fee)} मिले` : ''}`, linkUrl: '/delivery/rides', channels: ['IN_APP', 'PUSH'] }).catch(() => undefined);
    this.pushUpdate(await this.row(no));
    return this.customerView(await this.row(no));
  }

  // ── rider ──
  /** Only taking a NEW ride needs the switch; a ride that is on can always be seen, finished and helped (C165). */
  private riderGate(u: AuthUser): void {
    if (u.role !== 'DELIVERY_BOY') throw notFound();
  }

  async riderBoard(u: AuthUser): Promise<{ upcoming: RiderRideView[]; offers: RiderRideView[]; active: RiderRideView | null; history: RiderRideView[]; ready: { kind: RideVehicleKind; vehicleId: number }[]; onDuty: boolean }> {
    this.riderGate(u);
    const prof = await this.db('staff_profiles').where({ user_id: u.id }).first('is_available', 'ride_only');
    const kinds: { kind: RideVehicleKind; vehicleId: number }[] = [];
    for (const k of RIDE_VEHICLE_KINDS) {
      const x = (await this.vehicles.readyRiders(k, u.id))[0];
      if (x) kinds.push({ kind: k, vehicleId: x.vehicleId });
    }
    const lead = await this.lead();
    const taken = (await this.db('rides').where({ rider_id: u.id }).whereIn('status', ACTIVE_RIDER).orderBy('starts_at')) as Row[];
    const later = (r: Row): boolean => r.status === 'ACCEPTED' && r.starts_at !== null && new Date(r.starts_at as string).getTime() > Date.now() + lead * 60_000;
    const activeRow = taken.find((r) => !later(r));
    const on = await this.settings.feature('rides');
    if (!on && !taken.length) throw notFound();
    const firstTurn = (await this.ringPlan()).delivery;
    const offers = on && kinds.length && Number(prof?.is_available) === 1 ? ((await this.db('rides').where({ status: 'SEARCHING' }).whereNot('customer_id', u.id).whereIn('vehicle_kind', kinds.map((k) => k.kind)).whereNotExists(this.db('job_declines as x').whereRaw("x.kind = 'RIDE' AND x.ref_id = rides.id").where('x.user_id', u.id)).where((w) => {
      if (activeRow) w.whereNotNull('starts_at'); // on a ride: only the ones for later
    }).where((w) => {
      // C191 — a ride-only rider sees it once it is his turn
      if (Number(prof?.ride_only) === 1) w.where('ring_step', '>', firstTurn).orWhereNotNull('escalated_at');
    }).orderBy('searching_since', 'asc').limit(20)) as Row[]) : [];
    const history = (await this.db('rides').where({ rider_id: u.id }).whereIn('status', ['COMPLETED', 'CANCELLED']).orderBy('id', 'desc').limit(20)) as Row[];
    return {
      upcoming: await Promise.all(taken.filter(later).map((r) => this.riderActiveView(r))),
      offers: offers.map((r) => this.riderView(r, false)),
      active: activeRow ? await this.riderActiveView(activeRow) : null,
      history: history.map((r) => this.riderView(r, false)),
      ready: kinds,
      onDuty: Number(prof?.is_available) === 1,
    };
  }

  async accept(u: AuthUser, no: string, ip: string): Promise<RiderRideView> {
    await this.gate();
    this.riderGate(u);
    const r = await this.db.transaction(async (trx) => {
      const r = (await trx('rides').where({ ride_number: no }).forUpdate().first()) as Row | undefined;
      if (!r) throw notFound();
      if (r.status !== 'SEARCHING') throw conflict('यह सवारी अब उपलब्ध नहीं है', undefined, 'This ride is no longer available');
      if (Number(r.customer_id) === u.id) throw conflict('अपनी ही बुक की सवारी आप नहीं ले सकते', undefined, 'You cannot take a ride you booked yourself');
      // C165 — lock the rider, so two rides taken at the same moment cannot both succeed
      const prof = await trx('staff_profiles').where({ user_id: u.id }).forUpdate().first('is_available');
      if (Number(prof?.is_available) !== 1) throw rule('पहले ड्यूटी चालू करें', 'Turn duty on first');
      const v = (await this.vehicles.readyRiders(r.vehicle_kind as RideVehicleKind, u.id, trx))[0];
      if (!v) throw rule('आपकी इस तरह की गाड़ी सवारी के लिए तैयार नहीं है — काग़ज़ देखें', 'Your vehicle of this kind is not ready for rides — check its papers');
      const no2 = await this.clash(trx, u.id, r.starts_at ? new Date(r.starts_at as string) : null);
      if (no2 === 'ON_RIDE') throw conflict('पहले चल रही सवारी पूरी करें', undefined, 'Finish your current ride first');
      if (no2) throw conflict('इसी समय के आस-पास आपकी दूसरी सवारी बुक है', undefined, 'You have another ride booked near this time');
      await trx('rides').where({ id: r.id }).update({ status: 'ACCEPTED', rider_id: u.id, vehicle_id: v.vehicleId, accepted_at: trx.fn.now() });
      await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'ride.accept', entityType: 'ride', entityId: no, after: { vehicleId: v.vehicleId }, ip }, trx);
      return r;
    });
    await this.escalations.resolve('RIDE', Number(r.id), 'ACCEPTED', u.id);
    const fresh = await this.row(no);
    const rider = await this.riderInfo(fresh);
    await this.notify.send({ userId: Number(r.customer_id), type: 'ride.accepted', title: r.starts_at ? `सवारी पक्की: ${rideWhen(r.starts_at)}` : 'राइडर आ रहे हैं', body: `${rider?.name ?? 'राइडर'} · ${rider?.vehicleNo ?? ''} — पहुँचने पर अपना 4 अंकों का कोड बताएं`, linkUrl: `/mera/rides/${no}`, channels: ['IN_APP', 'PUSH'] }).catch(() => undefined);
    this.pushUpdate(fresh);
    return this.riderActiveView(fresh);
  }

  /** "I am busy": his phone stays quiet for this ride; when nobody of his group is left the next group rings at once (owner 31 Dec). */
  async decline(u: AuthUser, no: string): Promise<{ ok: true }> {
    this.riderGate(u);
    const r = await this.row(no);
    if (!(await this.vehicles.readyRiders(r.vehicle_kind as RideVehicleKind, u.id)).length) throw notFound();
    if (r.status !== 'SEARCHING') return { ok: true };
    if (!(await this.rings.decline('RIDE', Number(r.id), u.id)) || r.escalated_at) return { ok: true };
    const [plan, busy, free] = await Promise.all([this.ringPlan(), this.rings.declined('RIDE', Number(r.id)), this.freeRiders(r.vehicle_kind as RideVehicleKind, Number(r.customer_id), false, r.starts_at ? new Date(r.starts_at as string) : null)]);
    const outsideTurn = Number(r.ring_step) > plan.delivery;
    if (!free.some((x) => x.rideOnly === outsideTurn && !busy.has(x.riderId))) await this.ring(outsideTurn ? { ...r, ring_step: plan.delivery + plan.only } : { ...r });
    return { ok: true };
  }

  private async myActive(u: AuthUser, no: string, trx: Knex.Transaction): Promise<Row> {
    const r = (await trx('rides').where({ ride_number: no, rider_id: u.id }).forUpdate().first()) as Row | undefined;
    if (!r) throw notFound();
    return r;
  }

  private async assertHour(r: Row): Promise<void> {
    if (r.starts_at && new Date(r.starts_at as string).getTime() > Date.now() + (await this.lead()) * 60_000) throw conflict(`यह सवारी ${rideWhen(r.starts_at)} की है`, { startsAt: iso(r.starts_at) }, 'This ride is for later');
  }

  async arrived(u: AuthUser, no: string): Promise<RiderRideView> {
    this.riderGate(u);
    await this.db.transaction(async (trx) => {
      const r = await this.myActive(u, no, trx);
      if (r.status !== 'ACCEPTED') throw conflict('यह कदम अभी नहीं', { status: r.status }, 'Not at this step');
      await this.assertHour(r);
      await trx('rides').where({ id: r.id }).update({ status: 'ARRIVED', arrived_at: trx.fn.now() });
    });
    const r = await this.row(no);
    await this.notify.send({ userId: Number(r.customer_id), type: 'ride.arrived', title: 'राइडर पहुँच गए', body: `${no} — राइडर को अपना 4 अंकों का कोड बताएं`, linkUrl: `/mera/rides/${no}`, channels: ['IN_APP', 'PUSH'], dedupeKey: `ride:arrived:${no}` }).catch(() => undefined);
    this.pushUpdate(r);
    return this.riderActiveView(r);
  }

  async start(u: AuthUser, no: string, otp: string, ip: string): Promise<RiderRideView> {
    this.riderGate(u);
    await this.db.transaction(async (trx) => {
      const r = await this.myActive(u, no, trx);
      if (!['ACCEPTED', 'ARRIVED'].includes(String(r.status))) throw conflict('यह कदम अभी नहीं', { status: r.status }, 'Not at this step');
      await this.assertHour(r);
      if (otp !== String(r.ride_otp)) throw rule('कोड सही नहीं — ग्राहक से दोबारा पूछें', 'Wrong code — ask the customer again', 'otp');
      await trx('rides').where({ id: r.id }).update({ status: 'STARTED', started_at: trx.fn.now(), arrived_at: r.arrived_at ?? trx.fn.now() });
      await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'ride.start', entityType: 'ride', entityId: no, ip }, trx);
    });
    const r = await this.row(no);
    this.pushUpdate(r);
    return this.riderActiveView(r);
  }

  async complete(u: AuthUser, no: string, ip: string): Promise<RiderRideView> {
    this.riderGate(u);
    await this.db.transaction(async (trx) => {
      const r = await this.myActive(u, no, trx);
      if (r.status !== 'STARTED') throw conflict('सवारी अभी शुरू नहीं हुई', { status: r.status }, 'The ride has not started');
      await trx('rides').where({ id: r.id }).update({ status: 'COMPLETED', completed_at: trx.fn.now() });
      await this.wallet.credit(trx, u.id, toPaise(String(r.rider_share)), 'RIDER_EARNING', no, 'सवारी की कमाई');
      this.forget(Number(r.id));
      await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'ride.complete', entityType: 'ride', entityId: no, after: { share: String(r.rider_share) }, ip }, trx);
    });
    const r = await this.row(no);
    await this.notify.send({ userId: Number(r.customer_id), type: 'ride.completed', title: 'सवारी पूरी हुई', body: `${no} — धन्यवाद! ₹${String(r.fare)}`, linkUrl: `/mera/rides/${no}`, channels: ['IN_APP', 'PUSH'] }).catch(() => undefined);
    this.pushUpdate(r);
    return this.riderView(r, true);
  }

  /** Before starting, the rider may give it back: the ride searches again (the customer keeps his money and his ride). */
  async giveBack(u: AuthUser, no: string, reason: string, ip: string): Promise<{ ok: true }> {
    this.riderGate(u);
    await this.db.transaction(async (trx) => {
      const r = await this.myActive(u, no, trx);
      if (!['ACCEPTED', 'ARRIVED'].includes(String(r.status))) throw conflict('शुरू हुई सवारी वापस नहीं हो सकती', { status: r.status }, 'A started ride cannot be given back');
      this.forget(Number(r.id));
      await trx('rides').where({ id: r.id }).update({ status: 'SEARCHING', rider_id: null, vehicle_id: null, accepted_at: null, arrived_at: null, searching_since: trx.fn.now(), escalated_at: null, ring_step: 0, next_ring_at: null, last_lat: null, last_lng: null, last_accuracy_m: null, last_at: null });
      await this.rings.askAgain('RIDE', Number(r.id), u.id, trx);
      await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'ride.give_back', entityType: 'ride', entityId: no, reason, ip }, trx);
    });
    const r = await this.row(no);
    await this.notify.send({ userId: Number(r.customer_id), type: 'ride.searching', title: 'दूसरा राइडर ढूँढ रहे हैं', body: `${no} — पहले वाले राइडर नहीं आ पाएंगे; आपका पैसा सुरक्षित है`, linkUrl: `/mera/rides/${no}`, channels: ['IN_APP', 'PUSH'] }).catch(() => undefined);
    await this.ring(r);
    this.pushUpdate(await this.row(no));
    return { ok: true };
  }

  // ── admin (rides.verify) ──
  async adminList(q: { status?: RideStatus; page: number }): Promise<{ items: unknown[]; total: number }> {
    const base = this.db('rides as r').leftJoin('users as c', 'c.id', 'r.customer_id').leftJoin('users as d', 'd.id', 'r.rider_id');
    if (q.status) base.where('r.status', q.status);
    const [{ n }] = (await base.clone().count({ n: '*' })) as { n: number }[];
    const rows = (await base
      .clone()
      .orderByRaw("FIELD(r.status, 'SEARCHING', 'PENDING_PAYMENT', 'ACCEPTED', 'ARRIVED', 'STARTED') = 0, FIELD(r.status, 'SEARCHING', 'PENDING_PAYMENT', 'ACCEPTED', 'ARRIVED', 'STARTED'), r.id DESC")
      .limit(50)
      .offset((q.page - 1) * 50)
      .select('r.*', 'c.name as customer_name', 'd.name as rider_name')) as Row[];
    return {
      total: Number(n),
      items: rows.map((r) => ({
        rideNumber: String(r.ride_number),
        status: r.status,
        kind: r.vehicle_kind,
        pickupLabel: r.pickup_label,
        dropLabel: r.drop_label,
        distanceM: Number(r.distance_m),
        distanceKind: r.distance_kind,
        fare: String(r.fare),
        riderShare: String(r.rider_share),
        payMethod: r.pay_method,
        amountPaid: String(r.amount_paid),
        refunded: String(r.refunded_amount),
        customerName: (r.customer_name as string | null) ?? null,
        riderName: (r.rider_name as string | null) ?? null,
        searchingSince: iso(r.searching_since),
        escalated: !!r.escalated_at,
        createdAt: iso(r.created_at),
        cancelReason: (r.cancel_reason as string | null) ?? null,
      })),
    };
  }

  /** Riders the admin can hand a waiting ride to (ready vehicle of that kind, not busy); one off duty is marked — call him first. */
  async assignable(no: string): Promise<{ riderId: number; name: string | null; onDuty: boolean }[]> {
    const r = await this.row(no);
    const at = r.starts_at ? new Date(r.starts_at as string) : null;
    const free = await this.freeRiders(r.vehicle_kind as RideVehicleKind, Number(r.customer_id), true, at);
    const duty = new Set((await this.freeRiders(r.vehicle_kind as RideVehicleKind, Number(r.customer_id), false, at)).map((x) => x.riderId));
    if (!free.length) return [];
    const names = (await this.db('users').whereIn('id', free.map((x) => x.riderId)).select('id', 'name')) as { id: number; name: string | null }[];
    return free.map((x) => ({ riderId: x.riderId, name: names.find((n) => Number(n.id) === x.riderId)?.name ?? null, onDuty: duty.has(x.riderId) }));
  }

  async adminAssign(no: string, riderId: number, actor: AuthUser, ip: string): Promise<void> {
    const r = await this.db.transaction(async (trx) => {
      const r = (await trx('rides').where({ ride_number: no }).forUpdate().first()) as Row | undefined;
      if (!r) throw notFound();
      if (r.status !== 'SEARCHING') throw conflict('यह सवारी अब इंतज़ार में नहीं है', { status: r.status }, 'This ride is no longer waiting');
      if (Number(r.customer_id) === riderId) throw conflict('यह सवारी इसी राइडर ने बुक की है', undefined, 'This rider booked the ride himself');
      await trx('staff_profiles').where({ user_id: riderId }).forUpdate().first('user_id');
      const v = (await this.vehicles.readyRiders(r.vehicle_kind as RideVehicleKind, riderId, trx, true))[0];
      if (!v) throw rule('इस राइडर की गाड़ी सवारी के लिए तैयार नहीं है', 'This rider’s vehicle is not ready for rides', 'riderId');
      if (await this.clash(trx, riderId, r.starts_at ? new Date(r.starts_at as string) : null)) throw conflict('यह राइडर दूसरी सवारी पर है', undefined, 'This rider is on another ride');
      await trx('rides').where({ id: r.id }).update({ status: 'ACCEPTED', rider_id: riderId, vehicle_id: v.vehicleId, accepted_at: trx.fn.now() });
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'ride.assign', entityType: 'ride', entityId: no, after: { riderId }, ip }, trx);
      return r;
    });
    await this.escalations.resolve('RIDE', Number(r.id), 'ASSIGNED', actor.id);
    const fresh = await this.row(no);
    await this.notify.send({ userId: riderId, type: 'ride.assigned', title: '🔔 सवारी आपको दी गई', body: `${no} · ${fresh.starts_at ? `${rideWhen(fresh.starts_at)} · ` : ''}${String(fresh.pickup_label).slice(0, 60)}`, linkUrl: '/delivery/rides', channels: ['IN_APP', 'PUSH'], data: { kind: 'ride_offer', rideNumber: no, ring: '1' } }).catch(() => undefined);
    const rider = await this.riderInfo(fresh);
    await this.notify.send({ userId: Number(fresh.customer_id), type: 'ride.accepted', title: fresh.starts_at ? `सवारी पक्की: ${rideWhen(fresh.starts_at)}` : 'राइडर आ रहे हैं', body: `${rider?.name ?? 'राइडर'} · ${rider?.vehicleNo ?? ''}`, linkUrl: `/mera/rides/${no}`, channels: ['IN_APP', 'PUSH'] }).catch(() => undefined);
    this.pushUpdate(fresh);
  }

  async adminCancel(no: string, reason: string, actor: AuthUser, ip: string): Promise<void> {
    const r = await this.db.transaction(async (trx) => {
      const r = (await trx('rides').where({ ride_number: no }).forUpdate().first()) as Row | undefined;
      if (!r) throw notFound();
      if (['COMPLETED', 'CANCELLED', 'EXPIRED'].includes(String(r.status))) throw conflict('यह सवारी पहले ही बंद है', { status: r.status }, 'This ride is already closed');
      if (r.status === 'PENDING_PAYMENT') await trx('rides').where({ id: r.id }).update({ status: 'CANCELLED', cancelled_at: trx.fn.now(), cancelled_by_role: actor.role, cancel_reason: reason });
      else await this.closePaid(trx, r, actor.role, reason, actor.id, ip, 0);
      return r;
    });
    await this.escalations.resolve('RIDE', Number(r.id), 'CANCELLED', actor.id);
    await this.notify.send({ userId: Number(r.customer_id), type: 'ride.cancelled', title: 'सवारी रद्द — पैसा वॉलेट में', body: `${no}: ${reason} — पूरा पैसा आपके वॉलेट में`, linkUrl: `/mera/rides/${no}`, channels: ['IN_APP', 'PUSH'] }).catch(() => undefined);
    if (r.rider_id) await this.notify.send({ userId: Number(r.rider_id), type: 'ride.cancelled', title: 'सवारी रद्द', body: `${no} — एडमिन ने रद्द की`, linkUrl: '/delivery/rides', channels: ['IN_APP'] }).catch(() => undefined);
    this.pushUpdate(await this.row(no));
  }

  /** Paid ride closed: everything back to the customer except `fee`, which goes to the rider who came (never more than was paid). */
  private async closePaid(trx: Knex.Transaction, r: Row, role: string, reason: string, actorId: number, ip: string, fee: number): Promise<void> {
    const paid = toPaise(String(r.amount_paid)) - toPaise(String(r.refunded_amount));
    const back = Math.max(0, paid - fee);
    this.forget(Number(r.id));
    await trx('rides').where({ id: r.id }).update({ status: 'CANCELLED', cancelled_at: trx.fn.now(), cancelled_by_role: role, cancel_reason: reason.slice(0, 255), refunded_amount: fromPaise(toPaise(String(r.refunded_amount)) + back), cancel_fee: fromPaise(fee) });
    if (back > 0) await this.wallet.credit(trx, Number(r.customer_id), back, 'ORDER_REFUND', String(r.ride_number), fee ? 'सवारी रद्द — शुल्क काटकर पैसा वापस' : 'सवारी रद्द — पूरा पैसा वापस', actorId);
    if (fee > 0 && r.rider_id) await this.wallet.credit(trx, Number(r.rider_id), fee, 'RIDER_EARNING', String(r.ride_number), 'सवारी रद्द होने का शुल्क');
    await this.audit.log({ actorId, actorRole: role as never, action: 'ride.cancel', entityType: 'ride', entityId: String(r.ride_number), after: { refunded: fromPaise(back), fee: fromPaise(fee) }, reason, ip }, trx);
  }

  /** Every minute: unpaid bookings expire; a ride still waiting rings the next phones, or goes to the admin (C191). */
  async sweep(): Promise<number> {
    let n = 0;
    const payMin = await this.settings.int('ride_pay_minutes', 15);
    const stale = (await this.db('rides').where({ status: 'PENDING_PAYMENT' }).where('created_at', '<', this.db.raw('NOW() - INTERVAL ? MINUTE', [payMin])).limit(200).pluck('id')) as number[];
    for (const id of stale) {
      const c = await this.db('rides').where({ id, status: 'PENDING_PAYMENT' }).update({ status: 'EXPIRED' });
      n += c;
    }
    const due = (await this.db('rides').where({ status: 'SEARCHING' }).whereNull('escalated_at').where((w) => w.whereNull('next_ring_at').orWhere('next_ring_at', '<=', this.db.fn.now())).limit(100)) as Row[];
    for (const r of due) {
      await this.ring(r);
      n++;
    }
    return n + (await this.bookedClock());
  }

  /** Rides booked for later: both are reminded before the hour, and the admin hears of a rider who has not come. */
  private async bookedClock(): Promise<number> {
    let n = 0;
    const lead = await this.lead();
    const soon = (await this.db('rides').where({ status: 'ACCEPTED' }).whereNull('reminded_at').where('starts_at', '<=', this.db.raw('NOW() + INTERVAL ? MINUTE', [lead])).limit(100)) as Row[];
    for (const r of soon) {
      if (!(await this.db('rides').where({ id: r.id }).whereNull('reminded_at').update({ reminded_at: this.db.fn.now() }))) continue;
      const no = String(r.ride_number);
      await this.notify.send({ userId: Number(r.rider_id), type: 'ride.soon', title: '⏰ सवारी का समय पास है', body: `${rideWhen(r.starts_at)} · ${String(r.pickup_label).slice(0, 80)}`, linkUrl: '/delivery/rides', channels: ['IN_APP', 'PUSH'], data: { kind: 'ride_offer', rideNumber: no, ring: '1', taken: '1' }, dedupeKey: `ride:soon:${no}:r:${Number(r.rider_id)}` }).catch(() => undefined);
      await this.notify.send({ userId: Number(r.customer_id), type: 'ride.soon', title: '⏰ आपकी सवारी आने वाली है', body: `${rideWhen(r.starts_at)} — राइडर को अपना 4 अंकों का कोड बताएं`, linkUrl: `/mera/rides/${no}`, channels: ['IN_APP', 'PUSH'], dedupeKey: `ride:soon:${no}:c` }).catch(() => undefined);
      n++;
    }
    const late = (await this.db('rides').where({ status: 'ACCEPTED' }).whereNull('late_alert_at').where('starts_at', '<', this.db.raw('NOW() - INTERVAL 10 MINUTE')).limit(100)) as Row[];
    for (const r of late) {
      if (!(await this.db('rides').where({ id: r.id }).whereNull('late_alert_at').update({ late_alert_at: this.db.fn.now() }))) continue;
      const no = String(r.ride_number);
      await this.notify.send({ userId: Number(r.rider_id), type: 'ride.late', title: '⚠️ ग्राहक आपका इंतज़ार कर रहे हैं', body: `${no} · ${String(r.pickup_label).slice(0, 80)}`, linkUrl: '/delivery/rides', channels: ['IN_APP', 'PUSH'], data: { kind: 'ride_offer', rideNumber: no, ring: '1', taken: '1' }, dedupeKey: `ride:late:${no}:r` }).catch(() => undefined);
      await this.notify.sendToPermission('rides.verify', { type: 'ride.late', title: '⚠️ राइडर समय पर नहीं पहुँचे', body: `${no} · ${rideWhen(r.starts_at)} — राइडर से बात करें, या रद्द करके पूरा पैसा लौटाएँ`, linkUrl: '/admin/rides', channels: ['IN_APP', 'PUSH'], data: { kind: 'ride_escalated', rideNumber: no, ring: '1' }, dedupeKey: `ride:late:${no}` }).catch(() => undefined);
      n++;
    }
    return n;
  }

  // ── views ──
  private async row(no: string): Promise<Row> {
    const r = (await this.db('rides').where({ ride_number: no }).first()) as Row | undefined;
    if (!r) throw notFound();
    return r;
  }

  private async own(u: AuthUser, no: string): Promise<Row> {
    const r = (await this.db('rides').where({ ride_number: no, customer_id: u.id }).first()) as Row | undefined;
    if (!r) throw notFound();
    return r;
  }

  private async riderInfo(r: Row): Promise<RideView['rider']> {
    if (!r.rider_id) return null;
    const [u, v] = await Promise.all([
      this.db('users').where({ id: r.rider_id }).first('name') as Promise<{ name: string | null } | undefined>,
      r.vehicle_id ? (this.db('ride_vehicles').where({ id: r.vehicle_id }).first('reg_no', 'model', 'colour') as Promise<{ reg_no: string; model: string; colour: string | null } | undefined>) : Promise.resolve(undefined),
    ]);
    return { name: u?.name ?? 'राइडर', vehicleNo: v?.reg_no ?? '', vehicleModel: v?.model ?? '', colour: v?.colour ?? null };
  }

  private async customerView(r: Row): Promise<RideView> {
    const status = r.status as RideStatus;
    const feeSet = Number(await this.settings.str('ride_cancel_fee', '0')).toFixed(2);
    return {
      rideNumber: String(r.ride_number),
      status,
      kind: r.vehicle_kind as RideVehicleKind,
      pickup: { lat: String(r.pickup_lat), lng: String(r.pickup_lng), label: String(r.pickup_label) },
      drop: { lat: String(r.drop_lat), lng: String(r.drop_lng), label: String(r.drop_label) },
      distanceM: Number(r.distance_m),
      distanceKind: r.distance_kind as 'ROAD' | 'STRAIGHT',
      fare: String(r.fare),
      payMethod: r.pay_method as 'WALLET' | 'ONLINE',
      amountPaid: String(r.amount_paid),
      refunded: String(r.refunded_amount),
      ...(['SEARCHING', 'ACCEPTED', 'ARRIVED'].includes(status) ? { otp: String(r.ride_otp) } : {}),
      rider: ACTIVE_RIDER.includes(status) || status === 'COMPLETED' ? await this.riderInfo(r) : null,
      riderAt: ACTIVE_RIDER.includes(status) && r.last_lat !== null && r.last_at ? await this.livePoint(r) : null,
      startsAt: iso(r.starts_at),
      createdAt: iso(r.created_at)!,
      acceptedAt: iso(r.accepted_at),
      startedAt: iso(r.started_at),
      completedAt: iso(r.completed_at),
      cancelledAt: iso(r.cancelled_at),
      cancelReason: (r.cancel_reason as string | null) ?? null,
      canCancel: ['PENDING_PAYMENT', 'SEARCHING', 'ACCEPTED', 'ARRIVED'].includes(status),
      cancelFeeNow: ['ACCEPTED', 'ARRIVED'].includes(status) ? feeSet : '0.00',
    };
  }

  private riderView(r: Row, mine: boolean): RiderRideView {
    return {
      rideNumber: String(r.ride_number),
      status: r.status as RideStatus,
      kind: r.vehicle_kind as RideVehicleKind,
      pickup: { lat: String(r.pickup_lat), lng: String(r.pickup_lng), label: String(r.pickup_label) },
      drop: { lat: String(r.drop_lat), lng: String(r.drop_lng), label: String(r.drop_label) },
      distanceM: Number(r.distance_m),
      distanceKind: r.distance_kind as 'ROAD' | 'STRAIGHT',
      earning: String(r.status === 'CANCELLED' ? r.cancel_fee : r.rider_share),
      ...(mine ? { note: (r.passenger_note as string | null) ?? null } : {}),
      startsAt: iso(r.starts_at),
      createdAt: iso(r.created_at)!,
    };
  }

  private async riderActiveView(r: Row): Promise<RiderRideView> {
    const c = (await this.db('users').where({ id: r.customer_id }).first('name')) as { name: string | null } | undefined;
    return { ...this.riderView(r, true), customerName: c?.name ?? null };
  }

  // ── v2 P10c (C164): live position, SOS ──
  private async livePoint(r: Row): Promise<RideView['riderAt']> {
    const staleSec = await this.settings.int('tracking_stale_seconds', 90);
    const at = new Date(r.last_at as string);
    return { lat: String(r.last_lat), lng: String(r.last_lng), at: at.toISOString(), accuracyM: r.last_accuracy_m === null ? null : Number(r.last_accuracy_m), stale: Date.now() - at.getTime() > staleSec * 1000 };
  }

  /**
   * The rider's phone sends its position while the ride is on (ACCEPTED / ARRIVED / STARTED) — never before or after
   * (§11.13). Same filter as deliveries (A19): outside India, too old, duplicate or too soon → dropped; the last good
   * point is kept on the ride (exact, never rounded) and a sparse breadcrumb (every ~100 m / 60 s) for disputes and SOS.
   */
  async riderLocation(u: AuthUser, no: string, p: { lat: number; lng: number; accuracy?: number; ts: number }): Promise<{ accepted: boolean; reason?: string }> {
    this.riderGate(u);
    const r = (await this.db('rides').where({ ride_number: no, rider_id: u.id }).first('id', 'status', 'customer_id', 'starts_at')) as Row | undefined;
    if (!r) throw notFound();
    if (!ACTIVE_RIDER.includes(r.status as RideStatus)) return { accepted: false, reason: 'NOT_ACTIVE' };
    if (r.starts_at && r.status === 'ACCEPTED' && new Date(r.starts_at as string).getTime() > Date.now() + (await this.lead()) * 60_000) return { accepted: false, reason: 'NOT_YET' };
    if (!inIndia({ lat: p.lat, lng: p.lng })) return { accepted: false, reason: 'OUTSIDE_INDIA' };
    const id = Number(r.id);
    const st = this.track.get(id) ?? newTrackState();
    this.track.set(id, st);
    const v = evaluatePing(st, p, Date.now(), DEFAULT_TRACK_CONFIG);
    if (!v.accept) return { accepted: false, reason: v.reason };
    const acc = typeof p.accuracy === 'number' ? Math.min(65535, Math.max(0, Math.round(p.accuracy))) : null;
    await this.db('rides').where({ id }).update({ last_lat: p.lat, last_lng: p.lng, last_accuracy_m: acc, last_at: this.db.fn.now() });
    if (v.persist) await this.db('ride_locations').insert({ ride_id: id, rider_id: u.id, lat: p.lat, lng: p.lng, accuracy_m: acc, recorded_at: new Date(p.ts) });
    this.gateway.emitChat(Number(r.customer_id), 'ride.location', { rideNumber: no, lat: p.lat, lng: p.lng, weak: v.weakSignal });
    return { accepted: true };
  }

  private forget(rideId: number): void {
    this.track.delete(rideId);
  }

  /** SOS — customer or rider of a ride that is on: customer care + rides.verify get an urgent alert with the last position. */
  async sos(u: AuthUser, no: string, b: { note?: string; lat?: number; lng?: number }, ip: string): Promise<{ ok: true; id: number }> {
    const r = (await this.db('rides').where({ ride_number: no }).first()) as Row | undefined;
    if (!r) throw notFound();
    const role = Number(r.customer_id) === u.id ? 'CUSTOMER' : Number(r.rider_id) === u.id ? 'RIDER' : null;
    if (!role) throw notFound();
    if (!ACTIVE_RIDER.includes(r.status as RideStatus) && r.status !== 'SEARCHING') throw conflict('यह सवारी अब चल नहीं रही — कस्टमर केयर से बात करें', undefined, 'This ride is not on — talk to customer care');
    const here = typeof b.lat === 'number' && typeof b.lng === 'number' && inIndia({ lat: b.lat, lng: b.lng }) ? { lat: b.lat, lng: b.lng } : null;
    const [id] = await this.db('ride_sos').insert({ ride_id: r.id, raised_by: u.id, raised_role: role, note: b.note?.trim().slice(0, 255) || null, lat: here?.lat ?? null, lng: here?.lng ?? null });
    await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'ride.sos', entityType: 'ride', entityId: no, after: { role, sosId: Number(id) }, ip });
    const where = here ? `${here.lat},${here.lng}` : r.last_lat !== null ? `${String(r.last_lat)},${String(r.last_lng)}` : 'जगह नहीं मिली';
    const msg = { type: 'ride.sos', title: '🚨 सवारी SOS', body: `${no} — ${role === 'CUSTOMER' ? 'ग्राहक' : 'राइडर'} ने मदद माँगी · ${where}${b.note ? ` · ${b.note.trim().slice(0, 80)}` : ''}`, linkUrl: '/admin/rides?sos=1', channels: ['IN_APP', 'PUSH'] as ('IN_APP' | 'PUSH')[], dedupeKey: `ride:sos:${String(id)}` };
    await this.notify.sendToPermission('support.manage', msg).catch(() => undefined);
    await this.notify.sendToPermission('rides.verify', { ...msg, dedupeKey: `ride:sos:${String(id)}:r` }).catch(() => undefined);
    this.gateway.emitAlert('ops:orders', 'ride.sos', { rideNumber: no, id: Number(id) });
    return { ok: true, id: Number(id) };
  }

  async sosList(open: boolean): Promise<unknown[]> {
    const q = this.db('ride_sos as s').join('rides as r', 'r.id', 's.ride_id').leftJoin('users as u', 'u.id', 's.raised_by').leftJoin('users as h', 'h.id', 's.handled_by').orderBy('s.id', 'desc').limit(100);
    if (open) q.whereNull('s.handled_at');
    const rows = (await q.select('s.*', 'r.ride_number', 'r.status as ride_status', 'r.last_lat', 'r.last_lng', 'r.last_at', 'u.name as raised_name', 'h.name as handled_name')) as Row[];
    return rows.map((x) => ({
      id: Number(x.id),
      rideNumber: String(x.ride_number),
      rideStatus: x.ride_status,
      role: x.raised_role,
      name: (x.raised_name as string | null) ?? null,
      note: (x.note as string | null) ?? null,
      at: iso(x.created_at),
      point: x.lat !== null ? { lat: String(x.lat), lng: String(x.lng) } : null,
      riderLast: x.last_lat !== null ? { lat: String(x.last_lat), lng: String(x.last_lng), at: iso(x.last_at) } : null,
      handledAt: iso(x.handled_at),
      handledBy: (x.handled_name as string | null) ?? null,
      handledNote: (x.handled_note as string | null) ?? null,
    }));
  }

  async sosHandle(id: number, note: string, actor: AuthUser, ip: string): Promise<void> {
    const n = await this.db('ride_sos').where({ id }).whereNull('handled_at').update({ handled_at: this.db.fn.now(), handled_by: actor.id, handled_note: note });
    if (!n) throw conflict('यह SOS पहले ही संभाल लिया गया', undefined, 'This SOS is already handled');
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'ride.sos_handled', entityType: 'ride_sos', entityId: id, reason: note, ip });
  }

  /** Live nudge to both sides (pages refetch; nothing private in the payload). */
  private pushUpdate(r: Row): void {
    const payload = { rideNumber: String(r.ride_number), status: String(r.status) };
    this.gateway.emitChat(Number(r.customer_id), 'ride.update', payload);
    if (r.rider_id) this.gateway.emitChat(Number(r.rider_id), 'ride.update', payload);
  }
}
