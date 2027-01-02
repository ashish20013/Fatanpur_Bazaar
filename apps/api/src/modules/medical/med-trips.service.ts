import { Inject, Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import type { MedTripKind, MedTripStatus, MedTripView } from '@fb/shared-types';
import { holdsRole } from '../../common/held-role';
import { KNEX } from '../../database/knex.provider';
import { conflict, notFound } from '../../common/errors';
import { inIndia } from '../../common/utils/india';
import { toPaise } from '../../common/utils/money';
import type { AuthUser } from '../../common/types';
import { DEFAULT_TRACK_CONFIG, evaluatePing, newTrackState, type TrackState } from '../../domain/tracking-filter';
import { AuditService } from '../audit/audit.service';
import { EscalationsService } from '../escalations/escalations.service';
import { RingsService } from '../escalations/rings.service';
import type { Leg } from '../location/routing.service';
import { NotificationService } from '../notifications/notification.service';
import { SettingsService } from '../settings/settings.service';
import { TrackingGateway } from '../tracking/tracking.gateway';
import { WalletService } from '../wallet/wallet.service';
import { rule, type Row } from './medical.service';

type Trx = Knex.Transaction;
type Conn = Knex | Trx;
const ON: MedTripStatus[] = ['TAKEN', 'PICKED'];
const iso = (v: unknown): string | null => (v ? new Date(v as string).toISOString() : null);

/**
 * C245 (owner 29 Dec) — the trip of a medicine parcel: our rider takes it from the store to the customer, or fetches a
 * return. Rung like a ride (C191): on-duty delivery riders first, then riders who only do rides, then the admin.
 * What a step does to the order itself (code, money, stock) is MedOrdersService's; this class only knows trips.
 */
@Injectable()
export class MedTripsService {
  private readonly track = new Map<number, TrackState>();

  constructor(
    @Inject(KNEX) private readonly db: Knex,
    private readonly settings: SettingsService,
    private readonly notify: NotificationService,
    private readonly gateway: TrackingGateway,
    private readonly escalations: EscalationsService,
    private readonly rings: RingsService,
    private readonly wallet: WalletService,
    private readonly audit: AuditService,
  ) {}

  async byRider(): Promise<boolean> {
    return (await this.settings.str('med_delivery_by', 'RIDER')) !== 'STORE';
  }

  // ── opening and closing (inside the order's transaction) ──
  async open(trx: Trx, orderId: number, kind: MedTripKind, returnId: number | null = null): Promise<number> {
    const earning = Number(await this.settings.str('rider_per_delivery', '20.00')).toFixed(2);
    const [id] = (await trx('med_trips').insert({ order_id: orderId, return_id: returnId, kind, earning })) as [number];
    return id;
  }
  /** The order is off: whoever was coming is told. */
  async cancel(trx: Trx, orderId: number): Promise<Row | null> {
    const t = (await trx('med_trips').where({ order_id: orderId, open_slot: 1 }).forUpdate().first()) as Row | undefined;
    if (!t) return null;
    await trx('med_trips').where({ id: t.id }).update({ status: 'CANCELLED', done_at: trx.fn.now() });
    this.track.delete(Number(t.id));
    return t;
  }
  /** The parcel is where it should be: the trip is paid. */
  async finish(trx: Trx, orderId: number, ref: string): Promise<Row | null> {
    const t = (await trx('med_trips').where({ order_id: orderId, open_slot: 1 }).forUpdate().first()) as Row | undefined;
    if (!t) return null;
    await trx('med_trips').where({ id: t.id }).update({ status: t.rider_id ? 'DONE' : 'CANCELLED', done_at: trx.fn.now() });
    this.track.delete(Number(t.id));
    if (t.rider_id) await this.wallet.credit(trx, Number(t.rider_id), toPaise(String(t.earning)), 'RIDER_EARNING', ref, t.kind === 'DELIVER' ? 'दवा पहुँचाने की कमाई' : 'दवा की वापसी लाने की कमाई');
    return t;
  }

  // ── whose phone rings ──
  private async plan(): Promise<{ delivery: number; gapDelivery: number; only: number; gapOnly: number }> {
    const [delivery, gapDelivery, only, gapOnly] = await Promise.all([
      this.settings.int('ride_ring_delivery_times', 2), this.settings.int('ride_ring_delivery_gap', 2), this.settings.int('ride_ring_only_times', 2), this.settings.int('ride_ring_only_gap', 1),
    ]);
    return { delivery: Math.max(0, delivery), gapDelivery: Math.max(1, gapDelivery), only: Math.max(0, only), gapOnly: Math.max(1, gapOnly) };
  }
  private async free(customerId: number): Promise<{ id: number; rideOnly: boolean }[]> {
    const rows = (await this.db('users as u').join('staff_profiles as s', 's.user_id', 'u.id').where({ 'u.status': 'ACTIVE', 's.is_available': 1 }).where(holdsRole('u', 'DELIVERY_BOY')).whereNot('u.id', customerId).select('u.id', 's.ride_only')) as { id: number; ride_only: number }[];
    return rows.map((r) => ({ id: Number(r.id), rideOnly: Number(r.ride_only) === 1 }));
  }

  /** One turn of the bell. A group with nobody on duty is passed over at once; the turn is claimed before anything rings. */
  async ring(tripId: number): Promise<void> {
    const t = await this.row(tripId);
    if (t.status !== 'SEARCHING' || t.escalated_at) return;
    const plan = await this.plan();
    const busy = await this.rings.declined('MED_RIDER', tripId);
    const free = (await this.free(Number(t.customer_id))).filter((x) => !busy.has(x.id));
    const was = Number(t.ring_step);
    let step = was;
    if (step < plan.delivery && !free.some((x) => !x.rideOnly)) step = plan.delivery;
    if (step >= plan.delivery && step < plan.delivery + plan.only && !free.some((x) => x.rideOnly)) step = plan.delivery + plan.only;
    if (step >= plan.delivery + plan.only) return this.escalate(t, step);
    const ours = step < plan.delivery;
    const claimed = await this.db('med_trips').where({ id: tripId, status: 'SEARCHING', ring_step: was }).update({ ring_step: step + 1, next_ring_at: this.db.raw('NOW() + INTERVAL ? MINUTE', [ours ? plan.gapDelivery : plan.gapOnly]) });
    if (!claimed) return;
    for (const x of free.filter((f) => f.rideOnly !== ours)) {
      await this.notify
        .send({
          userId: x.id, type: 'med.trip', title: t.kind === 'DELIVER' ? '🔔 दवा पहुँचानी है' : '🔔 दवा वापस लानी है', body: `${String(t.store_name)} → ${String(t.ship_village ?? 'पास का गाँव')} · ₹${Number(t.earning)} · पहले लेने वाले को मिलेगी`,
          linkUrl: '/delivery', channels: ['IN_APP', 'PUSH'], data: { kind: 'pool', orderNumber: String(t.med_number), ring: '1' }, dedupeKey: `medtrip:${tripId}:${x.id}:${step}`,
        })
        .catch(() => undefined);
      this.nudge(x.id, t);
    }
  }
  private async escalate(t: Row, step: number): Promise<void> {
    if (!(await this.db('med_trips').where({ id: t.id, status: 'SEARCHING' }).whereNull('escalated_at').update({ escalated_at: this.db.fn.now(), ring_step: step, next_ring_at: null }))) return;
    await this.escalations.open('MED_RIDER', { type: 'med_trip', id: Number(t.id), label: String(t.med_number) }, 'NO_RIDER', t.searching_since as string);
    await this.notify
      .sendToPermission('medstore.manage', { type: 'med.no_rider', title: '🔔 दवा के लिए राइडर नहीं मिला', body: `${String(t.med_number)} · ${String(t.store_name)} → ${String(t.ship_village ?? '')}: राइडर दें, या दुकान से भिजवाएँ`, linkUrl: '/admin/medical', channels: ['IN_APP', 'PUSH'], data: { kind: 'ride_escalated', ring: '1' }, dedupeKey: `medtripesc:${Number(t.id)}` })
      .catch(() => undefined);
  }
  async sweep(): Promise<number> {
    const due = (await this.db('med_trips').where({ status: 'SEARCHING' }).whereNull('escalated_at').where((w) => w.whereNull('next_ring_at').orWhere('next_ring_at', '<=', this.db.fn.now())).limit(100).pluck('id')) as number[];
    for (const id of due) await this.ring(Number(id));
    return due.length;
  }

  // ── the rider ──
  async take(u: AuthUser, tripId: number, ip: string): Promise<MedTripView> {
    await this.db.transaction(async (trx) => {
      const t = (await trx('med_trips').where({ id: tripId }).forUpdate().first()) as Row | undefined;
      if (!t) throw notFound();
      if (t.status !== 'SEARCHING') throw conflict('यह काम किसी और ने ले लिया', undefined, 'Somebody else has already taken it');
      const customer = Number(((await trx('med_orders').where({ id: t.order_id }).first('customer_id')) as Row).customer_id);
      if (customer === u.id) throw conflict('यह आपका अपना ऑर्डर है', undefined, 'This is your own order');
      const p = (await trx('staff_profiles').where({ user_id: u.id }).first('is_available', 'ride_only')) as { is_available: number; ride_only: number } | undefined;
      if (!Number(p?.is_available)) throw rule('पहले ड्यूटी चालू करें', 'Turn duty on first');
      if (Number(p?.ride_only) && !(await this.outsideTurn(t))) throw notFound();
      await trx('med_trips').where({ id: tripId }).update({ status: 'TAKEN', rider_id: u.id, taken_at: trx.fn.now(), next_ring_at: null });
      await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'med.trip_take', entityType: 'med_trip', entityId: tripId, ip }, trx);
    });
    await this.escalations.resolve('MED_RIDER', tripId, 'ACCEPTED', u.id);
    return this.told(tripId);
  }
  /** The admin gives it to a rider he has spoken to (off duty as well). */
  async assign(tripId: number, riderId: number, actor: AuthUser, ip: string): Promise<void> {
    await this.db.transaction(async (trx) => {
      const t = (await trx('med_trips').where({ id: tripId }).forUpdate().first()) as Row | undefined;
      if (!t) throw notFound();
      if (!['SEARCHING', 'TAKEN'].includes(String(t.status))) throw conflict('अब राइडर नहीं बदल सकता', { status: t.status }, 'The rider can no longer be changed');
      if (!(await trx('users').where({ id: riderId, status: 'ACTIVE' }).where(holdsRole('users', 'DELIVERY_BOY')).first('id'))) throw rule('यह राइडर नहीं है', 'This person is not an active rider', 'riderId');
      if (t.rider_id && Number(t.rider_id) !== riderId) await this.tell(Number(t.rider_id), 'दवा का काम किसी और को दिया', `${tripId}`, `medtripoff:${tripId}:${Number(t.rider_id)}`);
      this.track.delete(tripId);
      await trx('med_trips').where({ id: tripId }).update({ status: 'TAKEN', rider_id: riderId, taken_at: trx.fn.now(), next_ring_at: null, last_lat: null, last_lng: null, last_accuracy_m: null, last_at: null });
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'med.trip_assign', entityType: 'med_trip', entityId: tripId, after: { riderId }, ip }, trx);
    });
    await this.escalations.resolve('MED_RIDER', tripId, 'ASSIGNED', actor.id);
    const v = await this.told(tripId);
    await this.notify.send({ userId: riderId, type: 'med.trip', title: '🔔 दवा का काम आपको दिया गया', body: `${v.medNumber} · ${v.store.name}`, linkUrl: '/delivery', channels: ['IN_APP', 'PUSH'], data: { kind: 'pool', orderNumber: v.medNumber, ring: '1' }, dedupeKey: `medtripasg:${tripId}:${riderId}` }).catch(() => undefined);
  }
  async riders(): Promise<{ id: number; name: string | null; onDuty: boolean; rideOnly: boolean }[]> {
    const rows = (await this.db('users as u').join('staff_profiles as s', 's.user_id', 'u.id').where({ 'u.status': 'ACTIVE' }).where(holdsRole('u', 'DELIVERY_BOY')).orderBy([{ column: 's.is_available', order: 'desc' }, { column: 's.ride_only' }, { column: 'u.name' }]).limit(100).select('u.id', 'u.name', 's.is_available', 's.ride_only')) as Row[];
    return rows.map((r) => ({ id: Number(r.id), name: (r.name as string | null) ?? null, onDuty: Number(r.is_available) === 1, rideOnly: Number(r.ride_only) === 1 }));
  }
  private async told(tripId: number): Promise<MedTripView> {
    const t = await this.row(tripId);
    const v = this.view(t, true);
    await this.notify.send({ userId: Number(t.customer_id), type: 'med.rider', title: 'राइडर तय हो गया', body: t.kind === 'DELIVER' ? `${String(t.rider_name ?? 'राइडर')} आपकी दवा लाएँगे` : `${String(t.rider_name ?? 'राइडर')} दवा वापस लेने आएँगे`, linkUrl: `/mera/dawa/${String(t.med_number)}`, channels: ['IN_APP', 'PUSH'], dedupeKey: `medrider:${tripId}:${Number(t.rider_id)}` }).catch(() => undefined);
    this.push(t);
    return v;
  }
  async giveBack(u: AuthUser, tripId: number, reason: string, ip: string): Promise<void> {
    await this.db.transaction(async (trx) => {
      const t = await this.mine(trx, u, tripId);
      if (t.status !== 'TAKEN') throw conflict('सामान ले लेने के बाद काम नहीं छोड़ सकते — कस्टमर केयर से बात करें', { status: t.status }, 'You already have the parcel: talk to customer care');
      this.track.delete(tripId);
      await trx('med_trips').where({ id: tripId }).update({ status: 'SEARCHING', rider_id: null, taken_at: null, ring_step: 0, next_ring_at: null, escalated_at: null, searching_since: trx.fn.now(), last_lat: null, last_lng: null, last_accuracy_m: null, last_at: null });
      await this.rings.askAgain('MED_RIDER', tripId, u.id, trx);
      await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'med.trip_give_back', entityType: 'med_trip', entityId: tripId, reason, ip }, trx);
    });
    await this.ring(tripId);
    this.push(await this.row(tripId));
  }
  /** "I am busy": not rung again for this parcel; when his whole group is busy the next one rings at once. */
  async decline(u: AuthUser, tripId: number): Promise<{ ok: true }> {
    const t = await this.row(tripId);
    if (t.status !== 'SEARCHING') return { ok: true };
    const me = (await this.db('staff_profiles').where({ user_id: u.id }).first('ride_only')) as { ride_only: number } | undefined;
    if (!me || (Number(me.ride_only) && !(await this.outsideTurn(t)))) throw notFound();
    if (!(await this.rings.decline('MED_RIDER', tripId, u.id)) || t.escalated_at) return { ok: true };
    const plan = await this.plan();
    const outside = Number(t.ring_step) > plan.delivery;
    const busy = await this.rings.declined('MED_RIDER', tripId);
    if ((await this.free(Number(t.customer_id))).some((x) => x.rideOnly === outside && !busy.has(x.id))) return { ok: true };
    if (outside) await this.escalate(t, plan.delivery + plan.only);
    else await this.ring(tripId);
    return { ok: true };
  }
  async mine(trx: Trx, u: AuthUser, tripId: number): Promise<Row> {
    const t = (await trx('med_trips').where({ id: tripId, rider_id: u.id }).forUpdate().first()) as Row | undefined;
    if (!t) throw notFound();
    return t;
  }
  private async outsideTurn(t: Row): Promise<boolean> {
    return t.escalated_at !== null || Number(t.ring_step) > (await this.plan()).delivery;
  }

  async board(u: AuthUser): Promise<{ offers: MedTripView[]; active: MedTripView[] }> {
    const p = (await this.db('staff_profiles').where({ user_id: u.id }).first('is_available', 'ride_only')) as { is_available: number; ride_only: number } | undefined;
    const active = (await this.base().where('t.rider_id', u.id).whereIn('t.status', ON).orderBy('t.id')) as Row[];
    let waiting: Row[] = [];
    if (Number(p?.is_available)) waiting = (await this.base().where('t.status', 'SEARCHING').whereNotExists(this.db('job_declines as x').whereRaw("x.kind = 'MED_RIDER' AND x.ref_id = t.id").where('x.user_id', u.id)).whereNot('o.customer_id', u.id).orderBy('t.id').limit(20)) as Row[];
    if (Number(p?.ride_only)) {
      const own = (await this.plan()).delivery;
      waiting = waiting.filter((t) => t.escalated_at !== null || Number(t.ring_step) > own);
    }
    return { offers: waiting.map((t) => this.view(t, false)), active: active.map((t) => this.view(t, true)) };
  }

  /** §11.13 — only while the trip is on; the same filter as every other rider position (A19). Exact, never rounded. */
  async location(u: AuthUser, tripId: number, p: { lat: number; lng: number; accuracy?: number; ts: number }): Promise<{ accepted: boolean; reason?: string }> {
    const t = (await this.db('med_trips as t').join('med_orders as o', 'o.id', 't.order_id').where({ 't.id': tripId, 't.rider_id': u.id }).first('t.status', 'o.customer_id', 'o.med_number')) as Row | undefined;
    if (!t) throw notFound();
    if (!ON.includes(t.status as MedTripStatus)) return { accepted: false, reason: 'NOT_ACTIVE' };
    if (!inIndia({ lat: p.lat, lng: p.lng })) return { accepted: false, reason: 'OUTSIDE_INDIA' };
    const st = this.track.get(tripId) ?? newTrackState();
    this.track.set(tripId, st);
    const v = evaluatePing(st, p, Date.now(), DEFAULT_TRACK_CONFIG);
    if (!v.accept) return { accepted: false, reason: v.reason };
    const acc = typeof p.accuracy === 'number' ? Math.min(65535, Math.max(0, Math.round(p.accuracy))) : null;
    await this.db('med_trips').where({ id: tripId }).update({ last_lat: p.lat, last_lng: p.lng, last_accuracy_m: acc, last_at: this.db.fn.now() });
    this.gateway.emitChat(Number(t.customer_id), 'med.location', { medNumber: String(t.med_number), lat: p.lat, lng: p.lng });
    return { accepted: true };
  }

  // ── reading ──
  private base(conn: Conn = this.db): Knex.QueryBuilder {
    return conn('med_trips as t')
      .join('med_orders as o', 'o.id', 't.order_id')
      .join('sellers as s', 's.id', 'o.seller_id')
      .leftJoin('users as r', 'r.id', 't.rider_id')
      .select('t.*', 'o.med_number', 'o.customer_id', 'o.ship_name', 'o.ship_village', 'o.ship_line1', 'o.ship_landmark', 'o.ship_lat', 'o.ship_lng', 's.name as store_name', 's.address as store_address', 's.lat as store_lat', 's.lng as store_lng', 's.user_id as store_user', 'r.name as rider_name');
  }
  async row(tripId: number): Promise<Row> {
    const t = (await this.base().where('t.id', tripId).first()) as Row | undefined;
    if (!t) throw notFound();
    return t;
  }
  async current(orderId: number): Promise<Row | undefined> {
    return (await this.base().where({ 't.order_id': orderId, 't.open_slot': 1 }).first()) as Row | undefined;
  }
  /** Before he takes it a rider sees the store, the village and the pay; the house and the name only afterwards. */
  view(t: Row, mine: boolean): MedTripView {
    const text = (v: unknown): string | null => (v === null || v === undefined || v === '' ? null : String(v));
    return {
      id: Number(t.id), kind: t.kind as MedTripKind, status: t.status as MedTripStatus, medNumber: String(t.med_number), earning: String(t.earning),
      store: { name: String(t.store_name), address: text(t.store_address), lat: text(t.store_lat), lng: text(t.store_lng) },
      drop: { village: text(t.ship_village), ...(mine ? { name: String(t.ship_name), line1: String(t.ship_line1), landmark: text(t.ship_landmark), lat: text(t.ship_lat), lng: text(t.ship_lng) } : {}) },
      since: iso(t.searching_since)!,
    };
  }
  async riderAt(t: Row): Promise<{ lat: string; lng: string; at: string; accuracyM: number | null; stale: boolean } | null> {
    if (t.last_lat === null || !t.last_at) return null;
    const at = new Date(t.last_at as string);
    return { lat: String(t.last_lat), lng: String(t.last_lng), at: at.toISOString(), accuracyM: t.last_accuracy_m === null ? null : Number(t.last_accuracy_m), stale: Date.now() - at.getTime() > (await this.settings.int('tracking_stale_seconds', 90)) * 1000 };
  }

  /** The part of the trip that is on now, for its rider or for the person who ordered (C253). */
  async leg(u: AuthUser, medNumber: string): Promise<Leg> {
    const t = (await this.base().where({ 'o.med_number': medNumber }).orderBy('t.id', 'desc').first()) as Row | undefined;
    const rider = Number(t?.rider_id) === u.id;
    if (!t || (!rider && Number(t.customer_id) !== u.id)) throw notFound();
    const to = t.status === 'TAKEN' ? 'PICKUP' : t.status === 'PICKED' ? 'DROP' : null;
    // a return is fetched at the customer's door and brought to the store
    const store = (to === 'PICKUP') === (t.kind === 'DELIVER');
    const [lat, lng] = store ? [t.store_lat, t.store_lng] : [t.ship_lat, t.ship_lng];
    const at = await this.riderAt(t);
    return { rider, at: at && !at.stale ? at : null, to, target: to && lat !== null && lng !== null ? { lat: String(lat), lng: String(lng) } : null };
  }

  // ── telling ──
  async tell(userId: number, title: string, body: string, dedupeKey: string): Promise<void> {
    await this.notify.send({ userId, type: 'med.trip', title, body, linkUrl: '/delivery', channels: ['IN_APP', 'PUSH'], dedupeKey }).catch(() => undefined);
    this.gateway.emitChat(userId, 'med.update', { link: '/delivery' });
  }
  private nudge(userId: number, t: Row): void {
    this.gateway.emitChat(userId, 'med.update', { link: '/delivery', medNumber: String(t.med_number) });
  }
  push(t: Row): void {
    this.nudge(Number(t.customer_id), t);
    if (t.rider_id) this.nudge(Number(t.rider_id), t);
    if (t.store_user) this.nudge(Number(t.store_user), t);
  }
}
