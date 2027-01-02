import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type { Knex } from 'knex';
import type { DealExtra, DealListItem, DealStatus, DealView, RideVehicleCard, RideVehicleKind, WorkUnit } from '@fb/shared-types';
import { FeedbackService } from '../feedback/feedback.service';
import { KNEX } from '../../database/knex.provider';
import { ENV, type Env } from '../../config/config.module';
import { AppError, conflict, notFound } from '../../common/errors';
import { fromPaise, percentOf, toPaise } from '../../common/utils/money';
import { fourDigitCode } from '../../common/utils/ids';
import { istDate, istYmd, toSqlDateTime } from '../../common/utils/time';
import { isGlobalAdmin, type AuthUser } from '../../common/types';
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
import { EscalationsService } from '../escalations/escalations.service';
import { RingsService } from '../escalations/rings.service';
import { TalkService } from '../chat/talk.service';
import { WorkService } from '../work/work.service';

type Row = Record<string, unknown>;
type Side = 'CUSTOMER' | 'PROVIDER';
export const DEAL_PREFIX = 'DL-';
/** extra money of a job has its own payment reference: DX-<day>-<deal>-<n> */
export const EXTRA_PREFIX = 'DX-';
const OPEN: DealStatus[] = ['TALK', 'AGREED', 'PAID', 'STARTED'];
const rule = (hi: string, en: string, field?: string): AppError => new AppError('BUSINESS_RULE', { reason: hi, reasonEn: en }, field ? { field } : undefined);
const iso = (v: unknown): string | null => (v ? new Date(v as string).toISOString() : null);
const isWork = (r: Row): boolean => r.kind === 'WORK';
const link = (side: Side, r: Row): string => `/${side === 'CUSTOMER' ? 'mera' : isWork(r) ? 'worker' : 'delivery'}/deals/${String(r.deal_number)}`;
const when = (v: unknown): string => new Date(v as string).toLocaleString('hi-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' });

export type OfferInput = { price: number; date: string; time: string; pickup: { lat: number; lng: number; label: string; villageId?: number | null }; drop?: { lat: number; lng: number; label: string }; note?: string };
export type BookInput = { adId: number; qty: number } & Omit<OfferInput, 'price' | 'drop'>;

/**
 * v2 P14d (C192, owner 26 Dec) — a vehicle for a later time. The customer picks a vehicle from the list and talks to its
 * rider; either side writes the offer (price, day, time, from, to) and the OTHER side says yes to exactly that version.
 * Then the customer pays in full; the rider starts with the customer's 4-digit code and finishes; his share goes to
 * his wallet and the admin's payout list. Before the start anyone may call it off — all money goes back.
 *
 * v2 P14e (C195–C198) — the same talk for a job (kind WORK): one place instead of two, a listed price can be booked and paid
 * at once, the code is given when the job is DONE, and more work on the spot is asked and paid as an extra before it is done.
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
    private readonly work: WorkService,
    private readonly escalations: EscalationsService,
    private readonly rings: RingsService,
    private readonly talk: TalkService,
    private readonly feedback: FeedbackService,
  ) {}

  onModuleInit(): void {
    this.payments.registerExternal(DEAL_PREFIX, (ref, id, amt) => this.captured(ref, id, amt));
    this.payments.registerExternal(EXTRA_PREFIX, (ref, id, amt) => this.extraCaptured(ref, id, amt));
    this.cron.register({ name: 'deals:sweep', schedule: { fast: true }, run: async () => `${await this.sweep()} changed` });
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
    const cards = rows.map((r) => ({
      vehicleId: Number(r.id),
      riderId: Number(r.rider_id),
      kind: r.kind as RideVehicleKind,
      model: String(r.model),
      colour: (r.colour as string | null) ?? null,
      seats: Number(r.seats),
      riderName: String(r.name ?? 'राइडर').trim().split(/\s+/)[0]!,
      trips: trips.get(Number(r.rider_id)) ?? 0,
      onDuty: Number(r.is_available) === 1,
      updatedAt: iso(r.updated_at)!,
    }));
    return this.talk.buttons('LATER_RIDE', await this.feedback.dress(cards, ['VEHICLE', (c) => c.vehicleId], ['RIDER', (c) => c.riderId]), (c) => ({ partner: c.riderId, category: c.kind }));
  }

  // ── talk and agree ──
  async open(u: AuthUser, vehicleId: number): Promise<DealView> {
    await this.gate();
    if (!(await this.vehicles.readyVehicleIds()).includes(vehicleId)) throw notFound();
    const v = (await this.db('ride_vehicles').where({ id: vehicleId }).first('id', 'rider_id')) as { id: number; rider_id: number };
    if (Number(v.rider_id) === u.id) throw conflict('यह आपकी अपनी गाड़ी है', undefined, 'This is your own vehicle');
    const no = await this.db.transaction((trx) => this.begin(trx, u.id, { vehicle_id: vehicleId }, { kind: 'RIDE', provider_id: Number(v.rider_id) }));
    return this.view(await this.row(no), u);
  }

  /** C195 — a job whose price has to be talked about. */
  async openWork(u: AuthUser, adId: number): Promise<DealView> {
    const ad = await this.work.bookable(adId);
    if (ad.workerId === u.id) throw conflict('यह आपका अपना काम है', undefined, 'This is your own job');
    const no = await this.db.transaction((trx) => this.begin(trx, u.id, { ad_id: adId }, { kind: 'WORK', provider_id: ad.workerId, work_title: ad.title, work_unit: ad.unit }));
    return this.view(await this.row(no), u);
  }

  /** C195 — a listed price: that is already the worker's yes, so the customer only pays. The price is the server's, never the client's. */
  async bookWork(u: AuthUser, b: BookInput): Promise<DealView> {
    const ad = await this.work.bookable(b.adId);
    if (ad.workerId === u.id) throw conflict('यह आपका अपना काम है', undefined, 'This is your own job');
    if (ad.priceMode !== 'FIXED' || ad.price === null) throw conflict('इस काम का दाम चैट में तय होता है', undefined, 'The price of this job is agreed in chat');
    const price = (toPaise(ad.price) * b.qty) / 100;
    const place = await this.checked({ ...b, price }, 'WORK');
    const pct = await this.commission('WORK');
    const total = toPaise(String(price));
    const no = await this.db.transaction(async (trx) => {
      await trx('users').where({ id: ad.workerId }).forUpdate().first('id');
      await this.assertFree(trx, ad.workerId, place.at, this.ends(place.at, ad.unit, b.qty));
      const n = await this.begin(trx, u.id, { ad_id: b.adId }, { kind: 'WORK', provider_id: ad.workerId, work_title: ad.title, work_unit: ad.unit });
      await trx('deals').where({ deal_number: n }).update({
        ...place.row, status: 'AGREED', agreed_at: trx.fn.now(), qty: b.qty, ends_at: toSqlDateTime(this.ends(place.at, ad.unit, b.qty)), offer_by: 'PROVIDER', offer_version: trx.raw('offer_version + 1'), waiting_since: null,
        commission_pct: pct.toFixed(2), provider_share: fromPaise(total - percentOf(total, pct)),
      });
      return n;
    });
    return this.view(await this.row(no), u);
  }

  /** The open talk about the same thing again, or a new one (at most 5 at a time). */
  private async begin(trx: Knex.Transaction, customerId: number, about: { vehicle_id: number } | { ad_id: number }, row: Row): Promise<string> {
    await trx('users').where({ id: customerId }).forUpdate().first('id'); // a double tap waits here
    const had = await trx('deals').where({ customer_id: customerId, ...about }).whereIn('status', ['TALK', 'AGREED']).first('deal_number');
    if (had) return String(had.deal_number);
    const [{ n }] = (await trx('deals').where({ customer_id: customerId }).whereIn('status', ['TALK', 'AGREED']).count({ n: '*' })) as { n: number }[];
    if (Number(n) >= 5) throw conflict('एक साथ 5 से ज़्यादा लोगों से बात नहीं — पहले किसी को बंद करें', undefined, 'At most 5 talks at a time — close one first');
    await trx.raw('INSERT INTO deal_number_seq (day, n) VALUES (?, LAST_INSERT_ID(1)) ON DUPLICATE KEY UPDATE n = LAST_INSERT_ID(n + 1)', [istDate()]);
    const seq = Number(((await trx.raw('SELECT LAST_INSERT_ID() AS n')) as [{ n: number }[]])[0][0].n);
    const number = `${DEAL_PREFIX}${istYmd()}-${String(seq).padStart(4, '0')}`;
    await trx('deals').insert({ deal_number: number, customer_id: customerId, ...about, ...row, start_otp: fourDigitCode() });
    return number;
  }

  private async commission(kind: 'RIDE' | 'WORK'): Promise<number> {
    return Math.min(50, Math.max(0, Number(await this.settings.str(kind === 'WORK' ? 'worker_commission_pct' : 'ride_commission_pct', '0')) || 0));
  }
  private maxPrice(kind: 'RIDE' | 'WORK'): Promise<number> {
    return kind === 'WORK' ? this.settings.int('work_max_price', 50000) : this.settings.int('deal_max_price', 20000);
  }
  /** Until when a job keeps its worker busy: day work by its days, anything else two hours. */
  private ends(at: Date, unit: unknown, qty: number): Date {
    return new Date(at.getTime() + (unit === 'DAY' ? (qty - 1) * 86_400_000 + 8 * 3600_000 : 2 * 3600_000));
  }
  /** One person, one place at a time (C165) — against jobs already paid. */
  private async assertFree(conn: Knex | Knex.Transaction, workerId: number, from: Date, to: Date, exceptId = 0): Promise<void> {
    const clash = await conn('deals').where({ provider_id: workerId, kind: 'WORK' }).whereIn('status', ['PAID', 'STARTED']).whereNot('id', exceptId).where('starts_at', '<', toSqlDateTime(to)).where('ends_at', '>', toSqlDateTime(from)).first('id');
    if (clash) throw conflict('इस समय इनका दूसरा काम पक्का है — कोई और समय चुनें', undefined, 'Already booked at this time — pick another time');
  }

  /** Place(s), time and price of an offer: checked once, for both kinds. */
  private async checked(b: OfferInput, kind: 'RIDE' | 'WORK'): Promise<{ at: Date; row: Row }> {
    const p = assertPointInIndia(b.pickup, 'pickup');
    if (kind === 'RIDE' && !b.drop) throw new AppError('VALIDATION_FAILED', {}, { field: 'drop' });
    const d = kind === 'RIDE' ? assertPointInIndia(b.drop!, 'drop') : null;
    if (!(await this.rides.pickupServed(p, b.pickup.villageId ?? null))) throw kind === 'WORK' ? rule('काम की जगह हमारे गाँवों में होनी चाहिए', 'The place of work must be in our villages', 'pickup') : rule('पिकअप हमारे गाँवों में होना चाहिए', 'The pickup must be in our villages', 'pickup');
    const max = await this.maxPrice(kind);
    if (b.price > max) throw rule(`दाम ₹${max} से ज़्यादा नहीं हो सकता`, `The price cannot be more than ₹${max}`, 'price');
    const at = new Date(`${b.date}T${b.time}:00+05:30`);
    if (Number.isNaN(at.getTime()) || istDate(at) !== b.date) throw rule('तारीख़ सही नहीं है', 'The date is not valid', 'date');
    if (at.getTime() < Date.now() + 30 * 60_000) throw kind === 'WORK' ? rule('समय अभी से कम से कम 30 मिनट बाद का रखें', 'Pick a time at least 30 minutes from now', 'time') : rule('समय अभी से कम से कम 30 मिनट बाद का रखें — तुरंत चाहिए तो ऊपर "अभी सवारी" लें', 'Pick a time at least 30 minutes from now — for right now use the instant ride', 'time');
    const ahead = await this.settings.int('deal_days_ahead', 60);
    if (at.getTime() > Date.now() + ahead * 86_400_000) throw rule(`${ahead} दिन से आगे की बुकिंग नहीं`, `No booking more than ${ahead} days ahead`, 'date');
    return {
      at,
      row: {
        price: b.price.toFixed(2), starts_at: toSqlDateTime(at), note: b.note?.trim() || null, pickup_lat: p.lat, pickup_lng: p.lng, pickup_label: b.pickup.label.trim(),
        drop_lat: d?.lat ?? null, drop_lng: d?.lng ?? null, drop_label: b.drop && d ? b.drop.label.trim() : null,
      },
    };
  }

  async offer(u: AuthUser, no: string, b: OfferInput): Promise<DealView> {
    const kind = (await this.mineRow(u, no)).r.kind as 'RIDE' | 'WORK';
    const c = await this.checked(b, kind);
    const side = await this.db.transaction(async (trx) => {
      const { r, side } = await this.locked(trx, u, no);
      if (!['TALK', 'AGREED'].includes(String(r.status))) throw conflict('अब दाम या समय नहीं बदल सकता', { status: r.status }, 'The price and time can no longer change');
      await trx('deals').where({ id: r.id }).update({
        ...c.row, status: 'TALK', agreed_at: null, offer_by: side, offer_version: Number(r.offer_version) + 1, ends_at: kind === 'WORK' ? toSqlDateTime(this.ends(c.at, r.work_unit, Number(r.qty))) : null,
        waiting_since: side === 'CUSTOMER' ? trx.raw('COALESCE(waiting_since, NOW())') : null, ...(side === 'PROVIDER' ? { wait_alert_at: null } : {}),
      });
      return side;
    });
    const r = await this.row(no);
    if (side === 'PROVIDER') await this.escalations.resolve('WORK_REPLY', Number(r.id), 'ANSWERED', u.id);
    const title = side === 'PROVIDER' ? (isWork(r) ? 'मिस्त्री ने दाम बताया' : 'राइडर ने दाम बताया') : isWork(r) ? `${String(r.work_title)} — ग्राहक का दाम` : 'गाड़ी की बुकिंग — नया दाम';
    await this.tell(r, side === 'CUSTOMER' ? 'PROVIDER' : 'CUSTOMER', 'deal.offer', title, `₹${Number(r.price)} · ${when(r.starts_at)} — ठीक लगे तो "मंज़ूर है" दबाएँ`, `v${Number(r.offer_version)}`, side === 'CUSTOMER');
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
      if (isWork(r)) await this.assertFree(trx, Number(r.provider_id), new Date(r.starts_at as string), new Date(r.ends_at as string), Number(r.id));
      const pct = await this.commission(r.kind as 'RIDE' | 'WORK');
      const price = toPaise(String(r.price));
      await trx('deals').where({ id: r.id }).update({ status: 'AGREED', agreed_at: trx.fn.now(), waiting_since: null, commission_pct: pct.toFixed(2), provider_share: fromPaise(price - percentOf(price, pct)) });
    });
    const r = await this.row(no);
    const by = r.offer_by === 'CUSTOMER' ? 'PROVIDER' : 'CUSTOMER';
    if (by === 'PROVIDER') await this.escalations.resolve('WORK_REPLY', Number(r.id), 'ANSWERED', u.id);
    if (by === 'PROVIDER') await this.tell(r, 'CUSTOMER', 'deal.agreed', isWork(r) ? 'दाम मंज़ूर — अब भुगतान करें' : 'राइडर राज़ी हैं — अब भुगतान करें', `₹${Number(r.price)} · ${when(r.starts_at)} — पैसा देते ही बुकिंग पक्की`, `v${Number(r.offer_version)}`);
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
        if (isWork(r)) await this.lockFree(trx, r);
        await this.wallet.debit(trx, u.id, toPaise(String(r.price)), 'ORDER_PAYMENT', no, isWork(r) ? String(r.work_title) : 'गाड़ी की बुकिंग');
        await trx('deals').where({ id: r.id }).update({ status: 'PAID', pay_method: 'WALLET', amount_paid: r.price, paid_at: trx.fn.now() });
        await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'deal.pay', entityType: 'deal', entityId: no, after: { price: String(r.price), pay: 'WALLET' } }, trx);
      });
      await this.paidNews(no);
      return this.view(await this.row(no), u);
    }
    const r = await this.row(no);
    if (Number(r.customer_id) !== u.id) throw notFound();
    this.payable(r);
    if (isWork(r)) await this.assertFree(this.db, Number(r.provider_id), new Date(r.starts_at as string), new Date(r.ends_at as string), Number(r.id));
    const returnUrl = this.returnUrl(no, no, client);
    return { ...(await this.view(r, u)), session: await this.payments.externalSession({ ref: no, amount: String(r.price), userId: u.id, returnUrl }) };
  }

  private returnUrl(ref: string, no: string, client: 'web' | 'app'): string {
    return client === 'app' ? `${this.env.APP_URL}/pay/done?o=${encodeURIComponent(ref)}` : `${this.env.APP_URL}/mera/deals/${encodeURIComponent(no)}?check=1`;
  }
  /** Two customers paying the same man for the same hour: the second one waits for his row and is told. */
  private async lockFree(trx: Knex.Transaction, r: Row): Promise<void> {
    await trx('users').where({ id: r.provider_id }).forUpdate().first('id');
    await this.assertFree(trx, Number(r.provider_id), new Date(r.starts_at as string), new Date(r.ends_at as string), Number(r.id));
  }

  private payable(r: Row): void {
    if (r.status !== 'AGREED') throw conflict(r.status === 'TALK' ? 'पहले दोनों की हाँ हो, फिर भुगतान' : 'इसका भुगतान हो चुका है या यह बंद है', { status: r.status }, r.status === 'TALK' ? 'Both sides agree first, then pay' : 'Already paid or closed');
    if (new Date(r.starts_at as string).getTime() < Date.now()) throw conflict('यह समय निकल गया — नया समय तय करें', undefined, 'This time has passed — agree on a new one');
  }

  async check(u: AuthUser, no: string): Promise<DealView> {
    const { r } = await this.mineRow(u, no);
    if (r.status === 'AGREED' || r.status === 'CANCELLED') await this.payments.externalReconcile(no).catch((e) => Log.warn('deal.reconcile_failed', { err: String(e) }));
    for (const ref of (await this.db('deal_extras').where({ deal_id: r.id, status: 'ASKED' }).pluck('ref')) as string[]) await this.payments.externalReconcile(ref).catch((e) => Log.warn('deal.reconcile_failed', { err: String(e) }));
    return this.view(await this.row(no), u);
  }

  /** Cashfree said paid: the agreed price while it is agreed → booked; anything else goes back to the wallet whole. */
  private async captured(no: string, gatewayPaymentId: string | null, amountPaise: number | null): Promise<void> {
    const res = await this.db.transaction(async (trx) => {
      const r = (await trx('deals').where({ deal_number: no }).forUpdate().first()) as Row | undefined;
      if (!r || !(await this.payments.firstSeen(trx, no, gatewayPaymentId, amountPaise))) return null;
      const got = amountPaise ?? 0;
      const price = toPaise(String(r.price ?? '0'));
      const free = !isWork(r) || r.status !== 'AGREED' || (await this.lockFree(trx, r).then(() => true, () => false));
      if (r.status === 'AGREED' && got >= price && free) {
        await trx('deals').where({ id: r.id }).update({ status: 'PAID', pay_method: 'ONLINE', amount_paid: r.price, gateway_payment_id: gatewayPaymentId, paid_at: trx.fn.now() });
        if (got > price) await this.wallet.credit(trx, Number(r.customer_id), got - price, 'ORDER_REFUND', no, 'बुकिंग: ज़्यादा आया पैसा वापस');
        return 'ok';
      }
      if (got > 0) await this.wallet.credit(trx, Number(r.customer_id), got, 'ORDER_REFUND', no, 'बुकिंग का पैसा वापस');
      return 'back';
    });
    if (res === 'ok') await this.paidNews(no);
    if (res === 'back') await this.tell(await this.row(no), 'CUSTOMER', 'deal.refunded', 'पैसा आपके वॉलेट में', `${no}: दाम या समय बदल चुका था, या वह समय भर गया — पूरा पैसा वॉलेट में लौटाया`, String(gatewayPaymentId));
  }

  private async paidNews(no: string): Promise<void> {
    const r = await this.row(no);
    await this.tell(r, 'PROVIDER', 'deal.paid', '✅ बुकिंग पक्की — पैसा आ गया', `${when(r.starts_at)} · ${isWork(r) ? `${String(r.work_title)} · ${String(r.pickup_label).slice(0, 80)}` : `${String(r.pickup_label).slice(0, 60)} → ${String(r.drop_label).slice(0, 60)}`} · समय पर पहुँचें`, '', true);
    this.push(r);
  }

  // ── the day itself ──
  async start(u: AuthUser, no: string, otp: string | undefined, ip: string): Promise<DealView> {
    await this.db.transaction(async (trx) => {
      const { r, side } = await this.locked(trx, u, no);
      if (side !== 'PROVIDER') throw notFound();
      if (r.status !== 'PAID') throw conflict('यह कदम अभी नहीं', { status: r.status }, 'Not at this step');
      if (!isWork(r) && otp !== String(r.start_otp)) throw rule('कोड सही नहीं — ग्राहक से दोबारा पूछें', 'Wrong code — ask the customer again', 'otp');
      await trx('deals').where({ id: r.id }).update({ status: 'STARTED', started_at: trx.fn.now() });
      await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'deal.start', entityType: 'deal', entityId: no, ip }, trx);
    });
    const r = await this.row(no);
    this.push(r);
    return this.view(r, u);
  }

  /** A job ends with the customer's code (he has seen the work); a ride just ends. */
  async finish(u: AuthUser, no: string, otp: string | undefined, ip: string): Promise<DealView> {
    await this.db.transaction(async (trx) => {
      const { r, side } = await this.locked(trx, u, no);
      if (side !== 'PROVIDER') throw notFound();
      if (r.status !== 'STARTED') throw conflict(isWork(r) ? 'काम अभी शुरू नहीं हुआ' : 'सवारी अभी शुरू नहीं हुई', { status: r.status }, 'It has not started');
      if (isWork(r) && otp !== String(r.start_otp)) throw rule('कोड सही नहीं — ग्राहक से दोबारा पूछें', 'Wrong code — ask the customer again', 'otp');
      await this.done(trx, r);
      await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'deal.finish', entityType: 'deal', entityId: no, after: { share: String(r.provider_share) }, ip }, trx);
    });
    const r = await this.row(no);
    await this.tell(r, 'CUSTOMER', 'deal.done', isWork(r) ? 'काम पूरा हुआ' : 'सवारी पूरी हुई', `${no} — धन्यवाद!`, '');
    this.push(r);
    return this.view(r, u);
  }

  private async done(trx: Knex.Transaction, r: Row): Promise<void> {
    await trx('deals').where({ id: r.id }).update({ status: 'DONE', done_at: trx.fn.now() });
    await trx('deal_extras').where({ deal_id: r.id, status: 'ASKED' }).update({ status: 'CLOSED' });
    await this.wallet.credit(trx, Number(r.provider_id), toPaise(String(r.provider_share)), 'RIDER_EARNING', String(r.deal_number), isWork(r) ? `${String(r.work_title)} — काम की कमाई` : 'गाड़ी की बुकिंग की कमाई');
  }

  // ── more work on the spot (C197) ──
  async askExtra(u: AuthUser, no: string, amount: number, reason: string): Promise<DealView> {
    const x = await this.db.transaction(async (trx) => {
      const { r, side } = await this.locked(trx, u, no);
      if (side !== 'PROVIDER' || !isWork(r)) throw notFound();
      if (!['PAID', 'STARTED'].includes(String(r.status))) throw conflict('और पैसा सिर्फ़ पक्की बुकिंग पर माँगा जा सकता है', { status: r.status }, 'More money can be asked only on a paid booking');
      if (await trx('deal_extras').where({ deal_id: r.id, status: 'ASKED' }).first('id')) throw conflict('एक माँग का जवाब बाकी है', undefined, 'One request is still waiting for an answer');
      const max = await this.maxPrice('WORK');
      if (Number(r.amount_paid) + amount > max) throw rule(`कुल दाम ₹${max} से ज़्यादा नहीं हो सकता`, `The total cannot be more than ₹${max}`, 'amount');
      const [{ n }] = (await trx('deal_extras').where({ deal_id: r.id }).count({ n: '*' })) as { n: number }[];
      if (Number(n) >= 20) throw conflict('इस बुकिंग पर और माँग नहीं हो सकती', undefined, 'No more requests on this booking');
      const p = toPaise(String(amount));
      const [id] = await trx('deal_extras').insert({ deal_id: r.id, ref: `${EXTRA_PREFIX}${no.slice(DEAL_PREFIX.length)}-${Number(n) + 1}`, amount: amount.toFixed(2), provider_share: fromPaise(p - percentOf(p, Number(r.commission_pct))), reason: reason.trim() });
      return Number(id);
    });
    const r = await this.row(no);
    await this.tell(r, 'CUSTOMER', 'deal.extra', `और काम के ₹${amount} माँगे हैं`, `${reason.trim().slice(0, 120)} — ठीक लगे तो भुगतान करें, नहीं तो मना कर दें`, String(x));
    return this.view(r, u);
  }

  async refuseExtra(u: AuthUser, no: string, id: number): Promise<DealView> {
    await this.db.transaction(async (trx) => {
      const { r, side } = await this.locked(trx, u, no);
      if (side !== 'CUSTOMER') throw notFound();
      if (!(await trx('deal_extras').where({ id, deal_id: r.id, status: 'ASKED' }).update({ status: 'REFUSED' }))) throw conflict('यह माँग अब खुली नहीं है', undefined, 'This request is no longer open');
    });
    const r = await this.row(no);
    await this.tell(r, 'PROVIDER', 'deal.extra_no', 'ग्राहक ने और पैसे के लिए मना किया', 'जितना तय हुआ था उतना ही काम करें, या चैट में बात करें', String(id));
    return this.view(r, u);
  }

  async payExtra(u: AuthUser, no: string, id: number, method: 'WALLET' | 'ONLINE', client: 'web' | 'app'): Promise<DealView & { session?: unknown }> {
    if (method === 'WALLET') {
      const x = await this.db.transaction(async (trx) => {
        const { r, side } = await this.locked(trx, u, no);
        if (side !== 'CUSTOMER') throw notFound();
        const e = (await trx('deal_extras').where({ id, deal_id: r.id }).forUpdate().first()) as Row | undefined;
        if (!e) throw notFound();
        if (e.status !== 'ASKED' || !['PAID', 'STARTED'].includes(String(r.status))) throw conflict('यह माँग अब खुली नहीं है', undefined, 'This request is no longer open');
        await this.wallet.debit(trx, u.id, toPaise(String(e.amount)), 'ORDER_PAYMENT', no, `और काम — ${String(e.reason).slice(0, 80)}`);
        await this.extraPaid(trx, r, e, 'WALLET', null);
        return e;
      });
      await this.extraNews(no, x);
      return this.view(await this.row(no), u);
    }
    const { r, side } = await this.mineRow(u, no);
    const e = side === 'CUSTOMER' ? ((await this.db('deal_extras').where({ id, deal_id: r.id }).first()) as Row | undefined) : undefined;
    if (!e) throw notFound();
    if (e.status !== 'ASKED' || !['PAID', 'STARTED'].includes(String(r.status))) throw conflict('यह माँग अब खुली नहीं है', undefined, 'This request is no longer open');
    return { ...(await this.view(r, u)), session: await this.payments.externalSession({ ref: String(e.ref), amount: String(e.amount), userId: u.id, returnUrl: this.returnUrl(String(e.ref), no, client) }) };
  }

  private async extraPaid(trx: Knex.Transaction, r: Row, e: Row, method: 'WALLET' | 'ONLINE', gatewayId: string | null): Promise<void> {
    await trx('deal_extras').where({ id: e.id }).update({ status: 'PAID', pay_method: method, gateway_payment_id: gatewayId, paid_at: trx.fn.now() });
    await trx('deals').where({ id: r.id }).update({ amount_paid: trx.raw('amount_paid + ?', [e.amount as string]), provider_share: trx.raw('provider_share + ?', [e.provider_share as string]) });
    await this.audit.log({ actorId: Number(r.customer_id), actorRole: 'CUSTOMER' as never, action: 'deal.extra_pay', entityType: 'deal', entityId: String(r.deal_number), after: { amount: String(e.amount), pay: method } }, trx);
  }
  private async extraNews(no: string, e: Row): Promise<void> {
    await this.tell(await this.row(no), 'PROVIDER', 'deal.extra_paid', `✅ और ₹${Number(e.amount)} आ गए`, `${String(e.reason).slice(0, 120)} — अब यह काम करें`, String(e.id));
  }

  private async extraCaptured(ref: string, gatewayPaymentId: string | null, amountPaise: number | null): Promise<void> {
    const res = await this.db.transaction(async (trx) => {
      const x = (await trx('deal_extras').where({ ref }).first('deal_id')) as { deal_id: number } | undefined;
      const r = x ? ((await trx('deals').where({ id: x.deal_id }).forUpdate().first()) as Row) : undefined; // the deal first, as everywhere
      const e = r ? ((await trx('deal_extras').where({ ref }).forUpdate().first()) as Row) : undefined;
      if (!r || !e || !(await this.payments.firstSeen(trx, ref, gatewayPaymentId, amountPaise))) return null;
      const got = amountPaise ?? 0;
      const due = toPaise(String(e.amount));
      const ok = e.status === 'ASKED' && ['PAID', 'STARTED'].includes(String(r.status)) && got >= due;
      if (ok) await this.extraPaid(trx, r, e, 'ONLINE', gatewayPaymentId);
      const back = ok ? got - due : got;
      if (back > 0) await this.wallet.credit(trx, Number(r.customer_id), back, 'ORDER_REFUND', String(r.deal_number), 'और काम का पैसा वापस');
      return { ok, e, no: String(r.deal_number) };
    });
    if (res?.ok) await this.extraNews(res.no, res.e);
    else if (res) await this.tell(await this.row(res.no), 'CUSTOMER', 'deal.refunded', 'पैसा आपके वॉलेट में', `${res.no}: वह माँग बंद हो चुकी थी — पूरा पैसा वॉलेट में लौटाया`, String(gatewayPaymentId));
  }

  async cancel(u: AuthUser, no: string, reason: string | undefined, ip: string): Promise<DealView> {
    const side = await this.db.transaction(async (trx) => {
      const { r, side } = await this.locked(trx, u, no);
      if (!['TALK', 'AGREED', 'PAID'].includes(String(r.status))) throw conflict('यह अब रद्द नहीं हो सकता — कस्टमर केयर से बात करें', { status: r.status }, 'This can no longer be cancelled — talk to customer care');
      if (side === 'PROVIDER' && r.status === 'PAID' && (reason ?? '').trim().length < 3) throw rule('वजह लिखें (ग्राहक को दिखेगी)', 'Write a reason (the customer sees it)', 'reason');
      await this.close(trx, r, side, reason?.trim() || (side === 'CUSTOMER' ? 'ग्राहक ने रद्द की' : isWork(r) ? 'मिस्त्री ने मना किया' : 'राइडर ने मना किया'), u.id, ip);
      return side;
    });
    const r = await this.row(no);
    const paid = r.paid_at !== null;
    await this.tell(r, side === 'CUSTOMER' ? 'PROVIDER' : 'CUSTOMER', 'deal.cancelled', 'बुकिंग रद्द', `${no} — ${String(r.cancel_reason)}${paid && side === 'PROVIDER' ? ' · पूरा पैसा आपके वॉलेट में' : ''}`, '');
    if (paid && side === 'PROVIDER') await this.tellAdmin(r, isWork(r) ? 'मिस्त्री ने पक्की बुकिंग छोड़ी' : 'राइडर ने पक्की बुकिंग छोड़ी', `${no} · ${when(r.starts_at)} — ग्राहक को ${isWork(r) ? 'दूसरा आदमी' : 'दूसरी गाड़ी'} दिलाएँ`, 'left');
    if (side === 'PROVIDER') await this.escalations.resolve('WORK_REPLY', Number(r.id), 'CANCELLED', u.id);
    this.push(r);
    return this.view(r, u);
  }

  private async close(trx: Knex.Transaction, r: Row, role: string, reason: string, actorId: number | null, ip?: string): Promise<void> {
    const back = toPaise(String(r.amount_paid)) - toPaise(String(r.refunded_amount));
    await trx('deals').where({ id: r.id }).update({ status: 'CANCELLED', cancelled_at: trx.fn.now(), cancelled_by_role: role, cancel_reason: reason.slice(0, 255), refunded_amount: r.amount_paid, waiting_since: null });
    await trx('deal_extras').where({ deal_id: r.id, status: 'ASKED' }).update({ status: 'CLOSED' });
    if (back > 0) await this.wallet.credit(trx, Number(r.customer_id), back, 'ORDER_REFUND', String(r.deal_number), 'बुकिंग रद्द — पूरा पैसा वापस', actorId);
    await this.audit.log({ actorId, actorRole: (role === 'PROVIDER' ? (isWork(r) ? 'WORKER' : 'DELIVERY_BOY') : role) as never, action: 'deal.cancel', entityType: 'deal', entityId: String(r.deal_number), after: { refunded: fromPaise(Math.max(0, back)) }, reason, ip }, trx);
  }

  // ── lists ──
  async mine(u: AuthUser): Promise<DealListItem[]> {
    const rows = (await this.db('deals').where((w) => w.where({ customer_id: u.id }).orWhere({ provider_id: u.id })).orderByRaw("FIELD(status, 'STARTED', 'PAID', 'AGREED', 'TALK') = 0, FIELD(status, 'STARTED', 'PAID', 'AGREED', 'TALK'), id DESC").limit(50)) as Row[];
    return Promise.all(rows.map((r) => this.item(r, u.id)));
  }

  async one(u: AuthUser, no: string): Promise<DealView> {
    return this.view((await this.mineRow(u, no)).r, u);
  }

  /** Rides are for whoever checks rides; jobs for whoever hands out work. */
  private kinds(a: AuthUser): string[] {
    return [...(isGlobalAdmin(a) || a.permissions.has('rides.verify') ? ['RIDE'] : []), ...(isGlobalAdmin(a) || a.permissions.has('delivery.assign') ? ['WORK'] : [])];
  }

  async adminList(actor: AuthUser, status: DealStatus | undefined, page: number): Promise<{ items: unknown[]; total: number }> {
    const q = this.db('deals as d').leftJoin('users as c', 'c.id', 'd.customer_id').leftJoin('users as p', 'p.id', 'd.provider_id').leftJoin('ride_vehicles as v', 'v.id', 'd.vehicle_id').whereIn('d.kind', this.kinds(actor));
    if (status) q.where('d.status', status);
    const [{ n }] = (await q.clone().count({ n: '*' })) as { n: number }[];
    const rows = (await q.clone().orderByRaw("(d.status = 'PAID' AND d.starts_at < NOW()) OR (d.status = 'TALK' AND d.wait_alert_at IS NOT NULL AND d.waiting_since IS NOT NULL) DESC, d.id DESC").limit(50).offset((page - 1) * 50).select('d.*', 'c.name as customer_name', 'p.name as provider_name', 'v.kind as vehicle_kind', 'v.reg_no')) as Row[];
    return {
      total: Number(n),
      items: rows.map((r) => ({
        dealNumber: String(r.deal_number), kind: r.kind, status: r.status, workTitle: r.work_title ?? null, waiting: r.status === 'TALK' && r.wait_alert_at !== null && r.waiting_since !== null, vehicleKind: r.vehicle_kind, vehicleNo: r.reg_no, customerName: r.customer_name ?? null, providerName: r.provider_name ?? null,
        pickupLabel: r.pickup_label, dropLabel: r.drop_label, startsAt: iso(r.starts_at), price: r.price === null ? null : String(r.price), providerShare: String(r.provider_share), refunded: String(r.refunded_amount),
        cancelReason: r.cancel_reason ?? null, late: r.status === 'PAID' && new Date(r.starts_at as string).getTime() < Date.now(), createdAt: iso(r.created_at),
      })),
    };
  }

  /** Admin may end it at any time before it is done; the customer gets everything back. */
  async adminCancel(no: string, reason: string, actor: AuthUser, ip: string): Promise<void> {
    await this.db.transaction(async (trx) => {
      const r = (await trx('deals').where({ deal_number: no }).forUpdate().first()) as Row | undefined;
      if (!r || !this.kinds(actor).includes(String(r.kind))) throw notFound();
      if (!OPEN.includes(r.status as DealStatus)) throw conflict('यह पहले ही बंद है', { status: r.status }, 'This is already closed');
      await this.close(trx, r, actor.role, reason, actor.id, ip);
    });
    const r = await this.row(no);
    for (const s of ['CUSTOMER', 'PROVIDER'] as const) await this.tell(r, s, 'deal.cancelled', 'बुकिंग रद्द', `${no} — ${reason}${s === 'CUSTOMER' && r.paid_at ? ' · पूरा पैसा आपके वॉलेट में' : ''}`, 'admin');
    this.push(r);
  }

  /** The customer will not give his code though the job is done (or lost his phone): the admin ends it, the money goes to the provider. */
  async adminFinish(no: string, reason: string, actor: AuthUser, ip: string): Promise<void> {
    await this.db.transaction(async (trx) => {
      const r = (await trx('deals').where({ deal_number: no }).forUpdate().first()) as Row | undefined;
      if (!r || !this.kinds(actor).includes(String(r.kind))) throw notFound();
      if (r.status !== 'STARTED') throw conflict('सिर्फ़ चल रहा काम पूरा किया जा सकता है', { status: r.status }, 'Only one that has started can be finished');
      await this.done(trx, r);
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'deal.admin_finish', entityType: 'deal', entityId: no, after: { share: String(r.provider_share) }, reason, ip }, trx);
    });
    const r = await this.row(no);
    for (const s of ['CUSTOMER', 'PROVIDER'] as const) await this.tell(r, s, 'deal.done', 'बुकिंग पूरी मानी गई', `${no} — ${reason}`, 'admin');
  }

  /** Every minute: a reminder an hour before, an alert when the rider has not started, and old talks closed. */
  async sweep(): Promise<number> {
    let n = 0;
    const soon = (await this.db('deals').where({ status: 'PAID' }).whereNull('reminded_at').where('starts_at', '<=', this.db.raw('NOW() + INTERVAL 60 MINUTE')).limit(100)) as Row[];
    for (const r of soon) {
      if (!(await this.db('deals').where({ id: r.id }).whereNull('reminded_at').update({ reminded_at: this.db.fn.now() }))) continue;
      await this.tell(r, 'PROVIDER', 'deal.soon', '⏰ बुकिंग का समय पास है', `${when(r.starts_at)} · ${String(r.pickup_label).slice(0, 80)}`, '', true);
      await this.tell(r, 'CUSTOMER', 'deal.soon', isWork(r) ? '⏰ मिस्त्री आने वाले हैं' : '⏰ आपकी गाड़ी आने वाली है', isWork(r) ? `${when(r.starts_at)} — काम पूरा होने पर ही अपना कोड बताएँ` : `${when(r.starts_at)} — राइडर को अपना 4 अंकों का कोड बताएँ`, '');
      n++;
    }
    const late = (await this.db('deals').where({ status: 'PAID' }).whereNull('late_alert_at').where('starts_at', '<', this.db.raw('NOW() - INTERVAL 15 MINUTE')).limit(100)) as Row[];
    for (const r of late) {
      if (!(await this.db('deals').where({ id: r.id }).whereNull('late_alert_at').update({ late_alert_at: this.db.fn.now() }))) continue;
      await this.tellAdmin(r, isWork(r) ? '⚠️ काम समय पर शुरू नहीं हुआ' : '⚠️ गाड़ी समय पर नहीं पहुँची', `${String(r.deal_number)} · ${when(r.starts_at)} — ${isWork(r) ? 'मिस्त्री' : 'राइडर'} से बात करें, या रद्द करके पैसा लौटाएँ`, 'late');
      n++;
    }
    const mins = await this.settings.int('work_reply_minutes', 30);
    for (const r of (await this.db('deals').where({ kind: 'WORK', status: 'TALK' }).whereNull('wait_alert_at').where('waiting_since', '>=', this.db.raw('NOW() - INTERVAL ? MINUTE', [mins])).limit(100)) as Row[]) {
      const turn = await this.rings.next('worker', 'WORK_REPLY', Number(r.id), r.waiting_since as string, mins * 60);
      if (!turn) continue;
      await this.tell(r, 'PROVIDER', 'deal.offer', '⏰ ग्राहक आपके जवाब के इंतज़ार में', `₹${Number(r.price)} · ${when(r.starts_at)} — ठीक लगे तो "मंज़ूर है" दबाएँ`, `v${Number(r.offer_version)}:${turn}`, true);
      n++;
    }
    const quiet = (await this.db('deals').where({ kind: 'WORK', status: 'TALK' }).whereNull('wait_alert_at').where('waiting_since', '<', this.db.raw('NOW() - INTERVAL ? MINUTE', [mins])).limit(100)) as Row[];
    for (const r of quiet) {
      if (!(await this.db('deals').where({ id: r.id }).whereNull('wait_alert_at').update({ wait_alert_at: this.db.fn.now() }))) continue;
      await this.tellAdmin(r, 'मिस्त्री ने दाम का जवाब नहीं दिया', `${String(r.deal_number)} · ${String(r.work_title)} — उनसे बात करें या ग्राहक को दूसरा आदमी बताएँ`, 'quiet');
      await this.escalations.open('WORK_REPLY', { type: 'deal', id: Number(r.id), label: String(r.deal_number) }, 'NOT_ANSWERED', r.waiting_since as string);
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
      .send({ userId: Number(to === 'CUSTOMER' ? r.customer_id : r.provider_id), type, title, body, linkUrl: link(to, r), channels: ['IN_APP', 'PUSH'], dedupeKey: `${type}:${no}:${to}:${key}`, ...(ring ? { data: { kind: 'ride_offer', dealNumber: no, ring: '1' } } : {}) })
      .catch(() => undefined);
    this.push(r);
  }
  private async tellAdmin(r: Row, title: string, body: string, key: string): Promise<void> {
    await this.notify.sendToPermission(isWork(r) ? 'delivery.assign' : 'rides.verify', { type: 'deal.admin', title, body, linkUrl: '/admin/deals', channels: ['IN_APP', 'PUSH'], dedupeKey: `deal:${key}:${String(r.deal_number)}` }).catch(() => undefined);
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
      (isWork(r)
        ? this.db('work_ads as a').join('work_types as t', 't.id', 'a.type_id').where('a.id', Number(r.ad_id)).first('t.name', 't.name_hi')
        : this.db('ride_vehicles').where({ id: r.vehicle_id }).first('kind', 'model', 'colour', 'seats', 'reg_no')) as Promise<Row | undefined>,
    ]);
    const booked = ['PAID', 'STARTED', 'DONE'].includes(String(r.status));
    return {
      dealNumber: String(r.deal_number),
      status: r.status as DealStatus,
      side,
      otherName: (other?.name ?? (side === 'CUSTOMER' ? (isWork(r) ? 'मिस्त्री' : 'राइडर') : 'ग्राहक')).trim().split(/\s+/)[0]!,
      work: isWork(r) ? { title: String(r.work_title), typeHi: String(v?.name_hi ?? ''), typeEn: String(v?.name ?? ''), unit: r.work_unit as WorkUnit, qty: Number(r.qty) } : null,
      vehicle: isWork(r) ? null : { kind: v?.kind as RideVehicleKind, model: String(v?.model ?? ''), colour: (v?.colour as string | null) ?? null, seats: Number(v?.seats ?? 1), regNo: booked || side === 'PROVIDER' ? String(v?.reg_no ?? '') : null },
      price: r.price === null ? null : String(r.price),
      startsAt: iso(r.starts_at),
      pickup: r.pickup_label ? { lat: String(r.pickup_lat), lng: String(r.pickup_lng), label: String(r.pickup_label) } : null,
      drop: r.drop_label ? { lat: String(r.drop_lat), lng: String(r.drop_lng), label: String(r.drop_label) } : null,
    };
  }

  private async view(r: Row, u: AuthUser): Promise<DealView> {
    const it = await this.item(r, u.id);
    const live = ['PAID', 'STARTED'].includes(it.status);
    const extras = isWork(r) ? ((await this.db('deal_extras').where({ deal_id: r.id }).orderBy('id')) as Row[]).map((e) => ({ id: Number(e.id), amount: String(e.amount), reason: String(e.reason), status: e.status as DealExtra['status'] })) : [];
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
      extras,
      canAskExtra: isWork(r) && it.side === 'PROVIDER' && live && !extras.some((e) => e.status === 'ASKED'),
      ...(it.side === 'CUSTOMER' && (it.status === 'PAID' || (isWork(r) && it.status === 'STARTED')) ? { otp: String(r.start_otp) } : {}),
      ...(it.side === 'PROVIDER' ? { earning: String(r.provider_share) } : {}),
      amountPaid: String(r.amount_paid),
      refunded: String(r.refunded_amount),
      cancelReason: (r.cancel_reason as string | null) ?? null,
      createdAt: iso(r.created_at)!,
    };
  }
}
