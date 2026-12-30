import { sayWhen } from '@fb/shared-types';
import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import type { Knex } from 'knex';
import { holdsRole } from '../../common/held-role';
import { KNEX } from '../../database/knex.provider';
import { ENV, type Env } from '../../config/config.module';
import { AppError, conflict, notFound } from '../../common/errors';
import { fromPaise, percentOf, toPaise } from '../../common/utils/money';
import { dateOnly, istDate, istYmd } from '../../common/utils/time';
import type { AuthUser } from '../../common/types';
import { Log } from '../../common/logger';
import { AuditService } from '../audit/audit.service';
import { CronService } from '../jobs/cron.service';
import { NotificationService } from '../notifications/notification.service';
import { PaymentsService } from '../payments/payments.service';
import { SettingsService } from '../settings/settings.service';
import { WalletService } from '../wallet/wallet.service';
import { CallService } from '../chat/call.service';
import { PresenceService } from '../chat/presence.service';
import type { ConvRow } from '../chat/chat.service';

type Row = Record<string, unknown>;
export const CONSULT_PREFIX = 'DC-';
export const CONSENT_VERSION = 'TPG2020-v1';
export type RxMedicine = { name: string; dose: string; when: string; days: number; note?: string };
export type RxInput = { diagnosis: string; medicines: RxMedicine[]; investigations?: string; advice?: string; followUpDays?: number; noRestrictedDrugs: true };
export type BookInput = { doctorId: number; slotId: number; patientName: string; patientAge: number; patientGender: 'F' | 'M' | 'O'; problem: string; consent: true; payMethod: 'WALLET' | 'ONLINE' };

const hhmm = (v: unknown): string => String(v).slice(0, 5);
/** The slot's start as a real instant (slots are IST wall-clock). */
const at = (date: unknown, time: unknown): number => new Date(`${dateOnly(date)}T${hhmm(time)}:00+05:30`).getTime();
const addDays = (ymd: string, n: number): string => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const rule = (hi: string, en: string, field?: string): AppError => new AppError('BUSINESS_RULE', { reason: hi, reasonEn: en }, field ? { field } : undefined);

/**
 * v2 P9d-2 (C158, A65) — doctor consultations. The doctor opens slots; the patient picks one, agrees to a video
 * consultation (Telemedicine Practice Guidelines 2020) and pays the whole fee first — from the wallet at once, or
 * online (Cashfree, reference DC-…) with the slot held for a few minutes. After the consultation the doctor marks it
 * finished and his share (fee − commission, 0 % unless the admin sets one) goes to his wallet and the payout list.
 * Cancelled by the doctor or the admin, or by the patient in time → the whole fee back to the patient's wallet.
 * A consultation still open hours after its slot alerts the admin (owner: escalate, not decide automatically).
 */
@Injectable()
export class ConsultationsService implements OnModuleInit {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    @Inject(ENV) private readonly env: Env,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly notify: NotificationService,
    private readonly payments: PaymentsService,
    private readonly wallet: WalletService,
    private readonly cron: CronService,
    private readonly calls: CallService,
    private readonly presence: PresenceService,
  ) {}

  onModuleInit(): void {
    this.payments.registerExternal(CONSULT_PREFIX, (ref, id, amt) => this.captured(ref, id, amt));
    this.cron.register({ name: 'consults:sweep', schedule: { fast: true }, run: async () => `${await this.sweep()} changed` });
  }

  private async gate(): Promise<void> {
    if (!(await this.settings.feature('doctor'))) throw notFound();
  }

  // ── doctor: slots ──
  async addSlots(u: AuthUser, b: { date: string; from: string; to: string }): Promise<unknown[]> {
    const today = istDate();
    if (b.date < today || b.date > addDays(today, 14)) throw rule('आज से 14 दिन के अंदर की तारीख चुनें', 'Pick a date within the next 14 days', 'date');
    const len = await this.settings.int('doctor_slot_minutes', 15);
    const [fh, fm] = b.from.split(':').map(Number);
    const [th, tm] = b.to.split(':').map(Number);
    const start = fh! * 60 + fm!;
    const end = th! * 60 + tm!;
    if (end - start < len) throw rule('शुरू और ख़त्म का समय सही नहीं', 'The start and end time are not right', 'to');
    if ((end - start) / len > 48) throw rule('एक बार में 48 स्लॉट तक', 'Up to 48 slots at a time', 'to');
    const rows: Row[] = [];
    const now = Date.now();
    for (let m = start; m + len <= end; m += len) {
      const s = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
      const e = `${String(Math.floor((m + len) / 60)).padStart(2, '0')}:${String((m + len) % 60).padStart(2, '0')}`;
      if (at(b.date, s) <= now) continue;
      rows.push({ doctor_id: u.id, slot_date: b.date, start_time: `${s}:00`, end_time: `${e}:00`, status: 'OPEN' });
    }
    if (!rows.length) throw rule('यह समय निकल चुका है', 'That time has already passed', 'from');
    await this.db('doctor_slots').insert(rows).onConflict(['doctor_id', 'slot_date', 'start_time']).ignore();
    await this.db('doctor_profiles').where({ user_id: u.id }).update({ is_available: 1 }); // he opens times: patients must see them
    return this.mySlots(u);
  }

  async mySlots(u: AuthUser): Promise<unknown[]> {
    const rows = (await this.db('doctor_slots as s')
      .leftJoin('consultations as c', 'c.id', 's.consultation_id')
      .where('s.doctor_id', u.id)
      .where('s.slot_date', '>=', istDate())
      .whereNot('s.status', 'CANCELLED')
      .orderBy([{ column: 's.slot_date' }, { column: 's.start_time' }])
      .limit(300)
      .select('s.id', 's.slot_date', 's.start_time', 's.end_time', 's.status', 'c.consult_number')) as Row[];
    return rows.map((r) => ({ id: Number(r.id), date: dateOnly(r.slot_date), start: hhmm(r.start_time), end: hhmm(r.end_time), status: String(r.status), consultNumber: (r.consult_number as string | null) ?? null }));
  }

  async removeSlot(u: AuthUser, id: number): Promise<unknown[]> {
    const n = await this.db('doctor_slots').where({ id, doctor_id: u.id, status: 'OPEN' }).update({ status: 'CANCELLED' });
    if (!n) throw notFound(); // someone else's, booked, or gone — all look the same
    return this.mySlots(u);
  }

  // ── patient ──
  async openSlots(doctorId: number): Promise<unknown[]> {
    await this.gate();
    const today = istDate();
    const rows = (await this.db('doctor_slots as s')
      .join('doctor_profiles as d', 'd.user_id', 's.doctor_id')
      .join('users as u', 'u.id', 's.doctor_id')
      .where({ 's.doctor_id': doctorId, 's.status': 'OPEN', 'd.is_listed': 1, 'd.is_available': 1, 'u.status': 'ACTIVE' }).where(holdsRole('u', 'DOCTOR'))
      .whereNotNull('d.verified_at')
      .whereBetween('s.slot_date', [today, addDays(today, 14)])
      .orderBy([{ column: 's.slot_date' }, { column: 's.start_time' }])
      .limit(200)
      .select('s.id', 's.slot_date', 's.start_time', 's.end_time')) as Row[];
    const soon = Date.now() + 10 * 60_000; // a slot that starts in 10 minutes cannot be paid and joined in time
    return rows.filter((r) => at(r.slot_date, r.start_time) > soon).map((r) => ({ id: Number(r.id), date: dateOnly(r.slot_date), start: hhmm(r.start_time), end: hhmm(r.end_time) }));
  }

  async book(u: AuthUser, b: BookInput): Promise<unknown> {
    await this.gate();
    if (b.doctorId === u.id) throw rule('आप अपने ही पास परामर्श बुक नहीं कर सकते', 'You cannot book yourself', 'doctorId');
    if (b.payMethod === 'ONLINE' && !(await this.payments.gatewayReady()).ready) throw new AppError('PAYMENT_METHOD_UNAVAILABLE', { reason: 'ऑनलाइन भुगतान अभी चालू नहीं है — वॉलेट से दें', reasonEn: 'Online payment is not on yet — pay from the wallet' });
    const pct = Math.min(50, Math.max(0, await this.settings.num('doctor_commission_pct', 0)));
    const no = await this.db.transaction(async (trx) => {
      const d = (await trx('doctor_profiles as d').join('users as u', 'u.id', 'd.user_id').where({ 'd.user_id': b.doctorId, 'd.is_listed': 1, 'd.is_available': 1, 'u.status': 'ACTIVE' }).where(holdsRole('u', 'DOCTOR')).whereNotNull('d.verified_at').first('d.fee', 'd.display_name')) as Row | undefined;
      if (!d) throw notFound();
      const slot = (await trx('doctor_slots').where({ id: b.slotId, doctor_id: b.doctorId }).forUpdate().first()) as Row | undefined;
      if (!slot) throw notFound();
      if (slot.status !== 'OPEN') throw conflict('यह समय अभी किसी और ने ले लिया — दूसरा चुनें', undefined, 'Someone just took this time — pick another');
      if (at(slot.slot_date, slot.start_time) <= Date.now() + 10 * 60_000) throw rule('यह समय निकल चुका है — दूसरा चुनें', 'This time has passed — pick another', 'slotId');
      const fee = toPaise(String(d.fee));
      const share = fee - percentOf(fee, pct);
      await trx.raw('INSERT INTO consultation_number_seq (day, n) VALUES (?, LAST_INSERT_ID(1)) ON DUPLICATE KEY UPDATE n = LAST_INSERT_ID(n + 1)', [istDate()]);
      const seq = Number(((await trx.raw('SELECT LAST_INSERT_ID() AS n')) as [{ n: number }[]])[0][0].n);
      const number = `${CONSULT_PREFIX}${istYmd()}-${String(seq).padStart(4, '0')}`;
      const paidNow = b.payMethod === 'WALLET' || fee === 0;
      if (paidNow && fee > 0) await this.wallet.debit(trx, u.id, fee, 'ORDER_PAYMENT', number, 'डॉक्टर परामर्श');
      const [cid] = await trx('consultations').insert({
        consult_number: number,
        patient_id: u.id,
        doctor_id: b.doctorId,
        slot_id: slot.id,
        slot_date: dateOnly(slot.slot_date),
        start_time: slot.start_time,
        end_time: slot.end_time,
        patient_name: b.patientName,
        patient_age: b.patientAge,
        patient_gender: b.patientGender,
        problem_text: b.problem,
        consent_at: trx.fn.now(),
        consent_version: CONSENT_VERSION,
        fee: fromPaise(fee),
        commission_pct: pct.toFixed(2),
        doctor_share: fromPaise(share),
        pay_method: fee === 0 ? 'WALLET' : b.payMethod,
        amount_paid: paidNow ? fromPaise(fee) : '0.00',
        status: paidNow ? 'CONFIRMED' : 'PENDING_PAYMENT',
        paid_at: paidNow ? trx.fn.now() : null,
      });
      await trx('doctor_slots').where({ id: slot.id }).update({ status: paidNow ? 'BOOKED' : 'HELD', consultation_id: cid });
      return number;
    });
    const c = await this.row(no);
    if (c.status === 'CONFIRMED') await this.confirmedNotice(c);
    return this.patientView(c);
  }

  async pay(u: AuthUser, no: string, client: 'web' | 'app'): Promise<unknown> {
    await this.gate();
    const c = await this.own(u, no);
    if (c.status !== 'PENDING_PAYMENT') throw conflict('इस परामर्श का भुगतान हो चुका है या यह बंद है', undefined, 'This consultation is already paid or closed');
    const returnUrl = client === 'app' ? `${this.env.APP_URL}/pay/done?o=${encodeURIComponent(no)}` : `${this.env.APP_URL}/mera/consultations/${encodeURIComponent(no)}?check=1`;
    return { ...(await this.payments.externalSession({ ref: no, amount: String(c.fee), userId: u.id, returnUrl })), consultNumber: no };
  }

  async check(u: AuthUser, no: string): Promise<unknown> {
    const c = await this.own(u, no);
    if (c.status === 'PENDING_PAYMENT' || c.status === 'EXPIRED') await this.payments.externalReconcile(no).catch((e) => Log.warn('consult.reconcile_failed', { err: String(e) }));
    return this.patientView(await this.row(no));
  }

  /** Cashfree said paid. Paid in full while still waiting → confirmed. Anything else (late, short) → all of it back to the wallet. */
  private async captured(no: string, gatewayPaymentId: string | null, amountPaise: number | null): Promise<void> {
    const r = await this.db.transaction(async (trx) => {
      const c = (await trx('consultations').where({ consult_number: no }).forUpdate().first()) as Row | undefined;
      if (!c) return null;
      if (c.gateway_payment_id && c.gateway_payment_id === String(gatewayPaymentId)) return null; // the same payment twice (webhook + reconcile)
      if (!(await this.payments.firstSeen(trx, no, gatewayPaymentId, amountPaise))) return null;
      const got = amountPaise ?? 0;
      if (c.paid_at) {
        // C165 — already paid: the extra payment goes back whole; the consultation's own money is untouched
        if (!gatewayPaymentId || got <= 0) return null;
        await this.wallet.credit(trx, Number(c.patient_id), got, 'ORDER_REFUND', no, 'परामर्श: दोबारा आया पैसा वापस');
        return 'back';
      }
      const fee = toPaise(String(c.fee));
      if (c.status === 'PENDING_PAYMENT' && got >= fee) {
        await trx('consultations').where({ id: c.id }).update({ status: 'CONFIRMED', amount_paid: fromPaise(fee), gateway_payment_id: gatewayPaymentId, paid_at: trx.fn.now() });
        await trx('doctor_slots').where({ id: c.slot_id }).update({ status: 'BOOKED' });
        // the extra goes back now; the consultation holds exactly the fee, so a later cancel cannot return it twice (C165)
        if (got > fee) await this.wallet.credit(trx, Number(c.patient_id), got - fee, 'ORDER_REFUND', no, 'परामर्श: ज़्यादा आया पैसा वापस');
        return 'ok';
      }
      // late (expired / cancelled) or short: nothing is booked on it — the money goes back to the patient's wallet
      await trx('consultations').where({ id: c.id }).update({ amount_paid: fromPaise(got), gateway_payment_id: gatewayPaymentId, refunded_amount: fromPaise(got), paid_at: trx.fn.now(), ...(c.status === 'PENDING_PAYMENT' ? { status: 'CANCELLED', cancelled_at: trx.fn.now(), cancelled_by_role: 'SYSTEM', cancel_reason: 'कम भुगतान आया' } : {}) });
      if (c.status === 'PENDING_PAYMENT') await this.freeSlot(trx, c);
      await this.wallet.credit(trx, Number(c.patient_id), got, 'ORDER_REFUND', no, 'परामर्श का पैसा वापस');
      return 'back';
    });
    if (r === 'ok') await this.confirmedNotice(await this.row(no));
    if (r === 'back') {
      const c = await this.row(no);
      await this.notify.send({ userId: Number(c.patient_id), type: 'consult.refunded', title: 'परामर्श का पैसा वॉलेट में', body: `${no}: भुगतान देर से / कम आया — पूरा पैसा आपके वॉलेट में लौटा दिया गया`, linkUrl: `/mera/consultations/${no}`, channels: ['IN_APP', 'PUSH'] }).catch(() => undefined);
    }
  }

  async mine(u: AuthUser): Promise<unknown[]> {
    const rows = (await this.base().where('c.patient_id', u.id).orderBy('c.id', 'desc').limit(50)) as Row[];
    const out = [];
    for (const r of rows) out.push(await this.patientView(r));
    return out;
  }

  async one(u: AuthUser, no: string): Promise<unknown> {
    return this.patientView(await this.own(u, no));
  }

  async cancelByPatient(u: AuthUser, no: string, ip: string): Promise<unknown> {
    const hours = await this.settings.int('consult_cancel_hours', 2);
    await this.db.transaction(async (trx) => {
      const c = (await trx('consultations').where({ consult_number: no, patient_id: u.id }).forUpdate().first()) as Row | undefined;
      if (!c) throw notFound();
      if (c.status === 'PENDING_PAYMENT') {
        await trx('consultations').where({ id: c.id }).update({ status: 'CANCELLED', cancelled_at: trx.fn.now(), cancelled_by_role: 'CUSTOMER', cancel_reason: 'मरीज़ ने रद्द किया' });
        await this.freeSlot(trx, c);
        return;
      }
      if (c.status !== 'CONFIRMED') throw conflict('यह परामर्श अब रद्द नहीं हो सकता', undefined, 'This consultation can no longer be cancelled');
      if (at(c.slot_date, c.start_time) - Date.now() < hours * 3_600_000) throw hours > 0 ? rule(`परामर्श से ${hours} घंटे पहले तक ही रद्द कर सकते हैं — कस्टमर केयर से बात करें`, `You can cancel only up to ${hours} hours before — please talk to customer care`) : rule('परामर्श का समय हो चुका है — कस्टमर केयर से बात करें', 'The time has already come — please talk to customer care');
      await this.cancelPaid(trx, c, 'CUSTOMER', 'मरीज़ ने रद्द किया', u.id, ip, true);
    });
    const c = await this.row(no);
    await this.notify.send({ userId: Number(c.doctor_id), type: 'consult.cancelled', title: 'परामर्श रद्द', body: `${no} · ${sayWhen(dateOnly(c.slot_date), hhmm(c.start_time), 'hi')} — मरीज़ ने रद्द किया`, linkUrl: '/doctor-panel', channels: ['IN_APP', 'PUSH'] }).catch(() => undefined);
    return this.patientView(c);
  }

  // ── doctor ──
  async doctorList(u: AuthUser): Promise<unknown[]> {
    const rows = (await this.db('consultations')
      .where('doctor_id', u.id)
      .whereIn('status', ['CONFIRMED', 'COMPLETED', 'CANCELLED'])
      .where('slot_date', '>=', addDays(istDate(), -30))
      .orderByRaw("FIELD(status,'CONFIRMED','COMPLETED','CANCELLED'), slot_date, start_time")
      .limit(100)
      .select('consultations.*', this.db.raw('EXISTS (SELECT 1 FROM consult_prescriptions p WHERE p.consultation_id = consultations.id) AS has_rx'))) as Row[];
    // the doctor sees what he needs to consult — name, age, gender, the problem — never the patient's phone (C120)
    return rows.map((r) => ({
      number: String(r.consult_number),
      status: String(r.status),
      date: dateOnly(r.slot_date),
      start: hhmm(r.start_time),
      end: hhmm(r.end_time),
      patientName: String(r.patient_name),
      patientAge: Number(r.patient_age),
      patientGender: String(r.patient_gender),
      problem: String(r.problem_text),
      fee: String(r.fee),
      share: String(r.doctor_share),
      canFinish: r.status === 'CONFIRMED' && at(r.slot_date, r.start_time) <= Date.now(),
      hasRx: Number(r.has_rx) === 1,
    }));
  }

  async complete(u: AuthUser, no: string, ip: string): Promise<unknown[]> {
    const c = await this.db.transaction(async (trx) => {
      const c = (await trx('consultations').where({ consult_number: no, doctor_id: u.id }).forUpdate().first()) as Row | undefined;
      if (!c) throw notFound();
      if (c.status !== 'CONFIRMED') throw conflict('यह परामर्श पूरा नहीं किया जा सकता', { status: c.status }, 'This consultation cannot be finished');
      if (at(c.slot_date, c.start_time) > Date.now()) throw rule('परामर्श का समय अभी नहीं आया', 'The consultation time has not come yet');
      await trx('consultations').where({ id: c.id }).update({ status: 'COMPLETED', completed_at: trx.fn.now() });
      await this.wallet.credit(trx, u.id, toPaise(String(c.doctor_share)), 'RIDER_EARNING', no, 'परामर्श की कमाई');
      await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'consult.complete', entityType: 'consultation', entityId: Number(c.id), after: { share: String(c.doctor_share) }, ip }, trx);
      return c;
    });
    await this.notify.send({ userId: Number(c.patient_id), type: 'consult.completed', title: 'परामर्श पूरा हुआ', body: `${no} — डॉक्टर ने परामर्श पूरा किया`, linkUrl: `/mera/consultations/${no}`, channels: ['IN_APP', 'PUSH'] }).catch(() => undefined);
    return this.doctorList(u);
  }

  async cancelByDoctor(u: AuthUser, no: string, reason: string, ip: string): Promise<unknown[]> {
    await this.db.transaction(async (trx) => {
      const c = (await trx('consultations').where({ consult_number: no, doctor_id: u.id }).forUpdate().first()) as Row | undefined;
      if (!c) throw notFound();
      if (c.status !== 'CONFIRMED') throw conflict('यह परामर्श रद्द नहीं हो सकता', { status: c.status }, 'This consultation cannot be cancelled');
      await this.cancelPaid(trx, c, 'DOCTOR', reason, u.id, ip, false);
    });
    await this.afterProviderCancel(no, reason);
    return this.doctorList(u);
  }

  // ── admin ──
  async adminList(q: { status?: string; page: number }): Promise<{ items: unknown[]; total: number }> {
    const b = this.base().select(this.db.raw('EXISTS (SELECT 1 FROM consult_prescriptions p WHERE p.consultation_id = c.id) AS has_rx'));
    if (q.status) b.where('c.status', q.status);
    const [{ n }] = (await b.clone().clearSelect().count({ n: 'c.id' })) as { n: number }[];
    const rows = (await b.orderBy('c.id', 'desc').limit(50).offset((q.page - 1) * 50)) as Row[];
    // the problem text is health information: the admin list carries times, money and status only
    return {
      items: rows.map((r) => ({ number: String(r.consult_number), status: String(r.status), date: dateOnly(r.slot_date), start: hhmm(r.start_time), doctorName: String(r.doctor_name), patientName: String(r.patient_name), fee: String(r.fee), share: String(r.doctor_share), payMethod: String(r.pay_method), amountPaid: String(r.amount_paid), refunded: String(r.refunded_amount), cancelReason: (r.cancel_reason as string | null) ?? null, overdue: Boolean(r.overdue_alert_at) && r.status === 'CONFIRMED', hasRx: Number(r.has_rx) === 1 })),
      total: Number(n),
    };
  }

  async adminCancel(no: string, reason: string, actor: AuthUser, ip: string): Promise<void> {
    await this.db.transaction(async (trx) => {
      const c = (await trx('consultations').where({ consult_number: no }).forUpdate().first()) as Row | undefined;
      if (!c) throw notFound();
      if (c.status === 'PENDING_PAYMENT') {
        await trx('consultations').where({ id: c.id }).update({ status: 'CANCELLED', cancelled_at: trx.fn.now(), cancelled_by_role: actor.role, cancel_reason: reason });
        await this.freeSlot(trx, c);
        return;
      }
      if (c.status !== 'CONFIRMED') throw conflict('यह परामर्श रद्द नहीं हो सकता', { status: c.status }, 'This consultation cannot be cancelled');
      await this.cancelPaid(trx, c, actor.role, reason, actor.id, ip, false);
    });
    await this.afterProviderCancel(no, reason);
  }

  // ── v2 P9d-3: video call + prescription ──
  /** Is the video room open for this consultation now? From `consult_join_before_min` before to `consult_join_after_min` after. */
  private async window(c: Row): Promise<{ open: boolean; opensAt: number; closesAt: number }> {
    const [before, afterMin] = await Promise.all([this.settings.int('consult_join_before_min', 10), this.settings.int('consult_join_after_min', 30)]);
    const opensAt = at(c.slot_date, c.start_time) - before * 60_000;
    const closesAt = at(c.slot_date, c.end_time) + afterMin * 60_000;
    const now = Date.now();
    return { open: c.status === 'CONFIRMED' && now >= opensAt && now <= closesAt, opensAt, closesAt };
  }

  /** The patient or the doctor of this consultation (anyone else: 404). */
  private async party(u: AuthUser, no: string): Promise<{ c: Row; side: 'PATIENT' | 'DOCTOR' }> {
    const c = await this.row(no);
    if (Number(c.patient_id) === u.id) return { c, side: 'PATIENT' };
    if (Number(c.doctor_id) === u.id && u.role === 'DOCTOR') return { c, side: 'DOCTOR' };
    throw notFound();
  }

  /** Start the video call: only the two of them, only inside the window, only when the other one is online. */
  async call(u: AuthUser, no: string, device: string | null = null): Promise<unknown> {
    await this.gate();
    const { c, side } = await this.party(u, no);
    const w = await this.window(c);
    if (!w.open) {
      if (c.status !== 'CONFIRMED') throw rule('यह परामर्श अब खुला नहीं है', 'This consultation is no longer open');
      const when = new Date(w.opensAt + 5.5 * 3_600_000).toISOString().slice(11, 16);
      throw rule(Date.now() < w.opensAt ? `वीडियो कॉल ${when} बजे से शुरू हो सकती है` : 'परामर्श का समय निकल गया — कस्टमर केयर से बात करें', Date.now() < w.opensAt ? `The video call can start from ${when}` : 'The consultation time is over — talk to customer care');
    }
    const otherId = side === 'PATIENT' ? Number(c.doctor_id) : Number(c.patient_id);
    if (!(await this.presence.isOnline(otherId))) throw conflict(side === 'PATIENT' ? 'डॉक्टर अभी ऐप पर नहीं हैं — थोड़ी देर में फिर कोशिश करें' : 'मरीज़ अभी ऐप पर नहीं हैं — थोड़ी देर में फिर कोशिश करें', { reason: 'OFFLINE' }, 'The other side is not online yet — try again in a minute');
    await this.db.raw("INSERT IGNORE INTO conversations (kind, ukey, user_id, partner_id, consultation_id) VALUES ('CONSULT', ?, ?, ?, ?)", [`C:${String(c.id)}`, Number(c.patient_id), Number(c.doctor_id), Number(c.id)]);
    const conv = (await this.db('conversations').where({ ukey: `C:${String(c.id)}` }).first()) as ConvRow;
    const conv2: ConvRow = { ...conv, partner_id: Number(conv.partner_id) };
    const doctorName = String(c.doctor_name);
    const patientName = String(c.patient_name);
    return this.calls.startConsult(conv2, u, side === 'PATIENT' ? patientName : doctorName, side === 'PATIENT' ? doctorName : patientName, device);
  }

  /** Room state for the screen: can the call button be pressed, and from when. */
  async room(u: AuthUser, no: string): Promise<unknown> {
    const { c } = await this.party(u, no);
    const w = await this.window(c);
    return { open: w.open, opensAt: new Date(w.opensAt).toISOString(), closesAt: new Date(w.closesAt).toISOString(), status: String(c.status) };
  }

  /**
   * The doctor writes (or corrects, for `rx_edit_hours` after the consultation) the prescription. Only after the time has
   * come; the doctor confirms no restricted drug (Schedule X / NDPS — not allowed on teleconsultation, TPG 2020).
   */
  async writeRx(u: AuthUser, no: string, b: RxInput, ip: string): Promise<unknown> {
    const { c, side } = await this.party(u, no);
    if (side !== 'DOCTOR') throw notFound();
    if (!['CONFIRMED', 'COMPLETED'].includes(String(c.status)) || at(c.slot_date, c.start_time) > Date.now()) throw rule('पर्ची परामर्श के समय के बाद ही लिखी जा सकती है', 'A prescription can be written only after the consultation time');
    const hours = await this.settings.int('rx_edit_hours', 24);
    if (c.status === 'COMPLETED' && c.completed_at && Date.now() - new Date(String(c.completed_at)).getTime() > hours * 3_600_000) throw rule(`पर्ची ${hours} घंटे बाद नहीं बदल सकती`, `A prescription cannot be changed after ${hours} hours`);
    const phone = /(?:\+?91[\s-]*)?[6-9](?:[\s-]*\d){9}/;
    if ([b.diagnosis, b.advice ?? '', b.investigations ?? '', ...b.medicines.map((m) => `${m.name} ${m.note ?? ''}`)].some((x) => phone.test(x))) throw rule('पर्ची में मोबाइल नंबर न लिखें', 'No phone numbers in a prescription');
    const d = (await this.db('doctor_profiles').where({ user_id: u.id }).first('display_name', 'qualification', 'reg_no', 'council')) as Row;
    const row = {
      diagnosis: b.diagnosis,
      medicines_json: JSON.stringify(b.medicines),
      investigations: b.investigations || null,
      advice: b.advice || null,
      follow_up_days: b.followUpDays ?? null,
      doctor_name: d.display_name,
      doctor_qualification: d.qualification,
      doctor_reg_no: d.reg_no,
      doctor_council: d.council,
      restricted_checked: 1,
    };
    let first = false;
    await this.db.transaction(async (trx) => {
      const had = (await trx('consult_prescriptions').where({ consultation_id: c.id }).forUpdate().first('id', 'version')) as Row | undefined;
      if (had) await trx('consult_prescriptions').where({ id: had.id }).update({ ...row, version: Number(had.version) + 1 });
      else {
        first = true;
        await trx('consult_prescriptions').insert({ ...row, consultation_id: c.id, doctor_id: u.id, patient_id: c.patient_id });
      }
      // the audit keeps who and when — not the medicines (health data stays in one place)
      await this.audit.log({ actorId: u.id, actorRole: u.role, action: first ? 'rx.write' : 'rx.change', entityType: 'consultation', entityId: Number(c.id), after: { medicines: b.medicines.length }, ip }, trx);
    });
    if (first) await this.notify.send({ userId: Number(c.patient_id), type: 'consult.rx', title: 'डॉक्टर की पर्ची तैयार', body: `${no} — पर्ची देखने के लिए खोलें`, linkUrl: `/mera/consultations/${no}`, channels: ['IN_APP', 'PUSH'] }).catch(() => undefined);
    return this.readRx(u, no);
  }

  /** The prescription — to its patient and its doctor only (admin: no). */
  async readRx(u: AuthUser, no: string): Promise<unknown> {
    const { c } = await this.party(u, no);
    const r = (await this.db('consult_prescriptions').where({ consultation_id: c.id }).first()) as Row | undefined;
    if (!r) return null;
    return {
      consultNumber: no,
      date: dateOnly(c.slot_date),
      patientName: String(c.patient_name),
      patientAge: Number(c.patient_age),
      patientGender: String(c.patient_gender),
      diagnosis: String(r.diagnosis),
      medicines: JSON.parse(String(r.medicines_json)) as RxMedicine[],
      investigations: (r.investigations as string | null) ?? null,
      advice: (r.advice as string | null) ?? null,
      followUpDays: r.follow_up_days === null ? null : Number(r.follow_up_days),
      doctor: { name: String(r.doctor_name), qualification: String(r.doctor_qualification), regNo: String(r.doctor_reg_no), council: String(r.doctor_council) },
      version: Number(r.version),
      updatedAt: r.updated_at,
    };
  }

  // ── shared ──
  /** Cancel a paid consultation: the whole fee back to the patient's wallet; the slot reopens only when the patient cancelled. */
  private async cancelPaid(trx: Knex.Transaction, c: Row, role: string, reason: string, actorId: number, ip: string, reopen: boolean): Promise<void> {
    const paid = toPaise(String(c.amount_paid)) - toPaise(String(c.refunded_amount));
    await trx('consultations').where({ id: c.id }).update({ status: 'CANCELLED', cancelled_at: trx.fn.now(), cancelled_by_role: role, cancel_reason: reason, refunded_amount: c.amount_paid });
    if (paid > 0) await this.wallet.credit(trx, Number(c.patient_id), paid, 'ORDER_REFUND', String(c.consult_number), 'परामर्श रद्द — पूरा पैसा वापस', actorId);
    await trx('doctor_slots').where({ id: c.slot_id }).update(reopen ? { status: 'OPEN', consultation_id: null } : { status: 'CANCELLED' });
    await this.audit.log({ actorId, actorRole: role as never, action: 'consult.cancel', entityType: 'consultation', entityId: Number(c.id), after: { refunded: fromPaise(paid) }, reason, ip }, trx);
  }

  private async afterProviderCancel(no: string, reason: string): Promise<void> {
    const c = await this.row(no);
    await this.notify.send({ userId: Number(c.patient_id), type: 'consult.cancelled', title: 'परामर्श रद्द — पैसा वॉलेट में', body: `${no}: ${reason} — पूरा पैसा आपके वॉलेट में लौटा दिया गया`, linkUrl: `/mera/consultations/${no}`, channels: ['IN_APP', 'PUSH'] }).catch(() => undefined);
    await this.notify.send({ userId: Number(c.doctor_id), type: 'consult.cancelled', title: 'परामर्श रद्द', body: `${no} · ${sayWhen(dateOnly(c.slot_date), hhmm(c.start_time), 'hi')}`, linkUrl: '/doctor-panel', channels: ['IN_APP'] }).catch(() => undefined);
  }

  private async freeSlot(trx: Knex.Transaction, c: Row): Promise<void> {
    await trx('doctor_slots').where({ id: c.slot_id, consultation_id: c.id }).whereIn('status', ['HELD', 'BOOKED']).update({ status: 'OPEN', consultation_id: null });
  }

  private async confirmedNotice(c: Row): Promise<void> {
    const when = `${sayWhen(dateOnly(c.slot_date), hhmm(c.start_time), 'hi')}`;
    // no problem text and no medicine in a notification — it shows on the lock screen
    await this.notify.send({ userId: Number(c.doctor_id), type: 'consult.new', title: '🩺 नया परामर्श', body: `${String(c.consult_number)} · ${when}`, linkUrl: '/doctor-panel', channels: ['IN_APP', 'PUSH'], dedupeKey: `consult:new:${String(c.consult_number)}` }).catch(() => undefined);
    await this.notify.send({ userId: Number(c.patient_id), type: 'consult.confirmed', title: 'परामर्श पक्का ✓', body: `${String(c.consult_number)} · ${when}`, linkUrl: `/mera/consultations/${String(c.consult_number)}`, channels: ['IN_APP', 'PUSH'], dedupeKey: `consult:ok:${String(c.consult_number)}` }).catch(() => undefined);
  }

  /** Every minute: unpaid holds expire (slot reopens); a consultation still open hours after its slot alerts the admin once. */
  async sweep(): Promise<number> {
    let n = 0;
    const payMin = await this.settings.int('consult_pay_minutes', 15);
    const stale = (await this.db('consultations').where({ status: 'PENDING_PAYMENT' }).where('created_at', '<', this.db.raw('NOW() - INTERVAL ? MINUTE', [payMin])).limit(200).select('id')) as { id: number }[];
    for (const s of stale) {
      await this.db.transaction(async (trx) => {
        const c = (await trx('consultations').where({ id: s.id }).forUpdate().first()) as Row | undefined;
        if (!c || c.status !== 'PENDING_PAYMENT') return;
        await trx('consultations').where({ id: c.id }).update({ status: 'EXPIRED' });
        await this.freeSlot(trx, c);
        n++;
      });
    }
    const hours = await this.settings.int('consult_overdue_hours', 2);
    const open = (await this.db('consultations').where({ status: 'CONFIRMED' }).whereNull('overdue_alert_at').where('slot_date', '<=', istDate()).limit(200).select('id', 'consult_number', 'slot_date', 'end_time')) as Row[];
    for (const c of open) {
      if (at(c.slot_date, c.end_time) + hours * 3_600_000 > Date.now()) continue;
      const done = await this.db('consultations').where({ id: c.id, status: 'CONFIRMED' }).whereNull('overdue_alert_at').update({ overdue_alert_at: this.db.fn.now() });
      if (!done) continue;
      n++;
      await this.notify.sendToPermission('doctors.verify', { type: 'consult.overdue', title: '⚠️ परामर्श पूरा नहीं हुआ', body: `${String(c.consult_number)} — स्लॉट के ${hours} घंटे बाद भी खुला: डॉक्टर से पूछें, या रद्द करके पैसा लौटाएँ`, linkUrl: '/admin/consultations', channels: ['IN_APP', 'PUSH'], dedupeKey: `consult:overdue:${String(c.consult_number)}` }).catch(() => undefined);
    }
    return n;
  }

  private base(): Knex.QueryBuilder {
    return this.db('consultations as c').join('doctor_profiles as d', 'd.user_id', 'c.doctor_id').select('c.*', 'd.display_name as doctor_name', 'd.qualification as doctor_qualification', 'd.speciality as doctor_speciality', 'd.reg_no as doctor_reg_no', 'd.council as doctor_council');
  }

  private async row(no: string): Promise<Row> {
    const r = (await this.base().where('c.consult_number', no).first()) as Row | undefined;
    if (!r) throw notFound();
    return r;
  }

  private async own(u: AuthUser, no: string): Promise<Row> {
    const r = (await this.base().where({ 'c.consult_number': no, 'c.patient_id': u.id }).first()) as Row | undefined;
    if (!r) throw notFound();
    return r;
  }

  private async patientView(r: Row): Promise<unknown> {
    const hours = await this.settings.int('consult_cancel_hours', 2);
    const startAt = at(r.slot_date, r.start_time);
    return {
      number: String(r.consult_number),
      status: String(r.status),
      date: dateOnly(r.slot_date),
      start: hhmm(r.start_time),
      end: hhmm(r.end_time),
      doctor: { id: Number(r.doctor_id), name: String(r.doctor_name), qualification: String(r.doctor_qualification), speciality: String(r.doctor_speciality), regNo: String(r.doctor_reg_no), council: String(r.doctor_council) },
      patientName: String(r.patient_name),
      patientAge: Number(r.patient_age),
      patientGender: String(r.patient_gender),
      problem: String(r.problem_text),
      fee: String(r.fee),
      payMethod: String(r.pay_method),
      amountPaid: String(r.amount_paid),
      refunded: String(r.refunded_amount),
      cancelReason: (r.cancel_reason as string | null) ?? null,
      canPay: r.status === 'PENDING_PAYMENT',
      canCancel: r.status === 'PENDING_PAYMENT' || (r.status === 'CONFIRMED' && startAt - Date.now() >= hours * 3_600_000),
      cancelHours: hours,
      hasRx: Boolean(await this.db('consult_prescriptions').where({ consultation_id: r.id }).first('id')),
    };
  }
}
