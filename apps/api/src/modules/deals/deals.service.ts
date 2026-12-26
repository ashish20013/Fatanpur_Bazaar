import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type { Knex } from 'knex';
import type { DealListItem, DealStatus, DealView, RideVehicleCard, RideVehicleKind } from '@fb/shared-types';
import { KNEX } from '../../database/knex.provider';
import { ENV, type Env } from '../../config/config.module';
import { AppError, conflict, notFound } from '../../common/errors';
import { fromPaise, percentOf, toPaise } from '../../common/utils/money';
import { fourDigitCode } from '../../common/utils/ids';
import { istDate, istYmd, toSqlDateTime } from '../../common/utils/time';
import type { AuthUser } from '../../common/types';
import { Log } from '../../common/logger';
import { AuditService } from '../audit/audit.service';
import { CronService } from '../jobs/cron.service';
import { assertPointInIndia } from '../location/location.service';
import { NotificationService } from '../notifications/notification.service';
import { PaymentsService } from '../payments/payments.service';
import { RideVehiclesService } from '../rides/ride-vehicles.service';
import { RidesService } from '../rides/rides.service';
import { SettingsService } from '../settings/settings.service';
import { TrackingGateway } from '../tracking/tracking.gateway';
import { WalletService } from '../wallet/wallet.service';

type Row = Record<string, unknown>;
type Side = 'CUSTOMER' | 'PROVIDER';
export const DEAL_PREFIX = 'DL-';
const OPEN: DealStatus[] = ['TALK', 'AGREED', 'PAID', 'STARTED'];
const rule = (hi: string, en: string, field?: string): AppError => new AppError('BUSINESS_RULE', { reason: hi, reasonEn: en }, field ? { field } : undefined);
const iso = (v: unknown): string | null => (v ? new Date(v as string).toISOString() : null);
const link = (side: Side, no: string): string => (side === 'CUSTOMER' ? `/mera/deals/${no}` : `/delivery/deals/${no}`);
const when = (v: unknown): string => new Date(v as string).toLocaleString('hi-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });

export type OfferInput = { price: number; date: string; time: string; pickup: { lat: number; lng: number; label: string; villageId?: number | null }; drop: { lat: number; lng: number; label: string }; note?: string };

/**
 * v2 P14d (C192, owner 26 Dec) — a vehicle for a later time. The customer picks a vehicle from the list and talks to its
 * rider; either side writes the offer (price, day, time, from, to) and the OTHER side says yes to exactly that version.
 * Then the customer pays in full; the rider starts with the customer's 4-digit code and finishes; his share goes to
 * his wallet and the admin's payout list. Before the start anyone may call it off — all money goes back.
 */
@Injectable()
export class DealsService implements OnModuleInit {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    @Inject(ENV) private readonly env: Env,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly notify: NotificationService,
    private readonly payments: PaymentsService,
    private readonly wallet: WalletService,
    private readonly cron: CronService,
    private readonly gateway: TrackingGateway,
    private readonly vehicles: RideVehiclesService,
    private readonly rides: RidesService,
  ) {}

  onModuleInit(): void {
    this.payments.registerExternal(DEAL_PREFIX, (ref, id, amt) => this.captured(ref, id, amt));
    this.cron.register({ name: 'deals:sweep', schedule: { every: true }, run: async () => `${await this.sweep()} changed` });
  }

  /** Only new talks need the switches; one that is on is always finished. */
  private async gate(): Promise<void> {
    if (!(await this.settings.feature('rides')) || !(await this.settings.bool('ride_later_enabled', true))) throw notFound();
  }

  // ── the list ──
  /** Every vehicle ready by its papers, on duty or not (it is for a later time). No number and no phone here. */
  async cards(kind: RideVehicleKind | undefined): Promise<RideVehicleCard[]> {
    await this.gate();
    const ids = await this.vehicles.readyVehicleIds(kind);
    if (!ids.length) return [];
    const rows = (await this.db('ride_vehicles as v')
      .join('users as u', 'u.id', 'v.rider_id')
      .join('staff_profiles as s', 's.user_id', 'u.id')
      .whereIn('v.id', ids)
      .orderBy([{ column: 's.is_available', order: 'desc' }, { column: 'v.updated_at', order: 'desc' }])
      .limit(100)
      .select('v.id', 'v.kind', 'v.model', 'v.colour', 'v.seats', 'v.updated_at', 'u.name', 's.is_available', 'v.rider_id')) as Row[];
    const riders = [...new Set(rows.map((r) => Number(r.rider_id)))];
    const trips = new Map<number, number>();
    for (const [table, col, done] of [['rides', 'rider_id', 'COMPLETED'], ['deals', 'provider_id', 'DONE']] as const)
      for (const x of (await this.db(table).whereIn(col, riders).where({ status: done }).groupBy(col).select(`${col} as id`).count({ n: '*' })) as { id: number; n: number }[]) trips.set(Number(x.id), (trips.get(Number(x.id)) ?? 0) + Number(x.n));
    return rows.map((r) => ({
      vehicleId: Number(r.id),
      kind: r.kind as RideVehicleKind,
      model: String(r.model),
      colour: (r.colour as string | null) ?? null,
      seats: Number(r.seats),
      riderName: String(r.name ?? 'राइडर').trim().split(/\s+/)[0]!,
      trips: trips.get(Number(r.rider_id)) ?? 0,
      onDuty: Number(r.is_available) === 1,
      updatedAt: iso(r.updated_at)!,
    }));
  }

  // ── talk and agree ──
  async open(u: AuthUser, vehicleId: number): Promise<DealView> {
    await this.gate();
    if (!(await this.vehicles.readyVehicleIds()).includes(vehicleId)) throw notFound();
    const v = (await this.db('ride_vehicles').where({ id: vehicleId }).first('id', 'rider_id')) as { id: number; rider_id: number };
    const riderId = Number(v.rider_id);
    if (riderId === u.id) throw conflict('यह आपकी अपनी गाड़ी है', undefined, 'This is your own vehicle');
    const no = await this.db.transaction(async (trx) => {
      await trx('users').where({ id: u.id }).forUpdate().first('id'); // a double tap waits here
      const had = await trx('deals').where({ customer_id: u.id, vehicle_id: vehicleId }).whereIn('status', ['TALK', 'AGREED']).first('deal_number');
      if (had) return String(had.deal_number);
      const [{ n }] = (await trx('deals').where({ customer_id: u.id }).whereIn('status', ['TALK', 'AGREED']).count({ n: '*' })) as { n: number }[];
      if (Number(n) >= 5) throw conflict('एक साथ 5 से ज़्यादा राइडर से बात नहीं — पहले किसी को बंद करें', undefined, 'At most 5 talks at a time — close one first');
      await trx.raw('INSERT INTO deal_number_seq (day, n) VALUES (?, LAST_INSERT_ID(1)) ON DUPLICATE KEY UPDATE n = LAST_INSERT_ID(n + 1)', [istDate()]);
      const seq = Number(((await trx.raw('SELECT LAST_INSERT_ID() AS n')) as [{ n: number }[]])[0][0].n);
      const number = `${DEAL_PREFIX}${istYmd()}-${String(seq).padStart(4, '0')}`;
      await trx('deals').insert({ deal_number: number, kind: 'RIDE', customer_id: u.id, provider_id: riderId, vehicle_id: vehicleId, start_otp: fourDigitCode() });
      return number;
    });
    return this.view(await this.row(no), u);
  }

  async offer(u: AuthUser, no: string, b: OfferInput): Promise<DealView> {
    const p = assertPointInIndia(b.pickup, 'pickup');
    const d = assertPointInIndia(b.drop, 'drop');
    if (!(await this.rides.pickupServed(p, b.pickup.villageId ?? null))) throw rule('पिकअप हमारे गाँवों में होना चाहिए', 'The pickup must be in our villages', 'pickup');
    const max = await this.settings.int('deal_max_price', 20000);
    if (b.price > max) throw rule(`दाम ₹${max} से ज़्यादा नहीं हो सकता`, `The price cannot be more than ₹${max}`, 'price');
    const at = new Date(`${b.date}T${b.time}:00+05:30`);
    if (Number.isNaN(at.getTime()) || istDate(at) !== b.date) throw rule('तारीख़ सही नहीं है', 'The date is not valid', 'date');
    if (at.getTime() < Date.now() + 30 * 60_000) throw rule('समय अभी से कम से कम 30 मिनट बाद का रखें — तुरंत चाहिए तो ऊपर "अभी सवारी" लें', 'Pick a time at least 30 minutes from now — for right now use the instant ride', 'time');
    const ahead = await this.settings.int('deal_days_ahead', 60);
    if (at.getTime() > Date.now() + ahead * 86_400_000) throw rule(`${ahead} दिन से आगे की बुकिंग नहीं`, `No booking more than ${ahead} days ahead`, 'date');
    const side = await this.db.transaction(async (trx) => {
      const { r, side } = await this.locked(trx, u, no);
      if (!['TALK', 'AGREED'].includes(String(r.status))) throw conflict('अब दाम या समय नहीं बदल सकता', { status: r.status }, 'The price and time can no longer change');
      await trx('deals').where({ id: r.id }).update({
        status: 'TALK', agreed_at: null, price: b.price.toFixed(2), starts_at: toSqlDateTime(at), offer_by: side, offer_version: Number(r.offer_version) + 1, note: b.note?.trim() || null,
        pickup_lat: p.lat, pickup_lng: p.lng, pickup_label: b.pickup.label.trim(), drop_lat: d.lat, drop_lng: d.lng, drop_label: b.drop.label.trim(),
      });
      return side;
    });
    const r = await this.row(no);
    await this.tell(r, side === 'CUSTOMER' ? 'PROVIDER' : 'CUSTOMER', 'deal.offer', side === 'CUSTOMER' ? 'गाड़ी की बुकिंग — नया दाम' : 'राइडर ने दाम बताया', `₹${Number(r.price)} · ${when(r.starts_at)} — ठीक लगे तो "मंज़ूर है" दबाएँ`, `v${Number(r.offer_version)}`, side === 'CUSTOMER');
    return this.view(r, u);
  }

  /** The other side says yes to exactly what is on his screen. */
  async accept(u: AuthUser, no: string, version: number): Promise<DealView> {
    await this.db.transaction(async (trx) => {
      const { r, side } = await this.locked(trx, u, no);
      if (r.status !== 'TALK' || !r.offer_by) throw conflict('अभी मंज़ूर करने के लिए कुछ नहीं है', { status: r.status }, 'There is nothing to accept right now');
      if (r.offer_by === side) throw conflict('यह दाम आपने ही बताया है — सामने वाले की हाँ बाकी है', undefined, 'This is your own offer — the other side has to say yes');
      if (Number(r.offer_version) !== version) throw conflict('दाम या समय अभी बदला है — नया देखकर हाँ करें', undefined, 'The offer just changed — look at the new one first');
      if (new Date(r.starts_at as string).getTime() < Date.now()) throw conflict('यह समय निकल गया — नया समय तय करें', undefined, 'This time has passed — agree on a new one');
      const pct = Math.min(50, Math.max(0, Number(await this.settings.str('ride_commission_pct', '0')) || 0));
      const price = toPaise(String(r.price));
      await trx('deals').where({ id: r.id }).update({ status: 'AGREED', agreed_at: trx.fn.now(), commission_pct: pct.toFixed(2), provider_share: fromPaise(price - percentOf(price, pct)) });
    });
    const r = await this.row(no);
    const by = r.offer_by === 'CUSTOMER' ? 'PROVIDER' : 'CUSTOMER';
    if (by === 'PROVIDER') await this.tell(r, 'CUSTOMER', 'deal.agreed', 'राइडर राज़ी हैं — अब भुगतान करें', `₹${Number(r.price)} · ${when(r.starts_at)} — पैसा देते ही गाड़ी पक्की`, `v${Number(r.offer_version)}`);
    this.push(r);
    return this.view(r, u);
  }

  // ── pay ──
  async pay(u: AuthUser, no: string, method: 'WALLET' | 'ONLINE', client: 'web' | 'app'): Promise<DealView & { session?: unknown }> {
    if (method === 'WALLET') {
      await this.db.transaction(async (trx) => {
        const { r, side } = await this.locked(trx, u, no);
        if (side !== 'CUSTOMER') throw notFound();
        this.payable(r);
        await this.wallet.debit(trx, u.id, toPaise(String(r.price)), 'ORDER_PAYMENT', no, 'गाड़ी की बुकिंग');
        await trx('deals').where({ id: r.id }).update({ status: 'PAID', pay_method: 'WALLET', amount_paid: r.price, paid_at: trx.fn.now() });
        await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'deal.pay', entityType: 'deal', entityId: no, after: { price: String(r.price), pay: 'WALLET' } }, trx);
      });
      await this.paidNews(no);
      return this.view(await this.row(no), u);
    }
    const r = await this.row(no);
    if (Number(r.customer_id) !== u.id) throw notFound();
    this.payable(r);
    const returnUrl = client === 'app' ? `${this.env.APP_URL}/pay/done?o=${encodeURIComponent(no)}` : `${this.env.APP_URL}/mera/deals/${encodeURIComponent(no)}?check=1`;
    return { ...(await this.view(r, u)), session: await this.payments.externalSession({ ref: no, amount: String(r.price), userId: u.id, returnUrl }) };
  }

  private payable(r: Row): void {
    if (r.status !== 'AGREED') throw conflict(r.status === 'TALK' ? 'पहले दोनों की हाँ हो, फिर भुगतान' : 'इसका भुगतान हो चुका है या यह बंद है', { status: r.status }, r.status === 'TALK' ? 'Both sides agree first, then pay' : 'Already paid or closed');
    if (new Date(r.starts_at as string).getTime() < Date.now()) throw conflict('यह समय निकल गया — नया समय तय करें', undefined, 'This time has passed — agree on a new one');
  }

  async check(u: AuthUser, no: string): Promise<DealView> {
    const { r } = await this.mineRow(u, no);
    if (r.status === 'AGREED' || r.status === 'CANCELLED') await this.payments.externalReconcile(no).catch((e) => Log.warn('deal.reconcile_failed', { err: String(e) }));
    return this.view(await this.row(no), u);
  }

  /** Cashfree said paid: the agreed price while it is agreed → booked; anything else goes back to the wallet whole. */
  private async captured(no: string, gatewayPaymentId: string | null, amountPaise: number | null): Promise<void> {
    const res = await this.db.transaction(async (trx) => {
      const r = (await trx('deals').where({ deal_number: no }).forUpdate().first()) as Row | undefined;
      if (!r || !(await this.payments.firstSeen(trx, no, gatewayPaymentId, amountPaise))) return null;
      const got = amountPaise ?? 0;
      const price = toPaise(String(r.price ?? '0'));
      if (r.status === 'AGREED' && got >= price) {
        await trx('deals').where({ id: r.id }).update({ status: 'PAID', pay_method: 'ONLINE', amount_paid: r.price, gateway_payment_id: gatewayPaymentId, paid_at: trx.fn.now() });
        if (got > price) await this.wallet.credit(trx, Number(r.customer_id), got - price, 'ORDER_REFUND', no, 'गाड़ी की बुकिंग: ज़्यादा आया पैसा वापस');
        return 'ok';
      }
      if (got > 0) await this.wallet.credit(trx, Number(r.customer_id), got, 'ORDER_REFUND', no, 'गाड़ी की बुकिंग का पैसा वापस');
      return 'back';
    });
    if (res === 'ok') await this.paidNews(no);
    if (res === 'back') await this.tell(await this.row(no), 'CUSTOMER', 'deal.refunded', 'पैसा आपके वॉलेट में', `${no}: दाम या समय बदल चुका था — पूरा पैसा वॉलेट में लौटाया`, String(gatewayPaymentId));
  }

  private async paidNews(no: string): Promise<void> {
    const r = await this.row(no);
    await this.tell(r, 'PROVIDER', 'deal.paid', '✅ बुकिंग पक्की — पैसा आ गया', `${when(r.starts_at)} · ${String(r.pickup_label).slice(0, 60)} → ${String(r.drop_label).slice(0, 60)} · समय पर पहुँचें`, '', true);
    this.push(r);
  }

  // ── the day itself ──
  async start(u: AuthUser, no: string, otp: string, ip: string): Promise<DealView> {
    await this.db.transaction(async (trx) => {
      const { r, side } = await this.locked(trx, u, no);
      if (side !== 'PROVIDER') throw notFound();
      if (r.status !== 'PAID') throw conflict('यह कदम अभी नहीं', { status: r.status }, 'Not at this step');
      if (otp !== String(r.start_otp)) throw rule('कोड सही नहीं — ग्राहक से दोबारा पूछें', 'Wrong code — ask the customer again', 'otp');
      await trx('deals').where({ id: r.id }).update({ status: 'STARTED', started_at: trx.fn.now() });
      await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'deal.start', entityType: 'deal', entityId: no, ip }, trx);
    });
    const r = await this.row(no);
    this.push(r);
    return this.view(r, u);
  }

  async finish(u: AuthUser, no: string, ip: string): Promise<DealView> {
    await this.db.transaction(async (trx) => {
      const { r, side } = await this.locked(trx, u, no);
      if (side !== 'PROVIDER') throw notFound();
      if (r.status !== 'STARTED') throw conflict('सवारी अभी शुरू नहीं हुई', { status: r.status }, 'It has not started');
      await trx('deals').where({ id: r.id }).update({ status: 'DONE', done_at: trx.fn.now() });
      await this.wallet.credit(trx, u.id, toPaise(String(r.provider_share)), 'RIDER_EARNING', no, 'गाड़ी की बुकिंग की कमाई');
      await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'deal.finish', entityType: 'deal', entityId: no, after: { share: String(r.provider_share) }, ip }, trx);
    });
    const r = await this.row(no);
    await this.tell(r, 'CUSTOMER', 'deal.done', 'सवारी पूरी हुई', `${no} — धन्यवाद!`, '');
    this.push(r);
    return this.view(r, u);
  }

  async cancel(u: AuthUser, no: string, reason: string | undefined, ip: string): Promise<DealView> {
    const side = await this.db.transaction(async (trx) => {
      const { r, side } = await this.locked(trx, u, no);
      if (!['TALK', 'AGREED', 'PAID'].includes(String(r.status))) throw conflict('यह अब रद्द नहीं हो सकता — कस्टमर केयर से बात करें', { status: r.status }, 'This can no longer be cancelled — talk to customer care');
      if (side === 'PROVIDER' && r.status === 'PAID' && (reason ?? '').trim().length < 3) throw rule('वजह लिखें (ग्राहक को दिखेगी)', 'Write a reason (the customer sees it)', 'reason');
      await this.close(trx, r, side, reason?.trim() || (side === 'CUSTOMER' ? 'ग्राहक ने रद्द की' : 'राइडर ने मना किया'), u.id, ip);
      return side;
    });
    const r = await this.row(no);
    const paid = r.paid_at !== null;
    await this.tell(r, side === 'CUSTOMER' ? 'PROVIDER' : 'CUSTOMER', 'deal.cancelled', 'बुकिंग रद्द', `${no} — ${String(r.cancel_reason)}${paid && side === 'PROVIDER' ? ' · पूरा पैसा आपके वॉलेट में' : ''}`, '');
    if (paid && side === 'PROVIDER') await this.tellAdmin(r, 'राइडर ने पक्की बुकिंग छोड़ी', `${no} · ${when(r.starts_at)} — ग्राहक को दूसरी गाड़ी दिलाएँ`, 'left');
    this.push(r);
    return this.view(r, u);
  }

  private async close(trx: Knex.Transaction, r: Row, role: string, reason: string, actorId: number | null, ip?: string): Promise<void> {
    const back = toPaise(String(r.amount_paid)) - toPaise(String(r.refunded_amount));
    await trx('deals').where({ id: r.id }).update({ status: 'CANCELLED', cancelled_at: trx.fn.now(), cancelled_by_role: role, cancel_reason: reason.slice(0, 255), refunded_amount: r.amount_paid });
    if (back > 0) await this.wallet.credit(trx, Number(r.customer_id), back, 'ORDER_REFUND', String(r.deal_number), 'बुकिंग रद्द — पूरा पैसा वापस', actorId);
    await this.audit.log({ actorId, actorRole: (role === 'PROVIDER' ? 'DELIVERY_BOY' : role) as never, action: 'deal.cancel', entityType: 'deal', entityId: String(r.deal_number), after: { refunded: fromPaise(Math.max(0, back)) }, reason, ip }, trx);
  }

  // ── lists ──
  async mine(u: AuthUser): Promise<DealListItem[]> {
    const rows = (await this.db('deals').where((w) => w.where({ customer_id: u.id }).orWhere({ provider_id: u.id })).orderByRaw("FIELD(status, 'STARTED', 'PAID', 'AGREED', 'TALK') = 0, FIELD(status, 'STARTED', 'PAID', 'AGREED', 'TALK'), id DESC").limit(50)) as Row[];
    return Promise.all(rows.map((r) => this.item(r, u.id)));
  }

  async one(u: AuthUser, no: string): Promise<DealView> {
    return this.view((await this.mineRow(u, no)).r, u);
  }

  async adminList(status: DealStatus | undefined, page: number): Promise<{ items: unknown[]; total: number }> {
    const q = this.db('deals as d').leftJoin('users as c', 'c.id', 'd.customer_id').leftJoin('users as p', 'p.id', 'd.provider_id').leftJoin('ride_vehicles as v', 'v.id', 'd.vehicle_id');
    if (status) q.where('d.status', status);
    const [{ n }] = (await q.clone().count({ n: '*' })) as { n: number }[];
    const rows = (await q.clone().orderByRaw("d.status = 'PAID' AND d.starts_at < NOW() DESC, d.id DESC").limit(50).offset((page - 1) * 50).select('d.*', 'c.name as customer_name', 'p.name as provider_name', 'v.kind as vehicle_kind', 'v.reg_no')) as Row[];
    return {
      total: Number(n),
      items: rows.map((r) => ({
        dealNumber: String(r.deal_number), status: r.status, vehicleKind: r.vehicle_kind, vehicleNo: r.reg_no, customerName: r.customer_name ?? null, providerName: r.provider_name ?? null,
        pickupLabel: r.pickup_label, dropLabel: r.drop_label, startsAt: iso(r.starts_at), price: r.price === null ? null : String(r.price), providerShare: String(r.provider_share), refunded: String(r.refunded_amount),
        cancelReason: r.cancel_reason ?? null, late: r.status === 'PAID' && new Date(r.starts_at as string).getTime() < Date.now(), createdAt: iso(r.created_at),
      })),
    };
  }

  /** Admin may end it at any time before it is done; the customer gets everything back. */
  async adminCancel(no: string, reason: string, actor: AuthUser, ip: string): Promise<void> {
    await this.db.transaction(async (trx) => {
      const r = (await trx('deals').where({ deal_number: no }).forUpdate().first()) as Row | undefined;
      if (!r) throw notFound();
      if (!OPEN.includes(r.status as DealStatus)) throw conflict('यह पहले ही बंद है', { status: r.status }, 'This is already closed');
      await this.close(trx, r, actor.role, reason, actor.id, ip);
    });
    const r = await this.row(no);
    for (const s of ['CUSTOMER', 'PROVIDER'] as const) await this.tell(r, s, 'deal.cancelled', 'बुकिंग रद्द', `${no} — ${reason}${s === 'CUSTOMER' && r.paid_at ? ' · पूरा पैसा आपके वॉलेट में' : ''}`, 'admin');
    this.push(r);
  }

  /** Every minute: a reminder an hour before, an alert when the rider has not started, and old talks closed. */
  async sweep(): Promise<number> {
    let n = 0;
    const soon = (await this.db('deals').where({ status: 'PAID' }).whereNull('reminded_at').where('starts_at', '<=', this.db.raw('NOW() + INTERVAL 60 MINUTE')).limit(100)) as Row[];
    for (const r of soon) {
      if (!(await this.db('deals').where({ id: r.id }).whereNull('reminded_at').update({ reminded_at: this.db.fn.now() }))) continue;
      await this.tell(r, 'PROVIDER', 'deal.soon', '⏰ बुकिंग का समय पास है', `${when(r.starts_at)} · ${String(r.pickup_label).slice(0, 80)}`, '', true);
      await this.tell(r, 'CUSTOMER', 'deal.soon', '⏰ आपकी गाड़ी आने वाली है', `${when(r.starts_at)} — राइडर को अपना 4 अंकों का कोड बताएँ`, '');
      n++;
    }
    const late = (await this.db('deals').where({ status: 'PAID' }).whereNull('late_alert_at').where('starts_at', '<', this.db.raw('NOW() - INTERVAL 15 MINUTE')).limit(100)) as Row[];
    for (const r of late) {
      if (!(await this.db('deals').where({ id: r.id }).whereNull('late_alert_at').update({ late_alert_at: this.db.fn.now() }))) continue;
      await this.tellAdmin(r, '⚠️ गाड़ी समय पर नहीं पहुँची', `${String(r.deal_number)} · ${when(r.starts_at)} — राइडर से बात करें, या रद्द करके पैसा लौटाएँ`, 'late');
      n++;
    }
    const dead = (await this.db('deals').where((w) => w.where('status', 'AGREED').where('starts_at', '<', this.db.fn.now())).orWhere((w) => w.where('status', 'TALK').where('updated_at', '<', this.db.raw('NOW() - INTERVAL 7 DAY'))).limit(200).pluck('id')) as number[];
    for (const id of dead) n += await this.db('deals').where({ id }).whereIn('status', ['TALK', 'AGREED']).update({ status: 'CANCELLED', cancelled_at: this.db.fn.now(), cancelled_by_role: 'SYSTEM', cancel_reason: 'समय निकल गया' });
    return n;
  }

  // ── helpers ──
  private async row(no: string): Promise<Row> {
    const r = (await this.db('deals').where({ deal_number: no }).first()) as Row | undefined;
    if (!r) throw notFound();
    return r;
  }
  private sideOf(r: Row, userId: number): Side {
    if (Number(r.customer_id) === userId) return 'CUSTOMER';
    if (Number(r.provider_id) === userId) return 'PROVIDER';
    throw notFound(); // a stranger learns nothing
  }
  private async mineRow(u: AuthUser, no: string): Promise<{ r: Row; side: Side }> {
    const r = await this.row(no);
    return { r, side: this.sideOf(r, u.id) };
  }
  private async locked(trx: Knex.Transaction, u: AuthUser, no: string): Promise<{ r: Row; side: Side }> {
    const r = (await trx('deals').where({ deal_number: no }).forUpdate().first()) as Row | undefined;
    if (!r) throw notFound();
    return { r, side: this.sideOf(r, u.id) };
  }

  private async tell(r: Row, to: Side, type: string, title: string, body: string, key: string, ring = false): Promise<void> {
    const no = String(r.deal_number);
    await this.notify
      .send({ userId: Number(to === 'CUSTOMER' ? r.customer_id : r.provider_id), type, title, body, linkUrl: link(to, no), channels: ['IN_APP', 'PUSH'], dedupeKey: `${type}:${no}:${to}:${key}`, ...(ring ? { data: { kind: 'ride_offer', dealNumber: no, ring: '1' } } : {}) })
      .catch(() => undefined);
    this.push(r);
  }
  private async tellAdmin(r: Row, title: string, body: string, key: string): Promise<void> {
    await this.notify.sendToPermission('rides.verify', { type: 'deal.admin', title, body, linkUrl: '/admin/deals', channels: ['IN_APP', 'PUSH'], dedupeKey: `deal:${key}:${String(r.deal_number)}` }).catch(() => undefined);
  }
  private push(r: Row): void {
    const p = { dealNumber: String(r.deal_number) };
    this.gateway.emitChat(Number(r.customer_id), 'deal.update', p);
    this.gateway.emitChat(Number(r.provider_id), 'deal.update', p);
  }

  private async item(r: Row, userId: number): Promise<DealListItem> {
    const side = this.sideOf(r, userId);
    const [other, v] = await Promise.all([
      this.db('users').where({ id: side === 'CUSTOMER' ? r.provider_id : r.customer_id }).first('name') as Promise<{ name: string | null } | undefined>,
      this.db('ride_vehicles').where({ id: r.vehicle_id }).first('kind', 'model', 'colour', 'seats', 'reg_no') as Promise<Row | undefined>,
    ]);
    const booked = ['PAID', 'STARTED', 'DONE'].includes(String(r.status));
    return {
      dealNumber: String(r.deal_number),
      status: r.status as DealStatus,
      side,
      otherName: (other?.name ?? (side === 'CUSTOMER' ? 'राइडर' : 'ग्राहक')).trim().split(/\s+/)[0]!,
      vehicle: { kind: v?.kind as RideVehicleKind, model: String(v?.model ?? ''), colour: (v?.colour as string | null) ?? null, seats: Number(v?.seats ?? 1), regNo: booked || side === 'PROVIDER' ? String(v?.reg_no ?? '') : null },
      price: r.price === null ? null : String(r.price),
      startsAt: iso(r.starts_at),
      pickup: r.pickup_label ? { lat: String(r.pickup_lat), lng: String(r.pickup_lng), label: String(r.pickup_label) } : null,
      drop: r.drop_label ? { lat: String(r.drop_lat), lng: String(r.drop_lng), label: String(r.drop_label) } : null,
    };
  }

  private async view(r: Row, u: AuthUser): Promise<DealView> {
    const it = await this.item(r, u.id);
    const offered = r.status === 'TALK' && r.offer_by !== null;
    return {
      ...it,
      note: (r.note as string | null) ?? null,
      offerVersion: Number(r.offer_version),
      offerMine: r.offer_by === null ? null : r.offer_by === it.side,
      canOffer: ['TALK', 'AGREED'].includes(it.status),
      canAccept: offered && r.offer_by !== it.side,
      canPay: it.side === 'CUSTOMER' && it.status === 'AGREED',
      canCancel: ['TALK', 'AGREED', 'PAID'].includes(it.status),
      ...(it.side === 'CUSTOMER' && it.status === 'PAID' ? { otp: String(r.start_otp) } : {}),
      ...(it.side === 'PROVIDER' ? { earning: String(r.provider_share) } : {}),
      amountPaid: String(r.amount_paid),
      refunded: String(r.refunded_amount),
      cancelReason: (r.cancel_reason as string | null) ?? null,
      createdAt: iso(r.created_at)!,
    };
  }
}
