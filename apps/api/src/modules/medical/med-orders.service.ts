import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type { Knex } from 'knex';
import { monthEnd, type MedOrderListItem, type MedOrderView, type MedReturnKind, type MedReturnReason, type MedReturnView, type MedStatus, type MedTripKind, type MedTripStatus } from '@fb/shared-types';
import { KNEX } from '../../database/knex.provider';
import { ENV, type Env } from '../../config/config.module';
import { AppError, conflict, notFound } from '../../common/errors';
import { fromPaise, percentOf, toPaise } from '../../common/utils/money';
import { fourDigitCode } from '../../common/utils/ids';
import { dateOnly, istDate, istYmd } from '../../common/utils/time';
import type { AuthUser } from '../../common/types';
import { Log } from '../../common/logger';
import { AuditService } from '../audit/audit.service';
import { CronService } from '../jobs/cron.service';
import { EscalationsService } from '../escalations/escalations.service';
import { RingsService } from '../escalations/rings.service';
import { NotificationService } from '../notifications/notification.service';
import { PaymentsService } from '../payments/payments.service';
import { PrescriptionsService } from '../prescriptions/prescriptions.service';
import { RidesService } from '../rides/rides.service';
import { SettingsService } from '../settings/settings.service';
import { TrackingGateway } from '../tracking/tracking.gateway';
import { WalletService } from '../wallet/wallet.service';
import { MedicalService, rule, type Row } from './medical.service';
import { MedTripsService } from './med-trips.service';
import { shipFor } from './ship';

type Trx = Knex.Transaction;
type Side = MedOrderListItem['side'];
export const MED_PREFIX = 'MD-';
/** the native layer rings for this one like for a shop order */
const RING = { kind: 'seller_order', alert: 'FULLSCREEN', priority: 'HIGH' };
const BEFORE_OUT: MedStatus[] = ['OPEN', 'TAKEN', 'UNPAID', 'PLACED', 'ACCEPTED', 'READY'];
const LIVE: MedStatus[] = [...BEFORE_OUT, 'OUT'];
const LIST_PAY_MIN = 30;
const iso = (v: unknown): string | null => (v ? new Date(v as string).toISOString() : null);

export type BillLine = { itemId?: number; name: string; company?: string; pack: string; quantity: number; price: number };
export type PackLine = { id: number; batchNo: string; expiry: string };

/**
 * v2 P14g (C194, C205–C208, owner 26 Dec) — medicine orders, kept apart from the shop's orders.
 *
 *   from the list:   UNPAID → (paid) PLACED → store reads the prescription, says yes → ACCEPTED → packed: READY → a rider has it: OUT → code → DELIVERED
 *   a prescription:  OPEN (every open store rings) → first yes TAKEN → bill → UNPAID → (paid) ACCEPTED → OUT → code → DELIVERED
 *
 * C245: our rider brings it (`by_rider`, kept on the order); with the setting on STORE the store does, and READY is skipped.
 * One order is one store: its bill, licence and pharmacist are on it. Batch and expiry are read off the pack as it leaves, and
 * the server refuses one that expires too soon. Until it leaves anybody may call it off and all the money goes back.
 */
@Injectable()
export class MedOrdersService implements OnModuleInit {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    @Inject(ENV) private readonly env: Env,
    private readonly med: MedicalService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly notify: NotificationService,
    private readonly payments: PaymentsService,
    private readonly wallet: WalletService,
    private readonly cron: CronService,
    private readonly gateway: TrackingGateway,
    private readonly escalations: EscalationsService,
    private readonly rings: RingsService,
    private readonly rides: RidesService,
    private readonly rx: PrescriptionsService,
    private readonly trips: MedTripsService,
  ) {}

  onModuleInit(): void {
    this.payments.registerExternal(MED_PREFIX, (ref, id, amt) => this.captured(ref, id, amt));
    this.cron.register({ name: 'medical:sweep', schedule: { fast: true }, run: async () => `${await this.sweep()} changed` });
    this.cron.register({ name: 'medical:trips', schedule: { fast: true }, run: async () => `${await this.trips.sweep()} rung` });
  }

  // ── the customer orders ──
  /** His own prescription, sent for stores, not used in an order that still counts. */
  private async rxFor(trx: Trx, userId: number, rxId: number): Promise<void> {
    const rx = await trx('prescriptions').where({ id: rxId, user_id: userId, for_stores: 1 }).whereNull('purged_at').forUpdate().first('id');
    if (!rx) throw new AppError('VALIDATION_FAILED', {}, { field: 'rxId' });
    if (await trx('med_orders').where({ rx_id: rxId }).whereNot('status', 'CANCELLED').first('id')) throw conflict('यह पर्ची एक ऑर्डर में लग चुकी है — नई फ़ोटो डालें', undefined, 'This prescription is already used in an order — upload it again');
  }

  private async number(trx: Trx): Promise<string> {
    await trx.raw('INSERT INTO med_number_seq (day, n) VALUES (?, LAST_INSERT_ID(1)) ON DUPLICATE KEY UPDATE n = LAST_INSERT_ID(n + 1)', [istDate()]);
    const seq = Number(((await trx.raw('SELECT LAST_INSERT_ID() AS n')) as [{ n: number }[]])[0][0]!.n);
    return `${MED_PREFIX}${istYmd()}-${String(seq).padStart(4, '0')}`;
  }
  private async few(trx: Trx, userId: number): Promise<void> {
    await trx('users').where({ id: userId }).forUpdate().first('id'); // a double tap waits here
    const [{ n }] = (await trx('med_orders').where({ customer_id: userId }).whereIn('status', ['OPEN', 'TAKEN', 'UNPAID']).count({ n: '*' })) as [{ n: number }];
    if (Number(n) >= 5) throw conflict('पहले के ऑर्डर बाकी हैं — उनका भुगतान करें या रद्द करें', undefined, 'You have orders waiting — pay for them or cancel them first');
  }

  /** Listed medicines of ONE store. Prices, stock and the prescription rule are the server's; the stock is held until it is paid or closed. */
  async place(u: AuthUser, b: { storeId: number; items: { itemId: number; quantity: number }[]; addressId: number; rxId?: number; note?: string }): Promise<MedOrderView> {
    await this.med.gate();
    const ship = await shipFor(this.db, this.rides, u, b.addressId);
    const last = istDate(new Date(Date.now() + (await this.settings.int('med_min_expiry_days', 30)) * 86_400_000));
    const want = new Map<number, number>();
    for (const i of b.items) want.set(i.itemId, (want.get(i.itemId) ?? 0) + i.quantity);
    const no = await this.db.transaction(async (trx) => {
      await this.few(trx, u.id);
      const s = (await this.med.live(trx).where('m.seller_id', b.storeId).first('m.*', 's.user_id', 's.commission_pct')) as Row | undefined;
      if (!s) throw notFound();
      if (Number(s.user_id) === u.id) throw conflict('यह आपकी अपनी दुकान है', undefined, 'This is your own store');
      if (Number(s.is_open) !== 1) throw conflict('यह दुकान अभी बंद है', undefined, 'This store is closed right now');
      const rows = (await trx('med_items').whereIn('id', [...want.keys()]).where({ seller_id: b.storeId, status: 'LIVE', is_on: 1 }).where('expiry', '>=', last).orderBy('id').forUpdate()) as Row[];
      if (rows.length !== want.size) throw conflict('इनमें से कोई दवा अब नहीं मिल रही — सूची दोबारा देखें', undefined, 'One of these medicines is no longer available');
      const lines = rows.map((r) => {
        const quantity = want.get(Number(r.id))!;
        if (Number(r.stock_qty) < quantity) throw conflict(`${String(r.name)} — दुकान में सिर्फ़ ${Number(r.stock_qty)} है`, { itemId: Number(r.id) }, `${String(r.name)}: only ${Number(r.stock_qty)} left`);
        return { item_id: Number(r.id), name: String(r.name), company: String(r.company), pack: String(r.pack), rx_required: Number(r.rx_required), quantity, price: String(r.price), line_total: fromPaise(toPaise(String(r.price)) * quantity) };
      });
      if (lines.some((l) => l.rx_required) && !b.rxId) throw new AppError('PRESCRIPTION_REQUIRED');
      if (b.rxId) await this.rxFor(trx, u.id, b.rxId);
      for (const l of lines) await trx('med_items').where({ id: l.item_id }).update({ stock_qty: trx.raw('stock_qty - LEAST(stock_qty, ?)', [l.quantity]) });
      const goods = lines.reduce((a, l) => a + toPaise(l.line_total), 0);
      const number = await this.number(trx);
      const by = await this.carrier(String(s.delivery_fee));
      const [id] = (await trx('med_orders').insert({
        med_number: number, by_rider: by.rider, kind: 'LIST', customer_id: u.id, seller_id: b.storeId, status: 'UNPAID', rx_id: b.rxId ?? null, note: b.note || null, ...ship, items_total: fromPaise(goods), delivery_fee: by.fee, total: fromPaise(goods + toPaise(by.fee)),
        commission_pct: String(s.commission_pct), delivery_otp: fourDigitCode(),
      })) as [number];
      await trx('med_order_items').insert(lines.map((l) => ({ order_id: id, ...l })));
      return number;
    });
    return this.one(u, no);
  }

  /** C245 — who brings it, and what the customer pays for that. Decided when the bill is made, kept on the order. */
  private async carrier(storeFee: string): Promise<{ rider: 0 | 1; fee: string }> {
    return (await this.trips.byRider()) ? { rider: 1, fee: Number(await this.settings.str('med_delivery_fee', '20.00')).toFixed(2) } : { rider: 0, fee: storeFee };
  }

  /** C205 — a prescription for whichever store says yes first. */
  async sendParchi(u: AuthUser, b: { rxId: number; addressId: number; note?: string }): Promise<MedOrderView> {
    await this.med.gate();
    const ship = await shipFor(this.db, this.rides, u, b.addressId);
    const no = await this.db.transaction(async (trx) => {
      await this.few(trx, u.id);
      await this.rxFor(trx, u.id, b.rxId);
      const number = await this.number(trx);
      await trx('med_orders').insert({ med_number: number, kind: 'PARCHI', customer_id: u.id, status: 'OPEN', rx_id: b.rxId, note: b.note || null, ...ship, delivery_otp: fourDigitCode() });
      return number;
    });
    await this.ringStores(await this.row(no), 'new');
    return this.one(u, no);
  }

  /** Every open, verified store that has not said no. Village only: name and house come after it takes the order. */
  private async ringStores(r: Row, key: string): Promise<number> {
    const passed = String(r.passed_by);
    const ids = ((await this.med.live().where('m.is_open', 1).whereNot('s.user_id', Number(r.customer_id)).select('m.seller_id', 's.user_id')) as Row[]).filter((s) => !passed.includes(`,${Number(s.seller_id)},`));
    for (const s of ids) await this.tellUser(Number(s.user_id), 'med.parchi', '💊 नई पर्ची आई है', `${String(r.ship_village ?? 'पास के गाँव')} से — दवा हो तो "मैं दूँगा" दबाएँ`, `/seller/dawa/${String(r.med_number)}`, `med:${String(r.med_number)}:ring:${key}:${Number(s.seller_id)}`, true);
    if (!ids.length) await this.tellAdmin(r, 'पर्ची के लिए कोई दुकान खुली नहीं', `${String(r.med_number)} — किसी मेडिकल स्टोर से बात करें`, `none:${key}`);
    return ids.length;
  }

  // ── money ──
  async pay(u: AuthUser, no: string, method: 'WALLET' | 'ONLINE', client: 'web' | 'app'): Promise<MedOrderView & { session?: unknown }> {
    if (method === 'WALLET') {
      await this.db.transaction(async (trx) => {
        const r = await this.locked(trx, no);
        if (Number(r.customer_id) !== u.id) throw notFound();
        this.payable(r);
        await this.wallet.debit(trx, u.id, toPaise(String(r.total)), 'ORDER_PAYMENT', no, 'दवा का ऑर्डर');
        await this.markPaid(trx, r, 'WALLET', null);
        await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'med.pay', entityType: 'med_order', entityId: no, after: { total: String(r.total), pay: 'WALLET' } }, trx);
      });
      await this.paidNews(no);
      return this.one(u, no);
    }
    const r = await this.row(no);
    if (Number(r.customer_id) !== u.id) throw notFound();
    this.payable(r);
    const returnUrl = client === 'app' ? `${this.env.APP_URL}/pay/done?o=${encodeURIComponent(no)}` : `${this.env.APP_URL}/mera/dawa/${encodeURIComponent(no)}?check=1`;
    return { ...(await this.one(u, no)), session: await this.payments.externalSession({ ref: no, amount: String(r.total), userId: u.id, returnUrl }) };
  }
  private payable(r: Row): void {
    if (r.status !== 'UNPAID') throw conflict('इसका भुगतान हो चुका है या यह बंद है', { status: r.status }, 'It is already paid or closed');
  }
  /** A listed order now waits for the store's yes; a bill from a prescription already had it. */
  private async markPaid(trx: Trx, r: Row, method: 'WALLET' | 'ONLINE', gatewayId: string | null): Promise<void> {
    const parchi = r.kind === 'PARCHI';
    await trx('med_orders').where({ id: r.id }).update({ status: parchi ? 'ACCEPTED' : 'PLACED', pay_method: method, amount_paid: r.total, gateway_payment_id: gatewayId, paid_at: trx.fn.now(), stage_at: trx.fn.now(), rung_at: null, alert_at: null, ...(parchi ? { accepted_at: trx.fn.now() } : {}) });
  }
  async check(u: AuthUser, no: string): Promise<MedOrderView> {
    const r = await this.row(no);
    if (Number(r.customer_id) !== u.id) throw notFound();
    if (['UNPAID', 'CANCELLED'].includes(String(r.status))) await this.payments.externalReconcile(no).catch((e) => Log.warn('med.reconcile_failed', { err: String(e) }));
    return this.one(u, no);
  }
  /** Cashfree said paid: exactly this bill while it is waiting → on; anything else goes to the wallet whole. */
  private async captured(no: string, gatewayPaymentId: string | null, amountPaise: number | null): Promise<void> {
    const res = await this.db.transaction(async (trx) => {
      const r = (await trx('med_orders').where({ med_number: no }).forUpdate().first()) as Row | undefined;
      if (!r || !(await this.payments.firstSeen(trx, no, gatewayPaymentId, amountPaise))) return null;
      const got = amountPaise ?? 0;
      const total = toPaise(String(r.total));
      if (r.status === 'UNPAID' && got >= total) {
        await this.markPaid(trx, r, 'ONLINE', gatewayPaymentId);
        if (got > total) await this.wallet.credit(trx, Number(r.customer_id), got - total, 'ORDER_REFUND', no, 'दवा का ऑर्डर: ज़्यादा आया पैसा वापस');
        return 'ok';
      }
      if (got > 0) await this.wallet.credit(trx, Number(r.customer_id), got, 'ORDER_REFUND', no, 'दवा का ऑर्डर: पैसा वापस');
      return 'back';
    });
    if (res === 'ok') await this.paidNews(no);
    if (res === 'back') await this.tellCustomer(await this.row(no), 'med.refunded', 'पैसा आपके वॉलेट में', `${no}: ऑर्डर बंद हो चुका था या बिल बदल गया था — पूरा पैसा वॉलेट में लौटाया`, String(gatewayPaymentId));
  }
  private async paidNews(no: string): Promise<void> {
    const r = await this.row(no);
    if (r.kind === 'LIST') await this.tellStore(r, 'med.placed', '💊 दवा का नया ऑर्डर — पैसा आ गया', `${no} · ₹${Number(r.items_total)} · ${String(r.ship_village ?? '')}`, 'placed', true);
    else await this.tellStore(r, 'med.paid', '✅ पर्ची के बिल का पैसा आ गया', `${no} — दवा पैक करके भेज दें`, 'paid', true);
  }

  // ── the store ──
  async take(u: AuthUser, no: string): Promise<MedOrderView> {
    const s = await this.med.working(u);
    await this.db.transaction(async (trx) => {
      const r = await this.locked(trx, no); // two stores pressing together: the second one waits here and is told
      if (r.kind !== 'PARCHI' || Number(r.customer_id) === u.id) throw notFound();
      if (r.status !== 'OPEN') throw conflict('यह पर्ची किसी और दुकान ने ले ली', { status: r.status }, 'Another store has already taken it');
      await trx('med_orders').where({ id: r.id }).update({ status: 'TAKEN', seller_id: s.seller_id, stage_at: trx.fn.now(), rung_at: null, alert_at: null });
      await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'med.take', entityType: 'med_order', entityId: no }, trx);
    });
    const r = await this.row(no);
    await this.escalations.resolve('MED_STORE', Number(r.id), 'ACCEPTED', u.id);
    await this.tellCustomer(r, 'med.taken', 'आपकी पर्ची एक दुकान ने ले ली', `${String(s.name)} बिल बना रहे हैं — आते ही भुगतान कर दें`, `t${Number(s.seller_id)}`);
    return this.one(u, no);
  }

  /** "I do not have it": before taking = just not me; after taking (or billing, unpaid) = back to the other stores. */
  async pass(u: AuthUser, no: string): Promise<{ ok: true }> {
    const s = await this.med.storeOf(u);
    const again = await this.db.transaction(async (trx) => {
      const r = await this.locked(trx, no);
      const mine = Number(r.seller_id) === Number(s.seller_id);
      if (r.kind !== 'PARCHI' || !(r.status === 'OPEN' || (mine && ['TAKEN', 'UNPAID'].includes(String(r.status))))) throw conflict('यह अब नहीं छोड़ सकते', { status: r.status }, 'It cannot be given back now');
      await this.reopen(trx, r, Number(s.seller_id));
      return r.status !== 'OPEN';
    });
    if (again) await this.ringStores(await this.row(no), `after${Number(s.seller_id)}`);
    return { ok: true };
  }
  private async reopen(trx: Trx, r: Row, sellerId: number): Promise<void> {
    const passed = `${String(r.passed_by)}${sellerId},`.slice(-500);
    if (r.status === 'OPEN') {
      await trx('med_orders').where({ id: r.id }).update({ passed_by: passed });
      return;
    }
    await trx('med_order_items').where({ order_id: r.id }).delete();
    await trx('med_orders').where({ id: r.id }).update({ status: 'OPEN', seller_id: null, passed_by: passed, items_total: 0, delivery_fee: 0, total: 0, stage_at: trx.fn.now(), rung_at: null, alert_at: null });
  }

  /** The store writes the bill of a prescription; it may send a corrected one until it is paid. */
  async bill(u: AuthUser, no: string, lines: BillLine[]): Promise<MedOrderView> {
    const s = await this.med.working(u);
    await this.med.assertAllowed(lines.map((l) => l.name));
    const goods = lines.reduce((a, l) => a + toPaise(l.price.toFixed(2)) * l.quantity, 0);
    await this.db.transaction(async (trx) => {
      const r = await this.locked(trx, no);
      if (Number(r.seller_id) !== Number(s.seller_id)) throw notFound();
      if (r.kind !== 'PARCHI' || !['TAKEN', 'UNPAID'].includes(String(r.status))) throw conflict('अब बिल नहीं बदल सकता', { status: r.status }, 'The bill can no longer change');
      const own = new Set(((await trx('med_items').where({ seller_id: s.seller_id }).whereIn('id', lines.map((l) => l.itemId ?? 0)).pluck('id')) as number[]).map(Number));
      await trx('med_order_items').where({ order_id: r.id }).delete();
      await trx('med_order_items').insert(lines.map((l) => ({ order_id: r.id, item_id: l.itemId && own.has(l.itemId) ? l.itemId : null, name: l.name, company: l.company || null, pack: l.pack, rx_required: 1, quantity: l.quantity, price: l.price.toFixed(2), line_total: fromPaise(toPaise(l.price.toFixed(2)) * l.quantity) })));
      const pct = (await trx('sellers').where({ id: s.seller_id }).first('commission_pct')) as { commission_pct: string };
      const by = await this.carrier(String(s.delivery_fee));
      await trx('med_orders').where({ id: r.id }).update({ status: 'UNPAID', by_rider: by.rider, items_total: fromPaise(goods), delivery_fee: by.fee, total: fromPaise(goods + toPaise(by.fee)), commission_pct: pct.commission_pct, stage_at: trx.fn.now() });
    });
    const r = await this.row(no);
    await this.tellCustomer(r, 'med.bill', `दवा का बिल ₹${Number(r.total)}`, `${String(s.name)} — भुगतान करते ही दवा भेजी जाएगी`, `b${Number(r.total)}:${Date.now()}`);
    return this.one(u, no);
  }

  /** The store says yes to a paid order. With a prescription medicine in it, the pharmacist must have read the prescription. */
  async accept(u: AuthUser, no: string, rxSeen: boolean): Promise<MedOrderView> {
    const s = await this.med.working(u);
    await this.db.transaction(async (trx) => {
      const r = await this.ownLocked(trx, no, s);
      if (r.status !== 'PLACED') throw conflict('यह कदम अभी नहीं', { status: r.status }, 'Not at this step');
      if (r.rx_id && !rxSeen) throw rule('पहले पर्ची देखें और सही होने का निशान लगाएँ', 'Read the prescription first and tick that it is right', 'rxSeen');
      await trx('med_orders').where({ id: r.id }).update({ status: 'ACCEPTED', accepted_at: trx.fn.now(), stage_at: trx.fn.now() });
      if (r.rx_id) await trx('prescriptions').where({ id: r.rx_id }).update({ status: 'APPROVED', reviewed_by: u.id, reviewed_at: trx.fn.now() });
      await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'med.accept', entityType: 'med_order', entityId: no, after: { rxSeen: r.rx_id ? true : null } }, trx);
    });
    const r = await this.row(no);
    await this.escalations.resolve('MED_STORE', Number(r.id), 'ACCEPTED', u.id);
    await this.tellCustomer(r, 'med.accepted', 'दुकान ने ऑर्डर ले लिया', `${String(s.name)} दवा पैक कर रहे हैं`, '');
    return this.one(u, no);
  }

  /** The store reads batch and expiry off every pack, ticks its word, and sends it — or keeps it ready for our rider (C245). */
  async out(u: AuthUser, no: string, lines: PackLine[]): Promise<MedOrderView> {
    const s = await this.med.working(u);
    const days = await this.settings.int('med_min_expiry_days', 30);
    const trip = await this.db.transaction(async (trx) => {
      const r = await this.ownLocked(trx, no, s);
      if (r.status !== 'ACCEPTED') throw conflict('यह कदम अभी नहीं', { status: r.status }, 'Not at this step');
      const rider = Number(r.by_rider) === 1;
      const rows = (await trx('med_order_items').where({ order_id: r.id })) as Row[];
      await this.stamp(trx, rows, lines, days);
      await trx('med_orders').where({ id: r.id }).update(rider ? { status: 'READY', ready_at: trx.fn.now(), stage_at: trx.fn.now() } : { status: 'OUT', out_at: trx.fn.now(), stage_at: trx.fn.now() });
      await this.audit.log({ actorId: u.id, actorRole: u.role, action: rider ? 'med.ready' : 'med.out', entityType: 'med_order', entityId: no, after: { consent: true, lines: lines.map((l) => `${l.id}:${l.batchNo}:${l.expiry}`).join(' ') } }, trx);
      return rider ? this.trips.open(trx, Number(r.id), 'DELIVER') : null;
    });
    const r = await this.row(no);
    if (trip === null) await this.leftNews(r);
    else {
      await this.trips.ring(trip);
      await this.tellCustomer(r, 'med.ready', 'दवा पैक हो गई', 'राइडर दुकान से लेकर आएगा', '');
    }
    return this.one(u, no);
  }
  private leftNews(r: Row): Promise<void> {
    return this.tellCustomer(r, 'med.out', '🛵 दवा निकल चुकी है', 'पैकेट देखकर ही 4 अंक का कोड बताएँ', '');
  }

  // ── our rider (C245) ──
  /** He has the parcel in his hands: from the store, or (a return) from the customer. */
  async riderPicked(u: AuthUser, tripId: number, ip: string): Promise<void> {
    const no = await this.db.transaction(async (trx) => {
      const { t, r } = await this.tripLocked(trx, u, tripId);
      if (t.status !== 'TAKEN') throw conflict('यह कदम अभी नहीं', { status: t.status }, 'Not at this step');
      await trx('med_trips').where({ id: tripId }).update({ status: 'PICKED', picked_at: trx.fn.now() });
      if (t.kind === 'DELIVER') await trx('med_orders').where({ id: r.id, status: 'READY' }).update({ status: 'OUT', out_at: trx.fn.now(), stage_at: trx.fn.now() });
      await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'med.trip_picked', entityType: 'med_trip', entityId: tripId, ip }, trx);
      return { no: String(r.med_number), kind: String(t.kind) };
    });
    const r = await this.row(no.no);
    if (no.kind === 'DELIVER') await this.leftNews(r);
    else if (no.kind === 'RETURN') await this.tellStore(r, 'med.return', 'राइडर दवा लेकर आ रहे हैं', `${no.no} — पैकेट देखकर "वापस मिल गई" दबाएँ`, `pick${tripId}`);
    this.trips.push(await this.trips.row(tripId));
  }
  async riderDeliver(u: AuthUser, tripId: number, otp: string, ip: string): Promise<void> {
    const no = await this.db.transaction(async (trx) => {
      const { t, r } = await this.tripLocked(trx, u, tripId);
      if (t.kind !== 'DELIVER' || t.status !== 'PICKED' || r.status !== 'OUT') throw conflict('यह कदम अभी नहीं', { status: t.status }, 'Not at this step');
      if (otp !== String(r.delivery_otp)) throw rule('कोड सही नहीं — ग्राहक से दोबारा पूछें', 'Wrong code — ask the customer again', 'otp');
      await this.finish(trx, r);
      await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'med.trip_deliver', entityType: 'med_order', entityId: String(r.med_number), ip }, trx);
      return String(r.med_number);
    });
    const r = await this.row(no);
    await this.tellCustomer(r, 'med.delivered', 'दवा मिल गई', `${no} — बिल ऑर्डर में है। कोई दिक्कत हो तो वहीं से वापसी करें।`, '');
    await this.tellStore(r, 'med.delivered', 'दवा ग्राहक को मिल गई', no, '');
    this.gateway.emitChat(u.id, 'med.update', { link: '/delivery' });
  }
  private async tripLocked(trx: Trx, u: AuthUser, tripId: number): Promise<{ t: Row; r: Row }> {
    const at = (await trx('med_trips').where({ id: tripId, rider_id: u.id }).first('order_id')) as { order_id: number } | undefined;
    if (!at) throw notFound();
    const r = (await trx('med_orders').where({ id: at.order_id }).forUpdate().first()) as Row; // the order first, then its trip: the same order everywhere
    return { t: await this.trips.mine(trx, u, tripId), r };
  }
  /** No rider at all: the admin asks the store to bring this one parcel. */
  async storeBrings(no: string, actor: AuthUser, ip: string): Promise<void> {
    const old = await this.db.transaction(async (trx) => {
      const r = await this.locked(trx, no);
      if (r.status !== 'READY') throw conflict('यह सिर्फ़ पैक हुई दवा पर होता है', { status: r.status }, 'Only for a packed order that no rider has taken away');
      const t = await this.trips.cancel(trx, Number(r.id));
      await trx('med_orders').where({ id: r.id }).update({ by_rider: 0, status: 'OUT', out_at: trx.fn.now(), stage_at: trx.fn.now() });
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'med.store_brings', entityType: 'med_order', entityId: no, ip }, trx);
      return t;
    });
    if (old) await this.escalations.resolve('MED_RIDER', Number(old.id), 'STORE_BRINGS', actor.id);
    if (old?.rider_id) await this.trips.tell(Number(old.rider_id), 'दवा का काम रद्द', `${no} — अब दुकान ख़ुद पहुँचाएगी`, `medtripoff:${Number(old.id)}`);
    const r = await this.row(no);
    await this.tellStore(r, 'med.bring', '🛵 यह दवा आप पहुँचाएँ', `${no} — राइडर नहीं मिला। डिलीवरी चार्ज ₹${Number(r.delivery_fee)} आपको मिलेगा`, 'bring', true);
    await this.leftNews(r);
  }
  /** Batch and expiry for exactly these lines; one that expires too soon stops the whole parcel. */
  private async stamp(trx: Trx, rows: Row[], lines: PackLine[], days: number, add = false): Promise<void> {
    const last = istDate(new Date(Date.now() + days * 86_400_000));
    for (const row of rows) {
      const l = lines.find((x) => x.id === Number(row.id));
      if (!l) throw rule(`${String(row.name)} का बैच और एक्सपायरी लिखें`, `Write the batch and expiry of ${String(row.name)}`, 'lines');
      const expiry = monthEnd(l.expiry);
      if (expiry < last) throw rule(`${String(row.name)} — एक्सपायरी में ${days} दिन से कम बचे हैं, दूसरा पैक दें`, `${String(row.name)} has less than ${days} days left — send another pack`, 'lines');
      const old = add && row.expiry && dateOnly(row.expiry) < expiry ? dateOnly(row.expiry) : expiry;
      await trx('med_order_items').where({ id: row.id }).update({ batch_no: (add && row.batch_no ? `${String(row.batch_no)}, ${l.batchNo}` : l.batchNo).slice(0, 40), expiry: old });
    }
  }

  async deliver(u: AuthUser, no: string, otp: string): Promise<MedOrderView> {
    const s = await this.med.storeOf(u);
    await this.db.transaction(async (trx) => {
      const r = await this.ownLocked(trx, no, s);
      if (r.status !== 'OUT' || Number(r.by_rider)) throw conflict('यह कदम अभी नहीं', { status: r.status }, 'Not at this step');
      if (otp !== String(r.delivery_otp)) throw rule('कोड सही नहीं — ग्राहक से दोबारा पूछें', 'Wrong code — ask the customer again', 'otp');
      await this.finish(trx, r);
      await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'med.deliver', entityType: 'med_order', entityId: no }, trx);
    });
    const r = await this.row(no);
    await this.tellCustomer(r, 'med.delivered', 'दवा मिल गई', `${no} — बिल ऑर्डर में है। कोई दिक्कत हो तो वहीं से वापसी करें।`, '');
    return this.one(u, no);
  }
  /** Delivered: the store's share (goods − commission, and the delivery charge when it made the trip) goes to its book, the rider's to his. */
  private async finish(trx: Trx, r: Row): Promise<void> {
    await trx('med_orders').where({ id: r.id }).update({ status: 'DELIVERED', delivered_at: trx.fn.now(), stage_at: trx.fn.now() });
    if (Number(r.by_rider)) await this.trips.finish(trx, Number(r.id), String(r.med_number));
    const m = this.share(r);
    await this.book(trx, Number(r.seller_id), 'SALE', String(r.med_number), toPaise(String(r.total)), String(r.commission_pct), m.commission, m.net, 'दवा');
  }
  private share(r: Row): { commission: number; net: number } {
    const goods = toPaise(String(r.items_total));
    const commission = percentOf(goods, Number(r.commission_pct));
    return { commission, net: goods - commission + (Number(r.by_rider) ? 0 : toPaise(String(r.delivery_fee))) };
  }
  private async book(trx: Trx, sellerId: number, kind: 'SALE' | 'ADJUST', ref: string, gross: number, pct: string, commission: number, net: number, note: string): Promise<void> {
    await trx.raw('INSERT IGNORE INTO seller_ledger (seller_id, order_id, kind, gross, commission_pct, commission, net, note, ref) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?)', [sellerId, kind, fromPaise(gross), pct, fromPaise(commission), fromPaise(net), note, ref]);
  }

  // ── calling it off ──
  async cancel(u: AuthUser, no: string, reason: string, ip: string): Promise<MedOrderView> {
    const side = await this.db.transaction(async (trx) => {
      const r = await this.locked(trx, no);
      const side = await this.sideOf(r, u);
      if (!side || side === 'ADMIN') throw notFound();
      if (side === 'STORE' && !['PLACED', 'ACCEPTED', 'READY'].includes(String(r.status))) throw conflict('यह अब रद्द नहीं हो सकता', { status: r.status }, 'It can no longer be cancelled');
      if (!BEFORE_OUT.includes(r.status as MedStatus)) throw conflict('दवा निकल चुकी है — अब रद्द नहीं, मिलने पर वापसी कर सकते हैं', { status: r.status }, 'It is already on its way — you can return it once it arrives');
      await this.close(trx, r, side === 'STORE' ? 'SELLER' : 'CUSTOMER', reason, u.id, ip);
      return side;
    });
    const r = await this.row(no);
    if (side === 'STORE') await this.tellCustomer(r, 'med.cancelled', 'दुकान दवा नहीं दे पाई', `${reason}${r.paid_at ? ' · पूरा पैसा आपके वॉलेट में' : ''}`, '');
    else if (r.seller_id) await this.tellStore(r, 'med.cancelled', 'ग्राहक ने ऑर्डर रद्द किया', `${no} — अब दवा न भेजें`, '');
    return this.one(u, no);
  }
  private async close(trx: Trx, r: Row, role: string, reason: string, actorId: number | null, ip?: string): Promise<void> {
    const back = toPaise(String(r.amount_paid)) - toPaise(String(r.refunded_amount));
    const trip = Number(r.by_rider) ? await this.trips.cancel(trx, Number(r.id)) : null;
    if (trip?.rider_id) await this.trips.tell(Number(trip.rider_id), 'दवा का काम रद्द', `${String(r.med_number)} — ऑर्डर रद्द हो गया`, `medtripoff:${Number(trip.id)}`);
    await trx('med_orders').where({ id: r.id }).update({ status: 'CANCELLED', cancelled_at: trx.fn.now(), cancelled_by_role: role, cancel_reason: reason.slice(0, 255), refunded_amount: r.amount_paid });
    if (r.kind === 'LIST') for (const l of (await trx('med_order_items').where({ order_id: r.id }).whereNotNull('item_id').select('item_id', 'quantity')) as { item_id: number; quantity: number }[]) await trx('med_items').where({ id: l.item_id }).increment('stock_qty', l.quantity);
    if (back > 0) await this.wallet.credit(trx, Number(r.customer_id), back, 'ORDER_REFUND', String(r.med_number), 'दवा का ऑर्डर रद्द — पूरा पैसा वापस', actorId);
    await this.audit.log({ actorId, actorRole: role as never, action: 'med.cancel', entityType: 'med_order', entityId: String(r.med_number), after: { refunded: fromPaise(Math.max(0, back)) }, reason, ip }, trx);
  }

  // ── after delivery (C207) ──
  /** The first return of a customer is free; from the second one he pays the trip. */
  private async returnFee(customerId: number, r: Row, conn: Knex | Trx = this.db): Promise<number> {
    const [{ n }] = (await conn('med_returns').where({ customer_id: customerId }).whereNot('status', 'REFUSED').count({ n: '*' })) as [{ n: number }];
    return Number(n) >= 1 ? toPaise(String(r.delivery_fee)) : 0;
  }
  private async returnUntil(r: Row): Promise<Date | null> {
    const h = await this.settings.int('med_return_hours', 24);
    return r.status === 'DELIVERED' && h > 0 ? new Date(new Date(r.delivered_at as string).getTime() + h * 3_600_000) : null;
  }

  async askReturn(u: AuthUser, no: string, b: { kind: MedReturnKind; reason: MedReturnReason; note?: string; items: { id: number; quantity: number }[] }): Promise<MedOrderView> {
    await this.db.transaction(async (trx) => {
      await trx('users').where({ id: u.id }).forUpdate().first('id');
      const r = await this.locked(trx, no);
      if (Number(r.customer_id) !== u.id) throw notFound();
      const until = await this.returnUntil(r);
      if (!until || until.getTime() < Date.now()) throw conflict('वापसी का समय निकल चुका है', undefined, 'The time to return it is over');
      const had = (await trx('med_returns').where({ order_id: r.id }).whereNot('status', 'REFUSED')) as Row[];
      if (had.some((x) => x.status !== 'DONE')) throw conflict('एक वापसी पहले से चल रही है', undefined, 'A return is already open');
      const back = had.filter((x) => x.kind === 'RETURN').map((x) => Number(x.id));
      const gone = new Map(((await trx('med_return_items').whereIn('return_id', back.length ? back : [0]).groupBy('order_item_id').select('order_item_id as id').sum({ n: 'quantity' })) as { id: number; n: string }[]).map((x) => [Number(x.id), Number(x.n)]));
      const rows = (await trx('med_order_items').where({ order_id: r.id })) as Row[];
      const seen = new Set<number>();
      let goods = 0;
      for (const i of b.items) {
        const l = rows.find((x) => Number(x.id) === i.id);
        if (!l || seen.has(i.id) || i.quantity > Number(l.quantity) - (gone.get(i.id) ?? 0)) throw new AppError('VALIDATION_FAILED', {}, { field: 'items' });
        seen.add(i.id);
        goods += toPaise(String(l.price)) * i.quantity;
      }
      const fee = await this.returnFee(u.id, r, trx);
      const [id] = (await trx('med_returns').insert({ order_id: r.id, customer_id: u.id, kind: b.kind, reason: b.reason, note: b.note || null, goods_amount: fromPaise(goods), fee: fromPaise(b.kind === 'RETURN' ? Math.min(fee, goods) : fee) })) as [number];
      await trx('med_return_items').insert(b.items.map((i) => ({ return_id: id, order_item_id: i.id, quantity: i.quantity })));
      // a return pays its trip out of the refund; a replacement has no refund, so it is paid now
      if (b.kind === 'REPLACE' && fee > 0) await this.wallet.debit(trx, u.id, fee, 'ORDER_PAYMENT', no, 'दवा बदलने का डिलीवरी चार्ज');
      await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'med.return_ask', entityType: 'med_order', entityId: no, after: { kind: b.kind, reason: b.reason, goods: fromPaise(goods), fee: fromPaise(fee) } }, trx);
    });
    const r = await this.row(no);
    await this.tellStore(r, 'med.return', b.kind === 'RETURN' ? 'ग्राहक दवा वापस करना चाहते हैं' : 'ग्राहक दवा बदलवाना चाहते हैं', `${no} — देखकर जवाब दें`, `r${Date.now()}`, true);
    return this.one(u, no);
  }

  /** Store or admin answers. The admin may let the charge go (the store sent the wrong thing) and may overrule a store's no. */
  async decideReturn(actor: AuthUser, side: 'STORE' | 'ADMIN', id: number, b: { ok: boolean; note?: string; waive?: boolean }, ip: string): Promise<void> {
    if (!b.ok && !b.note) throw new AppError('VALIDATION_FAILED', {}, { field: 'note' });
    const { no, trip } = await this.db.transaction(async (trx) => {
      const { x, r } = await this.lockedReturn(trx, actor, side, id);
      const overrule = side === 'ADMIN' && b.ok && x.status === 'REFUSED';
      if (x.status !== 'ASKED' && !overrule && !(side === 'ADMIN' && x.status === 'ACCEPTED')) throw conflict('इस पर जवाब दिया जा चुका है', { status: x.status }, 'This has already been answered');
      const fee = toPaise(String(x.fee));
      const paid = x.kind === 'REPLACE' && x.status !== 'REFUSED' ? fee : 0;
      const newFee = b.ok && b.waive ? 0 : fee;
      if (overrule && x.kind === 'REPLACE' && newFee > 0) await this.wallet.debit(trx, Number(r.customer_id), newFee, 'ORDER_PAYMENT', String(r.med_number), 'दवा बदलने का डिलीवरी चार्ज');
      const back = b.ok ? paid - (overrule ? 0 : Math.min(paid, newFee)) : paid;
      if (back > 0) await this.wallet.credit(trx, Number(r.customer_id), back, 'ORDER_REFUND', String(r.med_number), 'दवा बदलने का चार्ज वापस', actor.id);
      await trx('med_returns').where({ id }).update({ status: b.ok ? 'ACCEPTED' : 'REFUSED', fee: fromPaise(newFee), decided_role: actor.role, decide_note: b.note || null, decided_at: trx.fn.now() });
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'med.return_decide', entityType: 'med_return', entityId: id, before: { status: x.status }, after: { ok: b.ok, fee: fromPaise(newFee) }, reason: b.note, ip }, trx);
      const open = Number(r.by_rider) === 1 && Boolean(await trx('med_trips').where({ order_id: r.id, open_slot: 1 }).first('id'));
      const trip = b.ok && Number(r.by_rider) && !open ? await this.trips.open(trx, Number(r.id), x.kind as MedReturnKind, id) : null;
      if (!b.ok && open) await this.trips.cancel(trx, Number(r.id));
      return { no: String(r.med_number), trip };
    });
    if (trip !== null) await this.trips.ring(trip);
    const r = await this.row(no);
    await this.tellCustomer(r, 'med.return', b.ok ? 'वापसी मान ली गई' : 'वापसी नहीं मानी गई', b.ok ? (Number(r.by_rider) ? 'राइडर दवा लेने आएगा — पैकेट तैयार रखें' : 'दुकान का आदमी दवा लेने आएगा — पैकेट तैयार रखें') : `${b.note}. सही न लगे तो कस्टमर केयर से बात करें।`, `d${id}:${b.ok}`);
    if (side === 'ADMIN') await this.tellStore(r, 'med.return', b.ok ? 'एडमिन ने वापसी मानी' : 'एडमिन ने वापसी मना की', `${no}${b.note ? ` — ${b.note}` : ''}`, `a${id}:${b.ok}`);
  }

  /** The goods are back (RETURN → money) or the new pack is given (REPLACE → its batch and expiry go on the bill). */
  async finishReturn(actor: AuthUser, side: 'STORE' | 'ADMIN', id: number, lines: PackLine[], ip: string): Promise<void> {
    const days = await this.settings.int('med_min_expiry_days', 30);
    const { no, refund } = await this.db.transaction(async (trx) => {
      const { x, r } = await this.lockedReturn(trx, actor, side, id);
      if (x.status !== 'ACCEPTED') throw conflict('यह कदम अभी नहीं', { status: x.status }, 'Not at this step');
      const goods = toPaise(String(x.goods_amount));
      const fee = toPaise(String(x.fee));
      const own = Number(r.by_rider) ? 0 : fee; // the trip's money goes to whoever made it
      let refund = 0;
      if (x.kind === 'RETURN') {
        refund = goods - fee;
        const commission = percentOf(goods, Number(r.commission_pct));
        if (refund > 0) await this.wallet.credit(trx, Number(r.customer_id), refund, 'ORDER_REFUND', String(r.med_number), 'दवा वापसी का पैसा', actor.id);
        await trx('med_orders').where({ id: r.id }).increment('refunded_amount', Number(fromPaise(refund)));
        await this.book(trx, Number(r.seller_id), 'ADJUST', `MR-${id}`, -goods, String(r.commission_pct), -commission, commission - goods + own, `वापसी ${String(r.med_number)}`);
      } else {
        const ids = (await trx('med_return_items').where({ return_id: id }).pluck('order_item_id')) as number[];
        await this.stamp(trx, (await trx('med_order_items').whereIn('id', ids)) as Row[], lines, days, true);
        if (own > 0) await this.book(trx, Number(r.seller_id), 'ADJUST', `MR-${id}`, own, '0.00', 0, own, `बदली का चार्ज ${String(r.med_number)}`);
      }
      await trx('med_returns').where({ id }).update({ status: 'DONE', done_at: trx.fn.now() });
      if (Number(r.by_rider)) await this.trips.finish(trx, Number(r.id), `${String(r.med_number)}-R${id}`);
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'med.return_done', entityType: 'med_return', entityId: id, after: { refund: fromPaise(refund) }, ip }, trx);
      return { no: String(r.med_number), refund };
    });
    await this.tellCustomer(await this.row(no), 'med.return_done', refund > 0 ? `₹${Number(fromPaise(refund))} आपके वॉलेट में` : 'वापसी पूरी हुई', `${no} — दवा की वापसी/बदली पूरी`, `f${id}`);
  }
  private async lockedReturn(trx: Trx, actor: AuthUser, side: 'STORE' | 'ADMIN', id: number): Promise<{ x: Row; r: Row }> {
    const at = (await trx('med_returns').where({ id }).first('order_id')) as { order_id: number } | undefined;
    if (!at) throw notFound();
    const r = (await trx('med_orders').where({ id: at.order_id }).forUpdate().first()) as Row;
    if (side === 'STORE' && Number(r.seller_id) !== Number((await this.med.storeOf(actor)).seller_id)) throw notFound();
    return { x: (await trx('med_returns').where({ id }).forUpdate().first()) as Row, r };
  }

  // ── admin ──
  async adminCancel(no: string, reason: string, actor: AuthUser, ip: string): Promise<void> {
    await this.db.transaction(async (trx) => {
      const r = await this.locked(trx, no);
      if (!LIVE.includes(r.status as MedStatus)) throw conflict('यह पहले ही बंद है', { status: r.status }, 'It is already closed');
      await this.close(trx, r, actor.role, reason, actor.id, ip);
    });
    const r = await this.row(no);
    await this.tellCustomer(r, 'med.cancelled', 'दवा का ऑर्डर रद्द', `${reason}${r.paid_at ? ' · पूरा पैसा आपके वॉलेट में' : ''}`, 'admin');
    if (r.seller_id) await this.tellStore(r, 'med.cancelled', 'ऑर्डर रद्द — दवा न भेजें', `${no} — ${reason}`, 'admin');
  }
  /** Handed over, but the customer could not give the code. */
  async adminFinish(no: string, reason: string, actor: AuthUser, ip: string): Promise<void> {
    await this.db.transaction(async (trx) => {
      const r = await this.locked(trx, no);
      if (r.status !== 'OUT') throw conflict('सिर्फ़ रास्ते वाली दवा पूरी की जा सकती है', { status: r.status }, 'Only one that is on its way can be finished');
      await this.finish(trx, r);
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'med.admin_finish', entityType: 'med_order', entityId: no, reason, ip }, trx);
    });
    await this.tellCustomer(await this.row(no), 'med.delivered', 'दवा का ऑर्डर पूरा माना गया', `${no} — ${reason}`, 'admin');
  }

  // ── the clock ──
  async sweep(): Promise<number> {
    let n = 0;
    const now = this.db.fn.now();
    const older = (m: number): Knex.Raw => this.db.raw('NOW() - INTERVAL ? MINUTE', [m]);
    const waitMin = await this.settings.int('med_accept_minutes', 10);
    const again = (await this.db('med_orders').whereIn('status', ['OPEN', 'PLACED']).whereNull('alert_at').where('stage_at', '>=', older(waitMin)).limit(100)) as Row[];
    for (const r of again) {
      const turn = await this.rings.next('medical', 'MED_STORE', Number(r.id), r.stage_at as string, waitMin * 60);
      if (!turn) continue;
      if (r.status === 'OPEN') await this.ringStores(r, `again${iso(r.stage_at)}:${turn}`);
      else await this.tellStore(r, 'med.placed', '⏰ दवा का ऑर्डर बाकी है', `${String(r.med_number)} — अभी जवाब दें`, `again${turn}`, true);
      n++;
    }
    const quiet = (await this.db('med_orders').whereIn('status', ['OPEN', 'PLACED']).whereNull('alert_at').where('stage_at', '<', older(waitMin)).limit(100)) as Row[];
    for (const r of quiet) {
      if (!(await this.db('med_orders').where({ id: r.id }).whereNull('alert_at').update({ alert_at: now }))) continue;
      await this.tellAdmin(r, r.status === 'OPEN' ? 'पर्ची किसी दुकान ने नहीं ली' : 'मेडिकल स्टोर ने जवाब नहीं दिया', `${String(r.med_number)} — दुकान से बात करें या रद्द करके पैसा लौटाएँ`, `quiet:${iso(r.stage_at)}`);
      await this.escalations.open('MED_STORE', { type: 'med_order', id: Number(r.id), label: String(r.med_number) }, r.status === 'OPEN' ? 'NOT_TAKEN' : 'NOT_ACCEPTED', r.stage_at as string);
      n++;
    }
    const slow = (await this.db('med_orders').where({ status: 'TAKEN' }).where('stage_at', '<', older(await this.settings.int('med_quote_minutes', 20))).limit(100)) as Row[];
    for (const s of slow) {
      const r = await this.db.transaction(async (trx) => {
        const x = await this.locked(trx, String(s.med_number));
        if (x.status !== 'TAKEN' || Number(x.seller_id) !== Number(s.seller_id)) return null;
        await this.reopen(trx, x, Number(x.seller_id));
        return x;
      });
      if (!r) continue;
      await this.tellStore(r, 'med.lost', 'पर्ची दूसरी दुकानों को भेज दी', `${String(r.med_number)} — समय पर बिल नहीं आया`, String(iso(r.stage_at)));
      await this.ringStores(await this.row(String(r.med_number)), `slow${Number(r.seller_id)}`);
      n++;
    }
    const payMin = await this.settings.int('med_pay_minutes', 120);
    const dead = (await this.db('med_orders')
      .where((w) => w.where({ status: 'UNPAID', kind: 'LIST' }).where('stage_at', '<', older(LIST_PAY_MIN)))
      .orWhere((w) => w.where({ status: 'UNPAID', kind: 'PARCHI' }).where('stage_at', '<', older(payMin)))
      .orWhere((w) => w.where({ status: 'OPEN' }).where('created_at', '<', older(24 * 60)))
      .limit(100)
      .select('med_number', 'status')) as { med_number: string; status: string }[];
    for (const d of dead) {
      const r = await this.db.transaction(async (trx) => {
        const x = await this.locked(trx, d.med_number);
        if (x.status !== d.status) return null;
        await this.close(trx, x, 'SYSTEM', d.status === 'OPEN' ? 'यह दवा अभी किसी दुकान में नहीं मिली' : 'समय पर भुगतान नहीं हुआ', null);
        return x;
      });
      if (!r) continue;
      if (r.kind === 'PARCHI') await this.tellCustomer(r, 'med.cancelled', d.status === 'OPEN' ? 'अभी दवा नहीं मिल पाई' : 'दवा का बिल बंद हो गया', d.status === 'OPEN' ? 'किसी दुकान में यह दवा नहीं थी — नज़दीकी अस्पताल या स्टोर पर पूछें' : 'दवा चाहिए तो पर्ची दोबारा भेजें', '');
      if (r.kind === 'PARCHI' && r.seller_id) await this.tellStore(r, 'med.cancelled', 'ग्राहक ने बिल नहीं भरा', `${String(r.med_number)} — दवा न भेजें`, '');
      n++;
    }
    const waiting = (await this.db('med_returns as x').join('med_orders as o', 'o.id', 'x.order_id').where('x.status', 'ASKED').where('x.created_at', '<', older(6 * 60)).limit(50).select('x.id as return_id', 'o.*')) as Row[];
    for (const r of waiting) await this.tellAdmin(r, 'दवा की वापसी का जवाब नहीं आया', `${String(r.med_number)} — आप फ़ैसला करें`, `ret:${Number(r.return_id)}`);
    return n + (await this.med.licenceAlerts());
  }

  // ── reading ──
  private async row(no: string): Promise<Row> {
    const r = (await this.db('med_orders').where({ med_number: no }).first()) as Row | undefined;
    if (!r) throw notFound();
    return r;
  }
  private async locked(trx: Trx, no: string): Promise<Row> {
    const r = (await trx('med_orders').where({ med_number: no }).forUpdate().first()) as Row | undefined;
    if (!r) throw notFound();
    return r;
  }
  private async ownLocked(trx: Trx, no: string, store: Row): Promise<Row> {
    const r = await this.locked(trx, no);
    if (Number(r.seller_id) !== Number(store.seller_id)) throw notFound();
    return r;
  }
  /** null = a stranger; a store sees a prescription still looking for a store, and its own orders. */
  private async sideOf(r: Row, u: AuthUser): Promise<Side | null> {
    if (Number(r.customer_id) === u.id) return 'CUSTOMER';
    if (u.role !== 'SELLER') return null;
    const s = (await this.db('med_stores as m').join('sellers as s', 's.id', 'm.seller_id').where('s.user_id', u.id).whereNot('s.status', 'ARCHIVED').first('m.*', 's.status as shop_status')) as Row | undefined;
    if (!s) return null;
    if (r.seller_id !== null) return Number(r.seller_id) === Number(s.seller_id) ? 'STORE' : null;
    return r.status === 'OPEN' && MedicalService.stopped(s) === null ? 'STORE' : null;
  }

  async one(u: AuthUser, no: string): Promise<MedOrderView> {
    const r = await this.row(no);
    const side = await this.sideOf(r, u);
    if (!side) throw notFound();
    return this.view(r, side, u);
  }
  async adminOne(u: AuthUser, no: string): Promise<MedOrderView> {
    return this.view(await this.row(no), 'ADMIN', u);
  }
  async mine(u: AuthUser): Promise<MedOrderListItem[]> {
    const rows = (await this.db('med_orders').where({ customer_id: u.id }).orderByRaw("status IN ('DELIVERED', 'CANCELLED'), id DESC").limit(50)) as Row[];
    return this.items(rows, 'CUSTOMER');
  }
  async forStore(u: AuthUser): Promise<MedOrderListItem[]> {
    const s = await this.med.storeOf(u);
    const stopped = MedicalService.stopped(s) !== null;
    const rows = (await this.db('med_orders')
      .where((w) => {
        w.where((x) => x.where({ seller_id: s.seller_id }).whereNot((y) => y.where({ status: 'UNPAID', kind: 'LIST' })).whereNot((y) => y.where({ status: 'CANCELLED' }).whereNull('paid_at')));
        if (!stopped) w.orWhere((x) => x.where({ status: 'OPEN' }).whereNot('customer_id', u.id).whereRaw('LOCATE(?, passed_by) = 0', [`,${Number(s.seller_id)},`]));
      })
      .orderByRaw("FIELD(status, 'PLACED', 'OPEN', 'TAKEN', 'ACCEPTED', 'READY', 'OUT', 'UNPAID', 'DELIVERED', 'CANCELLED'), id DESC")
      .limit(100)) as Row[];
    return this.items(rows, 'STORE');
  }
  async adminList(status: string | undefined, page: number): Promise<{ items: MedOrderListItem[]; total: number }> {
    const q = this.db('med_orders');
    if (status === 'RETURN') q.whereIn('id', this.db('med_returns').whereIn('status', ['ASKED', 'ACCEPTED', 'REFUSED']).select('order_id'));
    else if (status) q.where({ status });
    const [{ n }] = (await q.clone().count({ n: '*' })) as [{ n: number }];
    const rows = (await q.orderByRaw("(status IN ('OPEN', 'PLACED') AND alert_at IS NOT NULL) DESC, id DESC").limit(50).offset((page - 1) * 50)) as Row[];
    return { total: Number(n), items: await this.items(rows, 'ADMIN') };
  }

  private async items(rows: Row[], side: Side): Promise<MedOrderListItem[]> {
    if (!rows.length) return [];
    const ids = rows.map((r) => Number(r.id));
    const [shops, people, counts, open] = await Promise.all([
      this.db('sellers').whereIn('id', rows.map((r) => Number(r.seller_id ?? 0))).select('id', 'name') as Promise<{ id: number; name: string }[]>,
      this.db('users').whereIn('id', rows.map((r) => Number(r.customer_id))).select('id', 'name') as Promise<{ id: number; name: string | null }[]>,
      this.db('med_order_items').whereIn('order_id', ids).groupBy('order_id').select('order_id as id').count({ n: '*' }) as unknown as Promise<{ id: number; n: number }[]>,
      this.db('med_returns').whereIn('order_id', ids).whereIn('status', ['ASKED', 'ACCEPTED']).pluck('order_id') as Promise<number[]>,
    ]);
    const shop = new Map(shops.map((s) => [Number(s.id), s.name]));
    const who = new Map(people.map((p) => [Number(p.id), p.name]));
    const cnt = new Map(counts.map((c) => [Number(c.id), Number(c.n)]));
    const ret = new Set(open.map(Number));
    return rows.map((r) => ({
      medNumber: String(r.med_number), kind: r.kind as 'LIST' | 'PARCHI', status: r.status as MedStatus, side, storeName: shop.get(Number(r.seller_id)) ?? null,
      // an untaken prescription shows a store the village, never whose it is
      customerName: side === 'STORE' && r.status === 'OPEN' ? null : (who.get(Number(r.customer_id)) ?? null),
      village: (r.ship_village as string | null) ?? null, count: cnt.get(Number(r.id)) ?? 0, total: Number(r.total) > 0 ? String(r.total) : null, returnOpen: ret.has(Number(r.id)),
      late: r.alert_at !== null && ['OPEN', 'PLACED'].includes(String(r.status)), createdAt: iso(r.created_at)!,
    }));
  }

  private async view(r: Row, side: Side, u: AuthUser): Promise<MedOrderView> {
    const [it] = await this.items([r], side);
    const s = r.seller_id === null ? undefined : ((await this.db('med_stores as m').join('sellers as s', 's.id', 'm.seller_id').where('m.seller_id', r.seller_id as number).first('m.*', 's.name', 's.address', 's.gstin')) as Row | undefined);
    const lines = (await this.db('med_order_items').where({ order_id: r.id }).orderBy('id')) as Row[];
    const names = new Map(lines.map((l) => [Number(l.id), String(l.name)]));
    const returns = (await this.db('med_returns').where({ order_id: r.id }).orderBy('id')) as Row[];
    const back = (await this.db('med_return_items').whereIn('return_id', returns.length ? returns.map((x) => Number(x.id)) : [0])) as Row[];
    const until = await this.returnUntil(r);
    const t = Number(r.by_rider) ? await this.trips.current(Number(r.id)) : undefined;
    const status = r.status as MedStatus;
    const closed = status === 'DELIVERED' || status === 'CANCELLED';
    // the store sees the address once the order is its own, and no longer when it is over
    const showShip = side !== 'STORE' || (r.seller_id !== null && (Number(r.by_rider) ? ['PLACED', 'ACCEPTED', 'READY'] : ['PLACED', 'ACCEPTED', 'OUT']).includes(status)) || (status === 'DELIVERED' && it!.returnOpen);
    const payMin = r.kind === 'LIST' ? LIST_PAY_MIN : await this.settings.int('med_pay_minutes', 120);
    const showRx = r.rx_id !== null && !(side === 'STORE' && status === 'CANCELLED');
    return {
      ...it!,
      store: s ? { name: String(s.name), address: (s.address as string | null) ?? null, licenceNo: String(s.licence_no), pharmacist: String(s.pharmacist), pharmacistReg: String(s.pharmacist_reg), gstin: (s.gstin as string | null) ?? null, deliveryMin: Number(s.delivery_min) } : null,
      ship: showShip ? { name: String(r.ship_name), village: (r.ship_village as string | null) ?? null, line1: String(r.ship_line1), landmark: (r.ship_landmark as string | null) ?? null, lat: r.ship_lat === null ? null : String(r.ship_lat), lng: r.ship_lng === null ? null : String(r.ship_lng) } : null,
      note: (r.note as string | null) ?? null,
      lines: lines.map((l) => ({ id: Number(l.id), name: String(l.name), company: (l.company as string | null) ?? null, pack: String(l.pack), rxRequired: Number(l.rx_required) === 1, quantity: Number(l.quantity), price: String(l.price), lineTotal: String(l.line_total), batchNo: (l.batch_no as string | null) ?? null, expiry: l.expiry ? dateOnly(l.expiry).slice(0, 7) : null })),
      itemsTotal: String(r.items_total),
      deliveryFee: String(r.delivery_fee),
      amountPaid: String(r.amount_paid),
      refunded: String(r.refunded_amount),
      cancelReason: (r.cancel_reason as string | null) ?? null,
      rxUrl: showRx ? `/v1/files/rx/${this.rx.token(Number(r.rx_id), u.id)}` : null,
      ...(side === 'CUSTOMER' && status === 'OUT' ? { otp: String(r.delivery_otp) } : {}),
      ...(side === 'STORE' && Number(r.total) > 0 ? { earning: fromPaise(this.share(r).net) } : {}),
      payBy: status === 'UNPAID' ? new Date(new Date(r.stage_at as string).getTime() + payMin * 60_000).toISOString() : null,
      returns: returns.map((x): MedReturnView => ({
        id: Number(x.id), kind: x.kind as MedReturnKind, reason: x.reason as MedReturnReason, note: (x.note as string | null) ?? null, status: x.status as MedReturnView['status'], amount: String(x.goods_amount), fee: String(x.fee), decideNote: (x.decide_note as string | null) ?? null,
        lines: back.filter((b) => Number(b.return_id) === Number(x.id)).map((b) => ({ id: Number(b.order_item_id), name: names.get(Number(b.order_item_id)) ?? '', quantity: Number(b.quantity) })), createdAt: iso(x.created_at)!,
      })),
      returnBy: side === 'CUSTOMER' && until && until.getTime() > Date.now() && !it!.returnOpen ? until.toISOString() : null,
      returnFee: side === 'CUSTOMER' && status === 'DELIVERED' ? fromPaise(await this.returnFee(u.id, r)) : '0.00',
      chat: !closed && ['PLACED', 'ACCEPTED', 'READY', 'OUT'].includes(status) && side !== 'ADMIN',
      byRider: Number(r.by_rider) === 1,
      trip: t ? { id: Number(t.id), kind: t.kind as MedTripKind, status: t.status as MedTripStatus, riderId: side === 'ADMIN' && t.rider_id ? Number(t.rider_id) : null, riderName: (t.rider_name as string | null) ?? null, escalated: t.escalated_at !== null, riderAt: side === 'STORE' || !t.rider_id ? null : await this.trips.riderAt(t) } : null,
      deliveredAt: iso(r.delivered_at),
    };
  }

  // ── telling people ──
  private async tellUser(userId: number, type: string, title: string, body: string, linkUrl: string, dedupeKey: string, ring = false): Promise<void> {
    await this.notify.send({ userId, type, title, body, linkUrl, channels: ['IN_APP', 'PUSH'], dedupeKey: dedupeKey.slice(0, 120), ...(ring ? { data: { ...RING } } : {}) }).catch(() => undefined);
    this.gateway.emitChat(userId, 'med.update', { link: linkUrl });
  }
  private tellCustomer(r: Row, type: string, title: string, body: string, key: string): Promise<void> {
    return this.tellUser(Number(r.customer_id), type, title, body, `/mera/dawa/${String(r.med_number)}`, `${type}:${String(r.med_number)}:c:${key}`);
  }
  private async tellStore(r: Row, type: string, title: string, body: string, key: string, ring = false): Promise<void> {
    const s = (await this.db('sellers').where({ id: r.seller_id }).first('user_id')) as { user_id: number | null } | undefined;
    if (s?.user_id) await this.tellUser(Number(s.user_id), type, title, body, `/seller/dawa/${String(r.med_number)}`, `${type}:${String(r.med_number)}:s:${key}`, ring);
  }
  private async tellAdmin(r: Row, title: string, body: string, key: string): Promise<void> {
    await this.notify.sendToPermission('medstore.manage', { type: 'med.admin', title, body, linkUrl: '/admin/medical', channels: ['IN_APP', 'PUSH'], dedupeKey: `med:${key}:${String(r.med_number)}`.slice(0, 120) }).catch(() => undefined);
  }
}
