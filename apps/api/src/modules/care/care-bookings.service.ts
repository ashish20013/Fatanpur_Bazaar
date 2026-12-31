import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type { Knex } from 'knex';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CARE_DAY_TYPES, CARE_REPORT_TYPES, type CareBookingListItem, type CareBookingView, type CareHow, type CareKind, type CareStatus, type CareType } from '@fb/shared-types';
import { KNEX } from '../../database/knex.provider';
import { ENV, type Env } from '../../config/config.module';
import { AppError, conflict, notFound } from '../../common/errors';
import { signToken, verifyToken } from '../../common/utils/hash';
import { fourDigitCode } from '../../common/utils/ids';
import { fromPaise, percentOf, toPaise } from '../../common/utils/money';
import { savePrivate } from '../../common/utils/private-file';
import { istDate, istYmd } from '../../common/utils/time';
import { isGlobalAdmin, type AuthUser } from '../../common/types';
import { Log } from '../../common/logger';
import { AuditService } from '../audit/audit.service';
import { CronService } from '../jobs/cron.service';
import { EscalationsService, type EscalationKind } from '../escalations/escalations.service';
import { RingsService } from '../escalations/rings.service';
import { rule, type Row } from '../medical/medical.service';
import { shipFor } from '../medical/ship';
import { NotificationService } from '../notifications/notification.service';
import { PaymentsService } from '../payments/payments.service';
import { PrescriptionsService } from '../prescriptions/prescriptions.service';
import { RidesService } from '../rides/rides.service';
import { SettingsService } from '../settings/settings.service';
import { TrackingGateway } from '../tracking/tracking.gateway';
import { WalletService } from '../wallet/wallet.service';
import { CareService, slotIso } from './care.service';

type Trx = Knex.Transaction;
type Side = CareBookingListItem['side'];
export const CARE_PREFIX = 'CB-';
/** the native layer rings for this one like for a shop order */
const RING = { kind: 'seller_order', alert: 'FULLSCREEN', priority: 'HIGH' };
const LIVE: CareStatus[] = ['UNPAID', 'BOOKED', 'ACCEPTED', 'COMING', 'DONE'];
const PAID_LIVE = ['BOOKED', 'ACCEPTED', 'COMING', 'DONE'];
const PAY_MIN = 15;
const MAX_REPORTS = 10;
const iso = (v: unknown): string | null => (v ? new Date(v as string).toISOString() : null);
/** date and time on the wall in India */
const wall = (v: unknown): { date: string; time: string } => {
  const s = new Date(new Date(v as string).getTime() + 330 * 60_000).toISOString();
  return { date: s.slice(0, 10), time: s.slice(11, 16) };
};
const LINK = { c: '/mera/jaanch/', s: '/seller/jaanch/' };

export type BookInput = {
  centreId: number; serviceIds: number[]; days: number; how: CareHow; date: string; time: string; now: boolean; patient: { name: string; age: number; sex: 'M' | 'F' | 'O' }; addressId?: number; rxId?: number; wantPaper: boolean; note?: string; noSexTest?: boolean;
};

/**
 * v2 P14h (C211–C216, owner 26 Dec) — a test booking.
 *
 *   UNPAID → (paid) BOOKED → centre says yes → ACCEPTED → [they come home, or fetch him: COMING] → his code: DONE → report: REPORTED
 *
 * The time slot is held from the moment of booking. Until they set out anybody may call it off and all the money goes back; the
 * centre earns only when the report is on the customer's phone. Unanswered, not set out in time, report late: the admin is told.
 */
@Injectable()
export class CareBookingsService implements OnModuleInit {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    @Inject(ENV) private readonly env: Env,
    private readonly care: CareService,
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
  ) {}

  onModuleInit(): void {
    this.payments.registerExternal(CARE_PREFIX, (ref, id, amt) => this.captured(ref, id, amt));
    this.cron.register({ name: 'care:sweep', schedule: { fast: true }, run: async () => `${await this.sweep()} changed` });
  }

  // ── booking ──
  async book(u: AuthUser, b: BookInput): Promise<CareBookingView> {
    const { kind } = await this.care.centre(b.centreId);
    const hospital = kind === 'HOSPITAL';
    if (b.now && (!hospital || !['AMBULANCE', 'RIDE'].includes(b.how))) throw new AppError('VALIDATION_FAILED', {}, { field: 'now' });
    const atDoor = b.how !== 'VISIT' || b.wantPaper;
    if (atDoor && !b.addressId) throw new AppError('VALIDATION_FAILED', {}, { field: 'addressId' });
    const ship = atDoor ? await shipFor(this.db, this.rides, u, b.addressId!) : {};
    const ids = [...new Set(b.serviceIds)];
    const no = await this.db.transaction(async (trx) => {
      await trx('users').where({ id: u.id }).forUpdate().first('id'); // a double tap waits here
      // both locks come before the first plain read: a snapshot taken earlier would not show the booking we waited for
      const c = (await this.care.live(trx).where('c.seller_id', b.centreId).forUpdate().first('c.*', 's.user_id', 's.commission_pct')) as Row | undefined;
      if (!c) throw notFound();
      const [{ n }] = (await trx('care_bookings').where({ customer_id: u.id, status: 'UNPAID' }).count({ n: '*' })) as [{ n: number }];
      if (Number(n) >= 3) throw conflict('पहले की बुकिंग का भुगतान बाकी है — पहले उसे पूरा या रद्द करें', undefined, 'You have unpaid bookings — pay for them or cancel them first');
      if (Number(c.user_id) === u.id) throw conflict('यह आपका अपना केंद्र है', undefined, 'This is your own centre');
      if (Number(c.is_open) !== 1) throw conflict('यहाँ अभी बुकिंग बंद है', undefined, 'It is not taking bookings right now');
      const items = (await trx('care_services').whereIn('id', ids).where({ seller_id: b.centreId, is_on: 1, is_removed: 0 }).whereNull('stopped').whereRaw('FIND_IN_SET(type, ?) > 0', [String(c.types)]).orderBy('id')) as Row[];
      if (items.length !== ids.length) throw conflict('इनमें से कोई सेवा अब नहीं मिल रही — सूची दोबारा देखें', undefined, 'One of these is no longer available');
      const offered = b.how === 'HOME' ? c.home_on : b.how === 'RIDE' ? c.ride_on : b.how === 'AMBULANCE' ? c.ambulance_on : 1;
      if (Number(offered) !== 1 || (b.wantPaper && Number(c.paper_on) !== 1)) throw conflict('यहाँ यह सुविधा नहीं है', undefined, 'That is not offered here');
      if (b.how === 'HOME' && items.some((i) => Number(i.at_home) !== 1)) throw rule('इनमें से कोई जाँच घर पर नहीं हो सकती', 'One of these tests cannot be done at home', 'how');
      if (items.some((i) => Number(i.rx_required) === 1) && !b.rxId) throw new AppError('PRESCRIPTION_REQUIRED');
      if (items.some((i) => i.type === 'ULTRASOUND') && !b.noSexTest) throw rule('अल्ट्रासाउंड से पहले यह मानना ज़रूरी है कि भ्रूण का लिंग नहीं पूछेंगे', 'For an ultrasound you must agree not to ask the sex of the child', 'noSexTest');
      if (b.rxId && !(await trx('prescriptions').where({ id: b.rxId, user_id: u.id, for_stores: 1 }).whereNull('purged_at').first('id'))) throw new AppError('VALIDATION_FAILED', {}, { field: 'rxId' });
      // the centre's row is locked: two people pressing the last free time together cannot both have it
      if (b.now && Number(c.emergency) !== 1 && !this.openNow(c)) throw conflict('अस्पताल अभी बंद है — समय चुनकर बुक करें', undefined, 'The hospital is closed right now — pick a time');
      if (!b.now && !(await this.care.freeSlots(trx, c, b.date)).some((s) => s.time === b.time)) throw conflict('यह समय अभी-अभी भर गया — दूसरा समय चुनें', { slot: true }, 'That time was just taken — pick another');
      const qty = (i: Row): number => (CARE_DAY_TYPES.includes(i.type as CareType) ? b.days : 1);
      for (const i of items.filter((x) => x.free_now !== null)) {
        // one bed for him, held from now; the hospital writes the number up again when somebody leaves
        if (!(await trx('care_services').where({ id: i.id }).where('free_now', '>', 0).update({ free_now: trx.raw('free_now - 1'), updated_at: trx.raw('updated_at') }))) throw conflict(`${String(i.name)} — अभी ख़ाली नहीं है`, undefined, `${String(i.name)}: none free right now`);
      }
      const goods = items.reduce((a, i) => a + toPaise(String(i.price)) * qty(i), 0);
      const trip = b.how === 'HOME' ? String(c.home_fee) : b.how === 'RIDE' ? String(c.ride_fee) : b.how === 'AMBULANCE' ? String(c.ambulance_fee) : '0.00';
      const paper = b.wantPaper ? String(c.paper_fee) : '0.00';
      await trx.raw('INSERT INTO care_number_seq (day, n) VALUES (?, LAST_INSERT_ID(1)) ON DUPLICATE KEY UPDATE n = LAST_INSERT_ID(n + 1)', [istDate()]);
      const seq = Number(((await trx.raw('SELECT LAST_INSERT_ID() AS n')) as [{ n: number }[]])[0][0]!.n);
      const number = `${CARE_PREFIX}${istYmd()}-${String(seq).padStart(4, '0')}`;
      const [id] = (await trx('care_bookings').insert({
        booking_no: number, customer_id: u.id, seller_id: b.centreId, how: b.how, slot_at: b.now ? trx.raw('NOW()') : slotIso(b.date, b.time), is_now: b.now ? 1 : 0, needs_report: !hospital || items.some((i) => CARE_REPORT_TYPES.includes(i.type as CareType)) ? 1 : 0, patient_name: b.patient.name, patient_age: b.patient.age, patient_sex: b.patient.sex, rx_id: b.rxId ?? null, note: b.note || null, ...ship,
        want_paper: b.wantPaper ? 1 : 0, items_total: fromPaise(goods), trip_fee: trip, paper_fee: paper, total: fromPaise(goods + toPaise(trip) + toPaise(paper)), commission_pct: String(c.commission_pct), report_hours: Math.max(...items.map((i) => Number(i.report_hours))), code: fourDigitCode(),
      })) as [number];
      await trx('care_booking_items').insert(items.map((i) => ({ booking_id: id, service_id: i.id, type: i.type, name: i.doctor ? `${String(i.name)} — ${String(i.doctor)}`.slice(0, 120) : i.name, prep: i.prep, price: i.price, quantity: qty(i) })));
      return number;
    });
    return this.one(u, no);
  }

  /** Its own hours, for a vehicle asked for now. */
  private openNow(c: Row): boolean {
    const t = wall(new Date());
    return !String(c.off_days).split(',').includes(String(new Date(`${t.date}T00:00:00Z`).getUTCDay())) && t.time >= String(c.open_from) && t.time < String(c.open_to);
  }
  private word(r: Row, lab: string, hospital: string): string {
    return Number(r.needs_report) === 1 ? lab : hospital;
  }

  // ── money ──
  async pay(u: AuthUser, no: string, method: 'WALLET' | 'ONLINE', client: 'web' | 'app'): Promise<CareBookingView & { session?: unknown }> {
    if (method === 'WALLET') {
      await this.db.transaction(async (trx) => {
        const r = await this.locked(trx, no);
        if (Number(r.customer_id) !== u.id) throw notFound();
        this.payable(r);
        await this.wallet.debit(trx, u.id, toPaise(String(r.total)), 'ORDER_PAYMENT', no, 'जाँच / अस्पताल की बुकिंग');
        await this.markPaid(trx, r, 'WALLET', null);
        await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'care.pay', entityType: 'care_booking', entityId: no, after: { total: String(r.total), pay: 'WALLET' } }, trx);
      });
      await this.paidNews(no);
      return this.one(u, no);
    }
    const r = await this.row(no);
    if (Number(r.customer_id) !== u.id) throw notFound();
    this.payable(r);
    const returnUrl = client === 'app' ? `${this.env.APP_URL}/pay/done?o=${encodeURIComponent(no)}` : `${this.env.APP_URL}${LINK.c}${encodeURIComponent(no)}?check=1`;
    return { ...(await this.one(u, no)), session: await this.payments.externalSession({ ref: no, amount: String(r.total), userId: u.id, returnUrl }) };
  }
  private payable(r: Row): void {
    if (r.status !== 'UNPAID') throw conflict('इसका भुगतान हो चुका है या यह बंद है', { status: r.status }, 'It is already paid or closed');
  }
  private async markPaid(trx: Trx, r: Row, method: 'WALLET' | 'ONLINE', gatewayId: string | null): Promise<void> {
    await trx('care_bookings').where({ id: r.id }).update({ status: 'BOOKED', pay_method: method, amount_paid: r.total, gateway_payment_id: gatewayId, paid_at: trx.fn.now() });
  }
  async check(u: AuthUser, no: string): Promise<CareBookingView> {
    const r = await this.row(no);
    if (Number(r.customer_id) !== u.id) throw notFound();
    if (['UNPAID', 'CANCELLED'].includes(String(r.status))) await this.payments.externalReconcile(no).catch((e) => Log.warn('care.reconcile_failed', { err: String(e) }));
    return this.one(u, no);
  }
  /** Cashfree said paid: this booking while it is waiting → on; anything else goes to the wallet whole. */
  private async captured(no: string, gatewayPaymentId: string | null, amountPaise: number | null): Promise<void> {
    const res = await this.db.transaction(async (trx) => {
      const r = (await trx('care_bookings').where({ booking_no: no }).forUpdate().first()) as Row | undefined;
      if (!r || !(await this.payments.firstSeen(trx, no, gatewayPaymentId, amountPaise))) return null;
      const got = amountPaise ?? 0;
      const total = toPaise(String(r.total));
      const fits = r.status === 'UNPAID' && got >= total;
      if (fits) await this.markPaid(trx, r, 'ONLINE', gatewayPaymentId);
      const back = fits ? got - total : got;
      if (back > 0) await this.wallet.credit(trx, Number(r.customer_id), back, 'ORDER_REFUND', no, 'जाँच / अस्पताल की बुकिंग: पैसा वापस');
      return fits ? 'ok' : 'back';
    });
    if (res === 'ok') await this.paidNews(no);
    if (res === 'back') await this.tellCustomer(await this.row(no), 'care.refunded', 'पैसा आपके वॉलेट में', `${no}: बुकिंग बंद हो चुकी थी — पूरा पैसा वॉलेट में लौटाया`, String(gatewayPaymentId));
  }
  private async paidNews(no: string): Promise<void> {
    const r = await this.row(no);
    if (Number(r.is_now) === 1) return this.tellCentre(r, 'care.booked', r.how === 'AMBULANCE' ? '🚑 अभी एम्बुलेंस भेजें — पैसा आ गया' : '🚗 अभी गाड़ी भेजें — पैसा आ गया', `${no} · ${String(r.ship_village ?? '')} · ${String(r.patient_name)}`, 'paid', true);
    const w = wall(r.slot_at);
    await this.tellCentre(r, 'care.booked', '🩺 नई बुकिंग — पैसा आ गया', `${no} · ${w.date.slice(8)}/${w.date.slice(5, 7)} ${w.time} · ${r.how === 'HOME' ? 'घर से सैंपल' : r.how === 'RIDE' ? 'गाड़ी भेजनी है' : r.how === 'AMBULANCE' ? 'एम्बुलेंस भेजनी है' : 'मरीज़ ख़ुद आएँगे'}`, 'paid', true);
  }

  // ── the centre ──
  private async step(u: AuthUser, no: string, from: CareStatus[], patch: (r: Row, trx: Trx) => Promise<Row> | Row, action: string): Promise<Row> {
    const c = await this.care.centreOf(u);
    await this.db.transaction(async (trx) => {
      const r = await this.locked(trx, no);
      if (Number(r.seller_id) !== Number(c.seller_id)) throw notFound();
      if (!from.includes(r.status as CareStatus)) throw conflict('यह कदम अभी नहीं', { status: r.status }, 'Not at this step');
      await trx('care_bookings').where({ id: r.id }).update(await patch(r, trx));
      await this.audit.log({ actorId: u.id, actorRole: u.role, action, entityType: 'care_booking', entityId: no }, trx);
    });
    return this.row(no);
  }
  async accept(u: AuthUser, no: string): Promise<CareBookingView> {
    await this.care.working(u);
    const r = await this.step(u, no, ['BOOKED'], (_r, trx) => ({ status: 'ACCEPTED', accepted_at: trx.fn.now() }), 'care.accept');
    await this.done('CARE_ACCEPT', r, u.id);
    await this.tellCustomer(r, 'care.accepted', 'बुकिंग पक्की', `${await this.centreName(r)} — समय पर तैयार रहें`, '');
    return this.one(u, no);
  }
  async go(u: AuthUser, no: string): Promise<CareBookingView> {
    const r = await this.step(
      // a vehicle asked for now may leave before anybody pressed "take the booking"
      u, no, ['ACCEPTED', 'BOOKED'],
      (x, trx) => {
        if (x.status === 'BOOKED' && Number(x.is_now) !== 1) throw conflict('पहले बुकिंग लें', { status: x.status }, 'Take the booking first');
        if (x.how === 'VISIT') throw conflict('ग्राहक ख़ुद आएँगे', undefined, 'The customer is coming himself');
        if (new Date(x.slot_at as string).getTime() - Date.now() > 3 * 3_600_000) throw rule('अभी बहुत जल्दी है — समय से 3 घंटे पहले तक निकलें', 'Too early — set out within 3 hours of the time');
        return { status: 'COMING', coming_at: trx.fn.now(), accepted_at: x.accepted_at ?? trx.fn.now() };
      },
      'care.go',
    );
    await this.done('CARE_ACCEPT', r, u.id);
    await this.done('CARE_GO', r, u.id);
    await this.tellCustomer(r, 'care.coming', r.how === 'HOME' ? '🛵 सैंपल लेने निकल चुके हैं' : r.how === 'AMBULANCE' ? '🚑 एम्बुलेंस निकल चुकी है' : '🚗 गाड़ी निकल चुकी है', this.word(r, 'जाँच हो जाने पर ही 4 अंक का कोड बताएँ', 'इलाज हो जाने पर ही 4 अंक का कोड बताएँ'), '');
    return this.one(u, no);
  }
  /** The customer's code: the sample is taken or the test is done. The report clock starts here. */
  async doneWith(u: AuthUser, no: string, code: string): Promise<CareBookingView> {
    const r = await this.step(
      u, no, ['ACCEPTED', 'COMING'],
      async (x, trx) => {
        if (x.how !== 'VISIT' && x.status === 'ACCEPTED') throw conflict('पहले "निकल गए" दबाएँ', undefined, 'Press "set out" first');
        if (code !== String(x.code)) throw rule('कोड सही नहीं — ग्राहक से दोबारा पूछें', 'Wrong code — ask the customer again', 'code');
        // nothing to report (a doctor seen, a bed, an operation): this ends it
        return Number(x.needs_report) === 1 ? { status: 'DONE', done_at: trx.fn.now() } : this.earn(trx, x, true);
      },
      'care.done',
    );
    if (r.status === 'DONE') await this.tellDone(r);
    else await this.tellCustomer(r, 'care.done', 'इलाज पूरा हुआ', `${await this.centreName(r)} — पर्ची या छुट्टी का काग़ज़ डाला जाएगा तो यहीं मिलेगा`, '');
    return this.one(u, no);
  }
  private tellDone(r: Row): Promise<void> {
    return this.tellCustomer(r, 'care.done', 'जाँच हो गई', `रिपोर्ट ${Number(r.report_hours)} घंटे के अंदर यहीं आएगी`, '');
  }

  // ── the report ──
  /** Photo or PDF; the customer sees each one as soon as it is up. */
  async addReport(u: AuthUser, no: string, buf: Buffer): Promise<CareBookingView> {
    const c = await this.care.centreOf(u);
    const r = await this.row(no);
    if (Number(r.seller_id) !== Number(c.seller_id)) throw notFound();
    if (!['DONE', 'REPORTED'].includes(String(r.status))) throw conflict('रिपोर्ट जाँच के बाद ही डालें', { status: r.status }, 'Add the report after the test is done');
    const f = await savePrivate(this.env.STORAGE_PATH, 'reports', Number(r.customer_id), buf);
    await this.db.transaction(async (trx) => {
      await this.locked(trx, no);
      const [{ n }] = (await trx('care_reports').where({ booking_id: r.id }).count({ n: '*' })) as [{ n: number }];
      if (Number(n) >= MAX_REPORTS) throw conflict(`एक बुकिंग में ${MAX_REPORTS} फ़ाइल तक`, undefined, `Up to ${MAX_REPORTS} files in one booking`);
      const [id] = (await trx('care_reports').insert({ booking_id: r.id, file_path: f.rel, file_mime: f.mime, file_size: f.size, uploaded_by: u.id })) as [number];
      await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'care.report_add', entityType: 'care_booking', entityId: no, after: { report: id } }, trx);
    });
    if (r.status === 'REPORTED') await this.tellCustomer(r, 'care.report', this.word(r, 'रिपोर्ट में नई फ़ाइल', 'अस्पताल ने काग़ज़ डाला'), `${no} — खोलकर देखें`, String(Date.now()));
    return this.one(u, no);
  }
  /** All of it is up: the booking is complete and the centre has earned. */
  async reported(u: AuthUser, no: string): Promise<CareBookingView> {
    const r = await this.step(
      u, no, ['DONE'],
      async (x, trx) => {
        if (!(await trx('care_reports').where({ booking_id: x.id }).first('id'))) throw rule('पहले रिपोर्ट की फ़ाइल डालें', 'Add the report file first', 'report');
        return this.earn(trx, x);
      },
      'care.reported',
    );
    await this.done('CARE_REPORT', r, u.id);
    await this.tellCustomer(r, 'care.report', '📄 आपकी रिपोर्ट आ गई', `${await this.centreName(r)} — खोलकर देखें और डॉक्टर को दिखाएँ`, 'ready');
    return this.one(u, no);
  }
  private async earn(trx: Trx, r: Row, now = false): Promise<Row> {
    const m = this.share(r);
    await trx.raw('INSERT IGNORE INTO seller_ledger (seller_id, order_id, kind, gross, commission_pct, commission, net, note, ref) VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?)', [r.seller_id, 'SALE', String(r.total), String(r.commission_pct), fromPaise(m.commission), fromPaise(m.net), this.word(r, 'जाँच', 'अस्पताल'), r.booking_no] as Knex.RawBinding[]);
    return { status: 'REPORTED', reported_at: trx.fn.now(), ...(now ? { done_at: trx.fn.now() } : {}) };
  }
  /** Commission is on the tests alone; coming home, the vehicle and the paper copy are the centre's own cost. */
  private share(r: Row): { commission: number; net: number } {
    const commission = percentOf(toPaise(String(r.items_total)), Number(r.commission_pct));
    return { commission, net: toPaise(String(r.total)) - commission };
  }
  async paperGiven(u: AuthUser, no: string): Promise<CareBookingView> {
    const r = await this.step(
      u, no, ['REPORTED'],
      (x, trx) => {
        if (Number(x.want_paper) !== 1 || x.paper_at) throw conflict('यह कदम अभी नहीं', undefined, 'Not at this step');
        return { paper_at: trx.fn.now() };
      },
      'care.paper',
    );
    await this.tellCustomer(r, 'care.paper', 'काग़ज़ी रिपोर्ट घर पहुँचा दी', `${no} — न मिली हो तो कस्टमर केयर को बताएँ`, '');
    return this.one(u, no);
  }

  private token(id: number, uid: number): string {
    return signToken({ rep: id, uid, exp: Math.floor(Date.now() / 1000) + 600 }, this.env.APP_SECRET);
  }
  async serve(token: string, viewer: AuthUser, ip: string): Promise<{ buf: Buffer; mime: string; name: string }> {
    const d = verifyToken<{ rep: number; uid: number; exp: number }>(token, this.env.APP_SECRET);
    if (!d || typeof d.rep !== 'number' || typeof d.exp !== 'number' || d.exp < Math.floor(Date.now() / 1000) || viewer.id !== d.uid) throw new AppError('FORBIDDEN');
    const f = (await this.db('care_reports as x').join('care_bookings as b', 'b.id', 'x.booking_id').join('sellers as s', 's.id', 'b.seller_id').where('x.id', d.rep).first('x.*', 'b.customer_id', 'b.booking_no', 's.user_id')) as Row | undefined;
    if (!f) throw notFound();
    const allowed = Number(f.customer_id) === viewer.id || (viewer.role === 'SELLER' && Number(f.user_id) === viewer.id) || isGlobalAdmin(viewer) || viewer.permissions.has('care.manage');
    if (!allowed) throw new AppError('FORBIDDEN');
    const buf = await readFile(join(this.env.STORAGE_PATH, String(f.file_path)));
    await this.audit.log({ actorId: viewer.id, actorRole: viewer.role, action: 'care.report_view', entityType: 'care_booking', entityId: String(f.booking_no), ip });
    return { buf, mime: String(f.file_mime), name: `report-${String(f.booking_no)}-${Number(f.id)}.${f.file_mime === 'application/pdf' ? 'pdf' : 'jpg'}` };
  }

  // ── calling it off ──
  /** He may until they set out; for his own visit, until his time. */
  private mayCancel(r: Row, side: Side): boolean {
    if (side === 'CENTRE') return ['BOOKED', 'ACCEPTED', 'COMING'].includes(String(r.status));
    if (side !== 'CUSTOMER') return LIVE.includes(r.status as CareStatus);
    if (r.status === 'ACCEPTED' && r.how === 'VISIT') return new Date(r.slot_at as string).getTime() > Date.now();
    return ['UNPAID', 'BOOKED', 'ACCEPTED'].includes(String(r.status));
  }
  async cancel(u: AuthUser, no: string, reason: string, ip: string): Promise<CareBookingView> {
    const side = await this.db.transaction(async (trx) => {
      const r = await this.locked(trx, no);
      const side = await this.sideOf(r, u);
      if (!side) throw notFound();
      if (!this.mayCancel(r, side)) throw conflict('यह अब यहाँ से रद्द नहीं हो सकता — कस्टमर केयर से बात करें', { status: r.status }, 'It can no longer be cancelled here — talk to customer care');
      await this.close(trx, r, side === 'CENTRE' ? 'SELLER' : 'CUSTOMER', reason, u.id, ip);
      return side;
    });
    const r = await this.row(no);
    if (side === 'CENTRE') await this.tellCustomer(r, 'care.cancelled', this.word(r, 'केंद्र यह जाँच नहीं कर पाएगा', 'अस्पताल यह बुकिंग नहीं ले पाया'), `${reason} · पूरा पैसा आपके वॉलेट में`, '');
    else if (r.paid_at) await this.tellCentre(r, 'care.cancelled', 'ग्राहक ने बुकिंग रद्द की', `${no} — ${reason}`, '');
    return this.one(u, no);
  }
  private async close(trx: Trx, r: Row, role: string, reason: string, actorId: number | null, ip?: string): Promise<void> {
    const back = toPaise(String(r.amount_paid)) - toPaise(String(r.refunded_amount));
    await trx('care_bookings').where({ id: r.id }).update({ status: 'CANCELLED', cancelled_at: trx.fn.now(), cancelled_by_role: role, cancel_reason: reason.slice(0, 255), refunded_amount: r.amount_paid });
    // a counted bed is free again
    await trx('care_services').whereIn('id', trx('care_booking_items').where({ booking_id: r.id }).select('service_id')).whereNotNull('free_now').update({ free_now: trx.raw('free_now + 1'), updated_at: trx.raw('updated_at') });
    if (back > 0) await this.wallet.credit(trx, Number(r.customer_id), back, 'ORDER_REFUND', String(r.booking_no), 'जाँच / अस्पताल की बुकिंग रद्द — पूरा पैसा वापस', actorId);
    await this.audit.log({ actorId, actorRole: role as never, action: 'care.cancel', entityType: 'care_booking', entityId: String(r.booking_no), after: { refunded: fromPaise(Math.max(0, back)) }, reason, ip }, trx);
  }

  // ── admin ──
  async adminCancel(no: string, reason: string, actor: AuthUser, ip: string): Promise<void> {
    await this.db.transaction(async (trx) => {
      const r = await this.locked(trx, no);
      if (!this.mayCancel(r, 'ADMIN')) throw conflict('यह पहले ही बंद है', { status: r.status }, 'It is already closed');
      await this.close(trx, r, actor.role, reason, actor.id, ip);
    });
    const r = await this.row(no);
    await this.tellCustomer(r, 'care.cancelled', 'बुकिंग रद्द', `${reason}${r.paid_at ? ' · पूरा पैसा आपके वॉलेट में' : ''}`, 'admin');
    if (r.paid_at) await this.tellCentre(r, 'care.cancelled', 'एडमिन ने बुकिंग रद्द की', `${no} — ${reason}`, 'admin');
  }
  /** C220 — the hospital did not send it, so the admin arranged a vehicle himself; the customer reads who is coming. */
  async adminSend(no: string, note: string, actor: AuthUser, ip: string): Promise<void> {
    await this.db.transaction(async (trx) => {
      const r = await this.locked(trx, no);
      if (!['BOOKED', 'ACCEPTED'].includes(String(r.status)) || r.how === 'VISIT') throw conflict('यह कदम अभी नहीं', { status: r.status }, 'Not at this step');
      await trx('care_bookings').where({ id: r.id }).update({ status: 'COMING', coming_at: trx.fn.now(), accepted_at: r.accepted_at ?? trx.fn.now() });
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'care.admin_send', entityType: 'care_booking', entityId: no, before: { status: r.status }, after: { status: 'COMING' }, reason: note, ip }, trx);
    });
    const r = await this.row(no);
    for (const k of ['CARE_ACCEPT', 'CARE_GO'] as const) await this.escalations.resolve(k, Number(r.id), 'ADMIN_SENT', actor.id);
    await this.tellCustomer(r, 'care.coming', '🚑 गाड़ी निकल चुकी है', note, 'admin');
    await this.tellCentre(r, 'care.coming', 'एडमिन ने गाड़ी भेज दी', `${no} — ${note}. मरीज़ के आने की तैयारी रखें।`, 'admin', true);
  }
  /** One step on, by the admin's word: the test was done but he could not give the code · the report was handed over on paper. */
  async adminFinish(no: string, reason: string, actor: AuthUser, ip: string): Promise<void> {
    await this.db.transaction(async (trx) => {
      const r = await this.locked(trx, no);
      if (!['ACCEPTED', 'COMING', 'DONE'].includes(String(r.status))) throw conflict('यह कदम अभी नहीं', { status: r.status }, 'Not at this step');
      const next: Row = r.status === 'DONE' || Number(r.needs_report) !== 1 ? await this.earn(trx, r, r.status !== 'DONE') : { status: 'DONE', done_at: trx.fn.now() };
      await trx('care_bookings').where({ id: r.id }).update(next);
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'care.admin_finish', entityType: 'care_booking', entityId: no, before: { status: r.status }, after: { status: next.status }, reason, ip }, trx);
    });
    const r = await this.row(no);
    if (r.status === 'DONE') await this.tellDone(r);
    else await this.tellCustomer(r, 'care.report', 'बुकिंग पूरी मानी गई', `${no} — ${reason}`, 'admin');
  }

  // ── the clocks: each one rings once ──
  private async due(flag: string, q: Knex.QueryBuilder, act: (r: Row) => Promise<void>): Promise<number> {
    let n = 0;
    for (const r of (await q.whereNull(flag).limit(100)) as Row[]) {
      if (!(await this.db('care_bookings').where({ id: r.id }).whereNull(flag).update({ [flag]: this.db.fn.now() }))) continue;
      await act(r);
      n++;
    }
    return n;
  }
  private async lateFor(kind: EscalationKind, r: Row, title: string, cause: string, since: unknown): Promise<void> {
    await this.tellAdmin(r, title, `${String(r.booking_no)} · ${await this.centreName(r)} — बात करें या रद्द करके पैसा लौटाएँ`, kind);
    await this.escalations.open(kind, { type: 'care_booking', id: Number(r.id), label: String(r.booking_no) }, cause, since as string);
  }
  async sweep(): Promise<number> {
    const t = (): Knex.QueryBuilder => this.db('care_bookings');
    const ago = (m: number): Knex.Raw => this.db.raw('NOW() - INTERVAL ? MINUTE', [m]);
    const ahead = (m: number): Knex.Raw => this.db.raw('NOW() + INTERVAL ? MINUTE', [m]);
    const [acceptMin, rush] = [await this.settings.int('care_accept_minutes', 15), await this.settings.int('care_ambulance_minutes', 5)];
    let n = 0;
    for (const r of (await t().where({ status: 'BOOKED' }).whereNull('accept_alert_at').where('paid_at', '>=', ago(acceptMin)).limit(100)) as Row[]) {
      const turn = await this.rings.next('medical', 'CARE_ACCEPT', Number(r.id), r.paid_at as string, (Number(r.is_now) === 1 ? Math.min(rush, acceptMin) : acceptMin) * 60);
      if (!turn) continue;
      await this.tellCentre(r, 'care.booked', '⏰ बुकिंग का जवाब बाकी है', `${String(r.booking_no)} — अभी जवाब दें`, `again${turn}`, true);
      n++;
    }
    n += await this.due('accept_alert_at', t().where({ status: 'BOOKED' }).where('paid_at', '<', ago(acceptMin)), (r) => this.lateFor('CARE_ACCEPT', r, 'जाँच केंद्र / अस्पताल ने जवाब नहीं दिया', 'NOT_ACCEPTED', r.paid_at));
    n += await this.due('go_alert_at', t().whereIn('status', ['BOOKED', 'ACCEPTED']).where({ is_now: 1 }).where('paid_at', '<', ago(rush)), async (r) => {
      await this.tellCentre(r, 'care.late', '🚑 गाड़ी अभी तक नहीं निकली', `${String(r.booking_no)} — अभी भेजें, एडमिन को ख़बर हो गई है`, 'rush', true);
      await this.lateFor('CARE_GO', r, '🚑 अस्पताल ने गाड़ी नहीं भेजी — अभी इंतज़ाम करें', 'NOT_LEFT', r.paid_at);
      await this.tellCustomer(r, 'care.late', 'गाड़ी में देर हो रही है', 'हमारी टीम को ख़बर हो गई है। हालत गंभीर हो तो 108 पर फ़ोन करें।', 'rush');
    });
    n += await this.due('remind_at', t().where({ status: 'ACCEPTED', is_now: 0 }).where('slot_at', '<', ahead(60)), async (r) => {
      const w = wall(r.slot_at);
      const prep = ((await this.db('care_booking_items').where({ booking_id: r.id }).whereNotNull('prep').pluck('prep')) as string[])[0];
      await this.tellCustomer(r, 'care.remind', `आज ${w.time} बजे आपकी ${this.word(r, 'जाँच', 'अस्पताल की बुकिंग')} है`, prep ?? (r.how === 'VISIT' ? await this.centreName(r) : 'घर पर तैयार रहें'), '');
      if (r.how !== 'VISIT') await this.tellCentre(r, 'care.remind', r.how === 'HOME' ? 'सैंपल लेने जाने का समय' : 'गाड़ी भेजने का समय', `${String(r.booking_no)} · ${w.time} · ${String(r.ship_village ?? '')}`, '', true);
    });
    n += await this.due('go_alert_at', t().where({ status: 'ACCEPTED', is_now: 0 }).whereNot({ how: 'VISIT' }).where('slot_at', '<', ago(10)), async (r) => {
      await this.tellCentre(r, 'care.late', 'आप समय पर नहीं निकले', `${String(r.booking_no)} — अभी निकलें और "निकल गए" दबाएँ`, '', true);
      await this.lateFor('CARE_GO', r, r.how !== 'HOME' ? 'गाड़ी समय पर नहीं भेजी गई' : 'सैंपल लेने कोई नहीं निकला', 'NOT_LEFT', r.slot_at);
    });
    n += await this.due('report_alert_at', t().where({ status: 'DONE' }).whereRaw('done_at + INTERVAL report_hours HOUR < NOW()'), async (r) => {
      await this.tellCentre(r, 'care.late', 'रिपोर्ट का समय निकल गया', `${String(r.booking_no)} — अभी रिपोर्ट डालें`, 'rep', true);
      await this.lateFor('CARE_REPORT', r, 'जाँच की रिपोर्ट समय पर नहीं आई', 'NO_REPORT', new Date(new Date(r.done_at as string).getTime() + Number(r.report_hours) * 3_600_000));
    });
    const dead = (await t().where((w) => w.where({ status: 'UNPAID' }).where('created_at', '<', ago(PAY_MIN))).orWhere((w) => w.where({ status: 'BOOKED' }).whereRaw('slot_at < NOW() - INTERVAL IF(is_now = 1, 60, 0) MINUTE')).limit(100).select('booking_no', 'status')) as { booking_no: string; status: string }[];
    for (const d of dead) {
      const r = await this.db.transaction(async (trx) => {
        const x = await this.locked(trx, d.booking_no);
        if (x.status !== d.status) return null;
        await this.close(trx, x, 'SYSTEM', d.status === 'BOOKED' ? 'समय पर जवाब नहीं मिला' : 'समय पर भुगतान नहीं हुआ', null);
        return x;
      });
      if (!r) continue;
      n++;
      if (d.status !== 'BOOKED') continue;
      await this.tellCustomer(r, 'care.cancelled', 'जवाब नहीं आया — पूरा पैसा वापस', `${d.booking_no} — दूसरी जगह या समय चुनें`, 'late');
      await this.tellCentre(r, 'care.cancelled', 'बुकिंग छूट गई', `${d.booking_no} — आपने समय पर जवाब नहीं दिया`, 'late');
    }
    // his time was yesterday and nothing was pressed: a person has to look at it
    for (const r of (await t().whereIn('status', ['ACCEPTED', 'COMING']).where('slot_at', '<', ago(24 * 60)).limit(50)) as Row[]) await this.tellAdmin(r, 'बुकिंग पूरी हुई या नहीं — पता करें', `${String(r.booking_no)} · ${await this.centreName(r)}`, 'stale');
    return n + (await this.care.regAlerts());
  }

  // ── reading ──
  private async row(no: string): Promise<Row> {
    const r = (await this.db('care_bookings').where({ booking_no: no }).first()) as Row | undefined;
    if (!r) throw notFound();
    return r;
  }
  private async locked(trx: Trx, no: string): Promise<Row> {
    const r = (await trx('care_bookings').where({ booking_no: no }).forUpdate().first()) as Row | undefined;
    if (!r) throw notFound();
    return r;
  }
  private async centreName(r: Row): Promise<string> {
    return String(((await this.db('sellers').where({ id: r.seller_id }).first('name')) as { name: string } | undefined)?.name ?? '');
  }
  /** null = a stranger; a centre knows a booking only once it is paid. */
  private async sideOf(r: Row, u: AuthUser): Promise<Side | null> {
    if (Number(r.customer_id) === u.id) return 'CUSTOMER';
    if (u.role !== 'SELLER' || !r.paid_at) return null;
    return (await this.db('sellers').where({ id: r.seller_id, user_id: u.id }).whereNot('status', 'ARCHIVED').first('id')) ? 'CENTRE' : null;
  }
  async one(u: AuthUser, no: string): Promise<CareBookingView> {
    const r = await this.row(no);
    const side = await this.sideOf(r, u);
    if (!side) throw notFound();
    return this.view(r, side, u);
  }
  async adminOne(u: AuthUser, no: string): Promise<CareBookingView> {
    return this.view(await this.row(no), 'ADMIN', u);
  }
  async mine(u: AuthUser): Promise<CareBookingListItem[]> {
    return this.items((await this.db('care_bookings').where({ customer_id: u.id }).orderByRaw("status IN ('REPORTED', 'CANCELLED'), id DESC").limit(50)) as Row[], 'CUSTOMER');
  }
  async forCentre(u: AuthUser): Promise<CareBookingListItem[]> {
    const c = await this.care.centreOf(u);
    return this.items((await this.db('care_bookings').where({ seller_id: c.seller_id }).whereNotNull('paid_at').orderByRaw("status IN ('REPORTED', 'CANCELLED'), status = 'BOOKED' DESC, IF(status IN ('REPORTED', 'CANCELLED'), -id, UNIX_TIMESTAMP(slot_at))").limit(100)) as Row[], 'CENTRE');
  }
  async adminList(status: CareStatus | 'LATE' | undefined, page: number): Promise<{ items: CareBookingListItem[]; total: number }> {
    const q = this.db('care_bookings');
    if (status === 'LATE') q.whereRaw("((status = 'BOOKED' AND accept_alert_at IS NOT NULL) OR (status IN ('BOOKED', 'ACCEPTED') AND go_alert_at IS NOT NULL) OR (status = 'DONE' AND report_alert_at IS NOT NULL))");
    else if (status) q.where({ status });
    const [{ n }] = (await q.clone().count({ n: '*' })) as [{ n: number }];
    return { total: Number(n), items: await this.items((await q.orderBy('id', 'desc').limit(50).offset((page - 1) * 50)) as Row[], 'ADMIN') };
  }
  private async items(rows: Row[], side: Side): Promise<CareBookingListItem[]> {
    if (!rows.length) return [];
    const [shops, kinds, lines] = await Promise.all([
      this.db('sellers').whereIn('id', rows.map((r) => Number(r.seller_id))).select('id', 'name') as Promise<{ id: number; name: string }[]>,
      this.db('care_centres').whereIn('seller_id', rows.map((r) => Number(r.seller_id))).select('seller_id', 'kind') as Promise<{ seller_id: number; kind: CareKind }[]>,
      this.db('care_booking_items').whereIn('booking_id', rows.map((r) => Number(r.id))).orderBy('id').select('booking_id', 'name') as Promise<{ booking_id: number; name: string }[]>,
    ]);
    const shop = new Map(shops.map((s) => [Number(s.id), s.name]));
    const kind = new Map(kinds.map((k) => [Number(k.seller_id), k.kind]));
    return rows.map((r) => ({
      bookingNo: String(r.booking_no), status: r.status as CareStatus, side, kind: kind.get(Number(r.seller_id)) ?? 'DIAGNOSTIC', how: r.how as CareHow, now: Number(r.is_now) === 1, centreName: shop.get(Number(r.seller_id)) ?? '', patientName: String(r.patient_name), village: (r.ship_village as string | null) ?? null,
      tests: lines.filter((l) => Number(l.booking_id) === Number(r.id)).map((l) => l.name), ...wall(r.slot_at), total: String(r.total),
      late: (r.status === 'BOOKED' && r.accept_alert_at !== null) || (['BOOKED', 'ACCEPTED'].includes(String(r.status)) && r.go_alert_at !== null) || (r.status === 'DONE' && r.report_alert_at !== null), createdAt: iso(r.created_at)!,
    }));
  }
  private async view(r: Row, side: Side, u: AuthUser): Promise<CareBookingView> {
    const [it] = await this.items([r], side);
    const c = (await this.db('care_centres as c').join('sellers as s', 's.id', 'c.seller_id').where('c.seller_id', r.seller_id as number).first('c.*', 's.address', 's.lat', 's.lng')) as Row;
    const lines = (await this.db('care_booking_items').where({ booking_id: r.id }).orderBy('id')) as Row[];
    const reports = (await this.db('care_reports').where({ booking_id: r.id }).orderBy('id').select('id', 'file_mime', 'created_at')) as Row[];
    const status = r.status as CareStatus;
    const text = (v: unknown): string | null => (v === null || v === undefined ? null : String(v));
    // the centre keeps his house only while it has to go there
    const showShip = r.ship_line1 && (side !== 'CENTRE' || PAID_LIVE.includes(status) || (status === 'REPORTED' && Number(r.want_paper) === 1 && !r.paper_at));
    const code = side === 'CUSTOMER' && (status === 'COMING' || (status === 'ACCEPTED' && r.how === 'VISIT'));
    return {
      ...it!,
      centre: { name: it!.centreName, address: text(c.address), regNo: String(c.reg_no), doctor: String(c.doctor), doctorReg: String(c.doctor_reg), lat: text(c.lat), lng: text(c.lng) },
      patient: { name: String(r.patient_name), age: Number(r.patient_age), sex: r.patient_sex as 'M' | 'F' | 'O' },
      ship: showShip ? { name: String(r.ship_name), village: text(r.ship_village), line1: String(r.ship_line1), landmark: text(r.ship_landmark), lat: text(r.ship_lat), lng: text(r.ship_lng) } : null,
      note: text(r.note),
      lines: lines.map((l) => ({ id: Number(l.id), type: l.type as CareType, name: String(l.name), prep: text(l.prep), price: String(l.price), quantity: Number(l.quantity) })),
      needsReport: Number(r.needs_report) === 1,
      itemsTotal: String(r.items_total), tripFee: String(r.trip_fee), paperFee: String(r.paper_fee), wantPaper: Number(r.want_paper) === 1, paperGiven: r.paper_at !== null, amountPaid: String(r.amount_paid), refunded: String(r.refunded_amount), cancelReason: text(r.cancel_reason),
      canCancel: this.mayCancel(r, side),
      rxUrl: r.rx_id !== null && !(side === 'CENTRE' && status === 'CANCELLED') ? `/v1/files/rx/${this.rx.token(Number(r.rx_id), u.id)}` : null,
      reports: reports.map((x) => ({ id: Number(x.id), url: `/v1/files/care-report/${this.token(Number(x.id), u.id)}`, pdf: x.file_mime === 'application/pdf', at: iso(x.created_at)! })),
      reportBy: r.done_at && Number(r.needs_report) === 1 ? new Date(new Date(r.done_at as string).getTime() + Number(r.report_hours) * 3_600_000).toISOString() : null,
      ...(code ? { code: String(r.code) } : {}),
      ...(side === 'CENTRE' ? { earning: fromPaise(this.share(r).net) } : {}),
      payBy: status === 'UNPAID' ? new Date(new Date(r.created_at as string).getTime() + PAY_MIN * 60_000).toISOString() : null,
      chat: side !== 'ADMIN' && PAID_LIVE.includes(status),
    };
  }

  // ── telling people ──
  private done(kind: EscalationKind, r: Row, by: number): Promise<void> {
    return this.escalations.resolve(kind, Number(r.id), 'DONE', by);
  }
  private async tellUser(userId: number, type: string, title: string, body: string, linkUrl: string, dedupeKey: string, ring = false): Promise<void> {
    await this.notify.send({ userId, type, title, body, linkUrl, channels: ['IN_APP', 'PUSH'], dedupeKey: dedupeKey.slice(0, 120), ...(ring ? { data: { ...RING } } : {}) }).catch(() => undefined);
    this.gateway.emitChat(userId, 'care.update', { link: linkUrl });
  }
  private tellCustomer(r: Row, type: string, title: string, body: string, key: string): Promise<void> {
    return this.tellUser(Number(r.customer_id), type, title, body, `${LINK.c}${String(r.booking_no)}`, `${type}:${String(r.booking_no)}:c:${key}`);
  }
  private async tellCentre(r: Row, type: string, title: string, body: string, key: string, ring = false): Promise<void> {
    const s = (await this.db('sellers').where({ id: r.seller_id }).first('user_id')) as { user_id: number | null } | undefined;
    if (s?.user_id) await this.tellUser(Number(s.user_id), type, title, body, `${LINK.s}${String(r.booking_no)}`, `${type}:${String(r.booking_no)}:s:${key}`, ring);
  }
  private async tellAdmin(r: Row, title: string, body: string, key: string): Promise<void> {
    await this.notify.sendToPermission('care.manage', { type: 'care.admin', title, body, linkUrl: '/admin/jaanch', channels: ['IN_APP', 'PUSH'], dedupeKey: `care:${key}:${String(r.booking_no)}`.slice(0, 120) }).catch(() => undefined);
  }
}
