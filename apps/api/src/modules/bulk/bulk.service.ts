import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type { Knex } from 'knex';
import type { BulkAdminView, BulkItemView, BulkListRow, BulkRefund, BulkStatus, BulkView } from '@fb/shared-types';
import { KNEX } from '../../database/knex.provider';
import { ENV, type Env } from '../../config/config.module';
import { AppError, conflict, notFound } from '../../common/errors';
import { Log } from '../../common/logger';
import type { AuthUser } from '../../common/types';
import { fromPaise, toPaise } from '../../common/utils/money';
import { dateOnly, istDate, istYmd } from '../../common/utils/time';
import { advanceOf, estimate, linePaise, payRef, quoteTotal, readPayRef, type BulkPart } from '../../domain/bulk';
import { AuditService } from '../audit/audit.service';
import { CatalogService } from '../catalog/catalog.service';
import { packUnit } from '../catalog/product-mapper';
import { EscalationsService } from '../escalations/escalations.service';
import { CronService } from '../jobs/cron.service';
import { QueueService } from '../jobs/queue.service';
import { NotificationService } from '../notifications/notification.service';
import { PaymentsService } from '../payments/payments.service';
import { SettingsService } from '../settings/settings.service';
import { WalletService } from '../wallet/wallet.service';

type Row = Record<string, unknown>;
export const BULK_PREFIX = 'BK-';
const MAX_OPEN = 3;
const REFUND_JOB = 'bulk.refund';
const REFUND_TRIES = 5;
type Back = { method: BulkRefund['method']; amount: number }[];
export interface BulkInput {
  occasion: 'WEDDING' | 'PUJA' | 'PARTY' | 'OTHER';
  needDate: string;
  people?: number;
  addressId: number;
  note?: string;
  items: { productId: number; variantId?: number | null; quantity: number }[];
  /** not in our shop: his own words */
  others: { name: string; quantity: number }[];
}
export interface BulkQuoteInput {
  lines: { name: string; pack?: string; quantity: number; price: string }[];
  deliveryFee: string;
  discount: string;
  /** asked for first; empty = the panel's percent */
  advance?: string;
  deliveryDate: string;
  deliveryTime?: string;
  note?: string;
}

const addDays = (ymd: string, n: number): string => new Date(Date.parse(`${ymd}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const rule = (hi: string, en: string, field?: string): AppError => new AppError('BUSINESS_RULE', { reason: hi, reasonEn: en }, field ? { field } : undefined);
const iso = (v: unknown): string | null => (v ? new Date(v as string).toISOString() : null);
/** Plain text: no tags, no control characters, one space at a time. */
const clean = (s: string | undefined): string | null =>
  [...(s ?? '')].map((ch) => (ch.charCodeAt(0) < 32 || ch.charCodeAt(0) === 127 ? ' ' : ch)).join('').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim() || null;

/**
 * v2 P11d (C169, A47) — a wedding / puja order. NEW → CONTACTED → QUOTED → PAID → DONE; CANCELLED from any open state.
 * The customer's list is kept as he sent it; every price list staff send is a new version, and he always pays one exact
 * version (wallet, online, or cash/bank taken down by staff): the advance first (P11f, C171: status PAID), all the rest at delivery —
 * "Delivered" is not possible while anything is due. It never enters the rider pool and never touches the
 * shop's stock: such goods are bought for the day. Money goes back the way it came (C174, owner 24 Dec): `bulk_refunds`.
 */
@Injectable()
export class BulkService implements OnModuleInit {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    @Inject(ENV) private readonly env: Env,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly notify: NotificationService,
    private readonly payments: PaymentsService,
    private readonly wallet: WalletService,
    private readonly catalog: CatalogService,
    private readonly escalations: EscalationsService,
    private readonly cron: CronService,
    private readonly queue: QueueService,
  ) {}

  onModuleInit(): void {
    this.payments.registerExternal(BULK_PREFIX, (ref, id, amt) => this.captured(ref, id, amt));
    this.queue.register(REFUND_JOB, (p) => this.sendRefund(Number(p.refundId)));
    this.cron.register({ name: 'bulk:sweep', schedule: { everyMinutes: 5 }, run: async () => `${await this.sweep()} alerts` });
  }

  private async gate(): Promise<void> {
    if (!(await this.settings.feature('bulk_order'))) throw notFound();
  }

  // ── customer ──
  async create(u: AuthUser, b: BulkInput): Promise<BulkView> {
    await this.gate();
    const today = istDate();
    const min = await this.settings.int('bulk_min_days', 1);
    if (b.needDate < addDays(today, min) || b.needDate > addDays(today, 365)) throw rule(min > 0 ? `बड़े ऑर्डर के लिए कम से कम ${min} दिन चाहिए — आगे की तारीख चुनें` : 'सही तारीख चुनें', min > 0 ? `A big order needs at least ${min} day(s) — pick a later date` : 'Pick a valid date', 'needDate');
    const a = (await this.db('addresses as a').leftJoin('villages as v', 'v.id', 'a.village_id').where({ 'a.id': b.addressId, 'a.user_id': u.id }).whereNull('a.deleted_at').first('a.*', 'v.name as v_name', 'v.name_hi as v_name_hi')) as Row | undefined;
    if (!a) throw notFound();
    const lines = await this.priced(b);
    const no = await this.db.transaction(async (trx) => {
      await trx('users').where({ id: u.id }).forUpdate().first('id'); // two taps at once cannot both pass the count below
      const [{ n }] = (await trx('bulk_requests').where({ customer_id: u.id }).whereIn('status', ['NEW', 'CONTACTED', 'QUOTED']).count({ n: '*' })) as { n: number }[];
      if (Number(n) >= MAX_OPEN) throw rule('आपके 3 बड़े ऑर्डर पहले से चल रहे हैं — पहले उन पर बात कर लें', 'You already have 3 big orders open — settle those first');
      await trx.raw('INSERT INTO bulk_number_seq (day, n) VALUES (?, LAST_INSERT_ID(1)) ON DUPLICATE KEY UPDATE n = LAST_INSERT_ID(n + 1)', [today]);
      const seq = Number(((await trx.raw('SELECT LAST_INSERT_ID() AS n')) as [{ n: number }[]])[0][0]!.n);
      const number = `${BULK_PREFIX}${istYmd()}-${String(seq).padStart(4, '0')}`;
      const [id] = await trx('bulk_requests').insert({
        bulk_number: number,
        customer_id: u.id,
        occasion: b.occasion,
        need_date: b.needDate,
        people: b.people ?? null,
        note: clean(b.note),
        ship_name: a.receiver_name,
        ship_phone: a.phone,
        ship_village: a.v_name_hi ?? a.v_name ?? a.area_text ?? null,
        ship_line1: a.line1,
        ship_landmark: a.landmark ?? null,
        ship_lat: a.latitude ?? null,
        ship_lng: a.longitude ?? null,
        est_total: fromPaise(estimate(lines)),
      });
      await trx('bulk_request_items').insert(lines.map((l) => ({ request_id: id, quote_version: 0, product_id: l.productId, variant_id: l.variantId, name: l.name, pack: l.pack, quantity: l.quantity, price: l.price, line_total: lineTotal(l) })));
      return number;
    });
    await this.notify
      .sendToPermission('bulk.manage', { type: 'bulk.new', title: 'नया बड़ा ऑर्डर', body: `${no} · ${b.needDate} के लिए · ${lines.length} सामान`, linkUrl: `/admin/bulk?no=${no}`, channels: ['IN_APP', 'PUSH'], dedupeKey: `bulk:new:${no}` })
      .catch((e) => Log.warn('bulk.notify_failed', { err: String(e) }));
    return this.view(await this.row(no));
  }

  /** Names, packs and prices from our own catalogue; the client sends only ids and counts. */
  private async priced(b: BulkInput): Promise<{ productId: number | null; variantId: number | null; name: string; pack: string | null; quantity: number; price: string | null }[]> {
    const ids = [...new Set(b.items.map((i) => i.productId))];
    const cards = new Map(ids.length ? (await this.catalog.listProducts({ ids, includeOutOfStock: true }, 1, ids.length)).items.map((c) => [c.id, c]) : []);
    const vIds = b.items.flatMap((i) => (i.variantId ? [i.variantId] : []));
    const variants = new Map(vIds.length ? ((await this.db('product_variants').whereIn('id', vIds).where({ is_active: 1 }).select('id', 'product_id', 'unit', 'unit_value', 'label_hi', 'label_en', 'price')) as Row[]).map((v) => [Number(v.id), v]) : []);
    // prescription medicine is never sold by a list, at any quantity (C167)
    const rx = new Set(ids.length ? ((await this.db('products').whereIn('id', ids).where((q) => void q.where('prescription_required', 1).orWhere('buy_enabled', 0)).select('id')) as { id: number }[]).map((r) => Number(r.id)) : []);
    const goods = b.items.map((i) => {
      const c = cards.get(i.productId);
      const v = i.variantId ? variants.get(i.variantId) : undefined;
      if (!c || c.itemType === 'SERVICE' || rx.has(i.productId) || (i.variantId && (!v || Number(v.product_id) !== i.productId))) throw rule('इस लिस्ट का एक सामान अब नहीं मिल रहा — लिस्ट दोबारा देखें', 'One item of this list is no longer available — please check the list again', 'items');
      return { productId: i.productId, variantId: i.variantId ?? null, name: c.nameHi ?? c.name, pack: v ? packUnit({ unit: String(v.unit), unit_value: String(v.unit_value), label: (v.label_hi || v.label_en) as string | null }) : c.unit, quantity: i.quantity, price: String(v?.price ?? c.price) };
    });
    const others = b.others.flatMap((o) => {
      const name = clean(o.name);
      return name ? [{ productId: null, variantId: null, name, pack: null, quantity: o.quantity, price: null }] : [];
    });
    const all = [...goods, ...others];
    if (!all.length) throw rule('लिस्ट खाली है', 'The list is empty', 'items');
    if (estimate(all) > 9_999_999_900) throw rule('मात्रा बहुत ज़्यादा है — कस्टमर केयर से बात करें', 'The quantity is too large — please talk to customer care', 'items');
    return all;
  }

  async mine(u: AuthUser): Promise<BulkListRow[]> {
    const rows = (await this.db('bulk_requests').where({ customer_id: u.id }).orderBy('id', 'desc').limit(50)) as Row[];
    return rows.map(listRow);
  }

  async one(u: AuthUser, no: string): Promise<BulkView> {
    return this.view(await this.own(u, no));
  }

  /**
   * He agrees to one exact price list: `version` is the one on his screen. `part` says what he is paying, so a second tap on
   * "advance" can never take the rest. Paying the rest works even after the feature is switched off: his goods are on the way.
   */
  async pay(u: AuthUser, no: string, b: { method: 'WALLET' | 'ONLINE'; version: number; part: BulkPart }, client: 'web' | 'app'): Promise<unknown> {
    if (b.part === 'ADVANCE') await this.gate();
    if (b.method === 'ONLINE') {
      const amount = fromPaise(this.payable(await this.own(u, no), b.version, b.part));
      const returnUrl = client === 'app' ? `${this.env.APP_URL}/pay/done?o=${encodeURIComponent(no)}` : `${this.env.APP_URL}/mera/bada-order/${encodeURIComponent(no)}?check=1`;
      return this.payments.externalSession({ ref: payRef(no, b.version, b.part), amount, userId: u.id, returnUrl });
    }
    await this.db.transaction(async (trx) => {
      const r = (await trx('bulk_requests').where({ bulk_number: no, customer_id: u.id }).forUpdate().first()) as Row | undefined;
      if (!r) throw notFound();
      const amount = this.payable(r, b.version, b.part);
      await this.wallet.debit(trx, u.id, amount, 'ORDER_PAYMENT', no, b.part === 'ADVANCE' ? 'बड़ा ऑर्डर' : 'बड़ा ऑर्डर: बाकी पैसा');
      await this.settle(trx, r, b.part, amount, 'WALLET');
    });
    await this.paidNotice(no, b.part);
    return this.view(await this.row(no));
  }

  /** What this part costs right now, or why it cannot be paid. */
  private payable(r: Row, version: number, part: BulkPart): number {
    if (part === 'BALANCE') {
      const due = duePaise(r);
      if (r.status === 'DONE' || (r.status === 'PAID' && due <= 0)) throw conflict('इसका पूरा भुगतान हो चुका है', undefined, 'This is already paid in full');
      if (r.status !== 'PAID') throw conflict('पहले एडवांस दें', undefined, 'The advance comes first');
      if (Number(r.quote_version) !== version) throw conflict('दाम बदल गया है — पेज दोबारा खोलें', { reason: 'NEW_QUOTE' }, 'The price has changed — reload the page');
      return due;
    }
    if (r.status === 'PAID' || r.status === 'DONE') throw conflict('इसका भुगतान हो चुका है', undefined, 'This is already paid');
    if (r.status !== 'QUOTED') throw conflict('अभी पक्का दाम नहीं आया है', undefined, 'There is no final price yet');
    if (Number(r.quote_version) !== version) throw conflict('दाम बदल गया है — नया दाम देखकर दोबारा भुगतान करें', { reason: 'NEW_QUOTE' }, 'The price has changed — check the new one and pay again');
    if (r.valid_until && new Date(String(r.valid_until)).getTime() < Date.now()) throw rule('इस दाम की तारीख निकल गई — कस्टमर केयर से नया दाम लें', 'This price has expired — ask customer care for a new one');
    return advancePaise(r);
  }

  private async settle(trx: Knex.Transaction, r: Row, part: BulkPart, amount: number, method: 'WALLET' | 'ONLINE' | 'MANUAL', ref: { reference?: string | null; gatewayId?: string | null } = {}): Promise<void> {
    await trx('bulk_requests')
      .where({ id: r.id })
      .update(
        part === 'ADVANCE'
          ? { status: 'PAID', pay_method: method, pay_reference: ref.reference ?? null, gateway_payment_id: ref.gatewayId ?? null, amount_paid: fromPaise(amount), paid_at: trx.fn.now() }
          : { balance_method: method, balance_reference: ref.reference ?? null, balance_gateway_id: ref.gatewayId ?? null, amount_paid: fromPaise(toPaise(String(r.amount_paid)) + amount), balance_paid_at: trx.fn.now() },
      );
  }

  async check(u: AuthUser, no: string): Promise<BulkView> {
    const r = await this.own(u, no);
    const v = Number(r.quote_version);
    const part = r.status === 'QUOTED' ? 'ADVANCE' : r.status === 'PAID' && duePaise(r) > 0 ? 'BALANCE' : null;
    if (part && v > 0) await this.payments.externalReconcile(payRef(no, v, part)).catch((e) => Log.warn('bulk.reconcile_failed', { err: String(e) }));
    return this.view(await this.row(no));
  }

  /**
   * Cashfree said paid. The exact part of the price list that is on the table → settled (anything above goes back). An old
   * price list, a cancelled request, a second payment or too little → all of it goes back to his account and nothing else moves.
   */
  private async captured(ref: string, gatewayPaymentId: string | null, amountPaise: number | null): Promise<void> {
    const p = readPayRef(ref);
    if (!p) return;
    const got = amountPaise ?? 0;
    const r = await this.db.transaction(async (trx) => {
      const r = (await trx('bulk_requests').where({ bulk_number: p.no }).forUpdate().first()) as Row | undefined;
      if (!r || got <= 0) return null;
      // without the gateway's id there is no way to tell a repeat from a second payment: only the first can count
      if (!gatewayPaymentId && (p.part === 'ADVANCE' ? r.paid_at : r.balance_paid_at)) return null;
      if (!(await this.payments.firstSeen(trx, ref, gatewayPaymentId, amountPaise))) return null;
      const want = p.part === 'ADVANCE' ? (r.status === 'QUOTED' ? advancePaise(r) : 0) : r.status === 'PAID' ? duePaise(r) : 0;
      if (want > 0 && Number(r.quote_version) === p.version && got >= want) {
        await this.settle(trx, r, p.part, want, 'ONLINE', { gatewayId: gatewayPaymentId });
        if (got > want) await this.strayBack(trx, r, got - want, ref, gatewayPaymentId, 'ज़्यादा आया पैसा');
        return 'ok';
      }
      await this.strayBack(trx, r, got, ref, gatewayPaymentId, 'इस ऑर्डर में नहीं लगा');
      return Number(r.customer_id);
    });
    if (r === 'ok') await this.paidNotice(p.no, p.part);
    else if (r) await this.tell(r, p.no, 'bulk.refunded', 'पैसा वापस भेजा जा रहा है', `${p.no}: ₹${fromPaise(got)} इस ऑर्डर में नहीं लगे (दाम बदल गया, या पैसा पहले आ चुका) — पूरा पैसा ${gatewayPaymentId ? BACK_HI.ONLINE : BACK_HI.WALLET}`);
  }

  // ── money back (C174) ──
  /** An online payment that settled nothing: the same way back. Without the gateway's id there is no way back → wallet. */
  private async strayBack(trx: Knex.Transaction, r: Row, amount: number, ref: string, gatewayPaymentId: string | null, why: string): Promise<void> {
    if (gatewayPaymentId) await this.queueRefund(trx, r, { part: null, method: 'ONLINE', amount, gatewayRef: ref, gatewayPaymentId, reason: why });
    else await this.queueRefund(trx, r, { part: null, method: 'WALLET', amount, reason: why });
  }

  /** `amount` of what he paid goes back the way it came: the last money first, each part to its own source. */
  private async giveBack(trx: Knex.Transaction, r: Row, amount: number, reason: string, actorId: number): Promise<Back> {
    const paid = toPaise(String(r.amount_paid));
    const advance = r.balance_paid_at ? Math.min(paid, advancePaise(r)) : paid;
    const done = (await trx('bulk_refunds').where({ request_id: r.id }).whereNotNull('part').select('part', 'amount')) as Row[];
    const back = (part: BulkPart): number => done.filter((x) => x.part === part).reduce((n, x) => n + toPaise(String(x.amount)), 0);
    // given back before this table existed (always to the wallet)
    let old = toPaise(String(r.refunded_amount)) - back('ADVANCE') - back('BALANCE');
    const no = String(r.bulk_number);
    const v = Number(r.quote_version);
    const out: Back = [];
    for (const [part, had, method, id] of [
      ['BALANCE', paid - advance, r.balance_method, r.balance_gateway_id],
      ['ADVANCE', advance, r.pay_method, r.gateway_payment_id],
    ] as [BulkPart, number, BulkRefund['method'], string | null][]) {
      const free = had - back(part);
      const take0 = Math.min(old, free);
      old -= take0;
      const take = Math.min(amount, free - take0);
      if (take <= 0) continue;
      amount -= take;
      // online without the gateway's id cannot go back by itself: a person sends it
      const how = method === 'ONLINE' && !id ? 'MANUAL' : method;
      await this.queueRefund(trx, r, { part, method: how, amount: take, gatewayRef: how === 'ONLINE' ? payRef(no, v, part) : null, gatewayPaymentId: how === 'ONLINE' ? id : null, reason, actorId });
      out.push({ method: how, amount: take });
    }
    if (amount !== 0) throw new Error(`bulk refund does not add up: ${no}`); // never say "returned" about money that has no source
    return out;
  }

  private async queueRefund(trx: Knex.Transaction, r: Row, x: { part: BulkPart | null; method: BulkRefund['method']; amount: number; gatewayRef?: string | null; gatewayPaymentId?: string | null; reason: string; actorId?: number }): Promise<void> {
    const wallet = x.method === 'WALLET';
    const [id] = await trx('bulk_refunds').insert({ request_id: r.id, part: x.part, method: x.method, amount: fromPaise(x.amount), status: wallet ? 'SENT' : 'PENDING', gateway_ref: x.gatewayRef ?? null, gateway_payment_id: x.gatewayPaymentId ?? null, reason: clean(x.reason), created_by: x.actorId ?? null, sent_at: wallet ? trx.fn.now() : null });
    if (wallet) await this.wallet.credit(trx, Number(r.customer_id), x.amount, 'ORDER_REFUND', String(r.bulk_number), 'बड़ा ऑर्डर: पैसा वापस', x.actorId);
    else if (x.method === 'ONLINE') await this.queue.push(REFUND_JOB, { refundId: id }, { trx, priority: 2, maxAttempts: REFUND_TRIES });
  }

  /** After the transaction: start the online ones now, and tell the people who must send the rest by hand. */
  private async afterBack(no: string, back: Back): Promise<void> {
    if (back.some((x) => x.method === 'ONLINE')) this.queue.drainSoon();
    const hand = back.filter((x) => x.method === 'MANUAL').reduce((n, x) => n + x.amount, 0);
    if (hand > 0) await this.refundAlert(no, 'hand', '⚠️ बड़े ऑर्डर का पैसा लौटाना है', `${no}: ₹${fromPaise(hand)} ग्राहक को बैंक/UPI से भेजें, फिर ऑर्डर में नंबर (UTR) लिखें`);
  }
  private async refundAlert(no: string, key: string, title: string, body: string): Promise<void> {
    await this.notify.sendToPermission('payments.refund', { type: 'bulk.refund_due', title, body, linkUrl: `/admin/bulk?no=${no}`, channels: ['IN_APP', 'PUSH'], dedupeKey: `bulk:refund:${key}:${no}:${istDate()}` }).catch((e) => Log.warn('bulk.notify_failed', { err: String(e) }));
  }

  /** Job: one online refund. The row's id is the gateway's key, so a repeat after a lost answer cannot pay twice. */
  private async sendRefund(id: number): Promise<void> {
    const x = (await this.db('bulk_refunds').where({ id }).first()) as Row | undefined;
    if (!x || x.method !== 'ONLINE' || x.status !== 'PENDING') return;
    try {
      const ref = await this.payments.externalRefund(String(x.gateway_ref), String(x.gateway_payment_id), toPaise(String(x.amount)), `b${id}`);
      await this.db('bulk_refunds').where({ id, status: 'PENDING' }).update({ status: 'SENT', reference: ref.slice(0, 80), sent_at: this.db.fn.now() });
    } catch (e) {
      const tries = Number(x.tries) + 1;
      await this.db('bulk_refunds').where({ id }).update({ tries, ...(tries >= REFUND_TRIES ? { status: 'FAILED' } : {}) });
      if (tries < REFUND_TRIES) throw e; // the queue comes again
      Log.error('bulk.refund_failed', { id, err: String(e) });
      const r = (await this.db('bulk_requests').where({ id: x.request_id }).first('bulk_number')) as Row;
      await this.refundAlert(String(r.bulk_number), `failed-${id}`, '⚠️ ऑनलाइन पैसा वापस नहीं गया', `${String(r.bulk_number)}: ₹${String(x.amount)} — Cashfree ने नहीं लिया। ऑर्डर खोलकर दोबारा भेजें, या बैंक से भेजें`);
    }
  }

  /** Staff sent it from the bank and write the reference down (cash / bank payments, or an online one the gateway refused). */
  async refundSent(no: string, refundId: number, reference: string, actor: AuthUser, ip: string): Promise<BulkAdminView> {
    const x = await this.refundRow(no, refundId, async (trx, x) => {
      if (!((x.method === 'MANUAL' && x.status === 'PENDING') || x.status === 'FAILED')) throw conflict('यह पैसा पहले ही भेजा जा चुका है, या अपने-आप जा रहा है', undefined, 'This money was already sent, or is going by itself');
      await trx('bulk_refunds').where({ id: refundId }).update({ status: 'SENT', method: 'MANUAL', reference: clean(reference), sent_by: actor.id, sent_at: trx.fn.now() });
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'bulk.refund_sent', entityType: 'bulk_request', entityId: Number(x.request_id), after: { refundId, amount: x.amount, reference }, ip }, trx);
    });
    await this.tell(x.customerId, no, 'bulk.refund_sent', 'पैसा वापस भेज दिया', `${no}: ₹${String(x.amount)} आपको भेज दिए गए। नंबर: ${clean(reference)}`);
    return this.adminOne(no);
  }

  async refundRetry(no: string, refundId: number, actor: AuthUser, ip: string): Promise<BulkAdminView> {
    await this.refundRow(no, refundId, async (trx, x) => {
      if (x.method !== 'ONLINE' || x.status !== 'FAILED') throw conflict('इसे दोबारा भेजने की ज़रूरत नहीं', undefined, 'There is nothing to send again');
      await trx('bulk_refunds').where({ id: refundId }).update({ status: 'PENDING', tries: 0 });
      await this.queue.push(REFUND_JOB, { refundId }, { trx, priority: 2, maxAttempts: REFUND_TRIES });
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'bulk.refund_retry', entityType: 'bulk_request', entityId: Number(x.request_id), after: { refundId, amount: x.amount }, ip }, trx);
    });
    this.queue.drainSoon();
    return this.adminOne(no);
  }

  private refundRow(no: string, id: number, fn: (trx: Knex.Transaction, x: Row) => Promise<void>): Promise<Row & { customerId: number }> {
    return this.db.transaction(async (trx) => {
      const r = (await trx('bulk_requests').where({ bulk_number: no }).first('id', 'customer_id')) as Row | undefined;
      const x = r ? ((await trx('bulk_refunds').where({ id, request_id: r.id }).forUpdate().first()) as Row | undefined) : undefined;
      if (!r || !x) throw notFound();
      await fn(trx, x);
      return { ...x, customerId: Number(r.customer_id) };
    });
  }

  private async refunds(r: Row): Promise<BulkRefund[]> {
    const rows = (await this.db('bulk_refunds').where({ request_id: r.id }).orderBy('id')) as Row[];
    const out = rows.map((x) => ({ id: Number(x.id), amount: String(x.amount), method: x.method as BulkRefund['method'], status: x.status as BulkRefund['status'], reference: x.method === 'ONLINE' ? null : ((x.reference as string | null) ?? null), at: iso(x.sent_at ?? x.created_at)! }));
    const old = toPaise(String(r.refunded_amount)) - rows.filter((x) => x.part).reduce((n, x) => n + toPaise(String(x.amount)), 0);
    if (old > 0) out.unshift({ id: 0, amount: fromPaise(old), method: 'WALLET', status: 'SENT', reference: null, at: iso(r.updated_at)! });
    return out;
  }

  async cancelByCustomer(u: AuthUser, no: string): Promise<BulkView> {
    const r = await this.db.transaction(async (trx) => {
      const r = (await trx('bulk_requests').where({ bulk_number: no, customer_id: u.id }).forUpdate().first()) as Row | undefined;
      if (!r) throw notFound();
      if (r.status === 'PAID') throw rule('पैसा दिया जा चुका है — रद्द करने के लिए कस्टमर केयर से बात करें', 'It is already paid — talk to customer care to cancel');
      if (!['NEW', 'CONTACTED', 'QUOTED'].includes(String(r.status))) throw conflict('यह ऑर्डर अब रद्द नहीं हो सकता', undefined, 'This order can no longer be cancelled');
      await trx('bulk_requests').where({ id: r.id }).update({ status: 'CANCELLED', cancelled_at: trx.fn.now(), cancelled_by_role: 'CUSTOMER', cancel_reason: 'ग्राहक ने रद्द किया' });
      return r;
    });
    await this.escalations.resolve('BULK_CONTACT', Number(r.id), 'CANCELLED', u.id);
    if (r.assigned_to) await this.notify.send({ userId: Number(r.assigned_to), type: 'bulk.cancelled', title: 'बड़ा ऑर्डर रद्द', body: `${no} — ग्राहक ने रद्द किया`, linkUrl: `/admin/bulk?no=${no}`, channels: ['IN_APP', 'PUSH'] }).catch(() => undefined);
    return this.view(await this.row(no));
  }

  // ── staff (bulk.manage) ──
  async adminList(q: { status?: BulkStatus; page: number }): Promise<{ items: BulkListRow[]; total: number; counts: Record<string, number> }> {
    const b = this.db('bulk_requests as r').join('users as u', 'u.id', 'r.customer_id').leftJoin('users as s', 's.id', 'r.assigned_to');
    if (q.status) b.where('r.status', q.status);
    const [{ n }] = (await b.clone().count({ n: 'r.id' })) as { n: number }[];
    // work first: the oldest request waiting, the nearest delivery
    const order = q.status === 'NEW' || q.status === 'CONTACTED' ? 'r.id ASC' : q.status === 'QUOTED' || q.status === 'PAID' ? 'r.delivery_date ASC, r.id ASC' : 'r.id DESC';
    const rows = (await b.orderByRaw(order).limit(50).offset((q.page - 1) * 50).select('r.*', 'u.name as customer_name', 's.name as staff_name')) as Row[];
    const counts = (await this.db('bulk_requests').whereIn('status', ['NEW', 'CONTACTED', 'QUOTED', 'PAID']).groupBy('status').select('status').count({ n: '*' })) as unknown as { status: string; n: number }[];
    return { items: rows.map(listRow), total: Number(n), counts: Object.fromEntries(counts.map((c) => [c.status, Number(c.n)])) };
  }

  async adminOne(no: string): Promise<BulkAdminView> {
    const r = await this.row(no);
    const [v, asked, people] = await Promise.all([
      this.view(r),
      this.items(Number(r.id), 0),
      this.db('users').whereIn('id', [Number(r.customer_id), ...(r.assigned_to ? [Number(r.assigned_to)] : [])]).select('id', 'name') as unknown as Promise<{ id: number; name: string | null }[]>,
    ]);
    const nameOf = (id: unknown): string | null => people.find((p) => Number(p.id) === Number(id))?.name ?? null;
    return {
      ...v,
      asked,
      customerId: Number(r.customer_id),
      customerName: nameOf(r.customer_id),
      staffName: r.assigned_to ? nameOf(r.assigned_to) : null,
      payReference: (r.pay_reference as string | null) ?? null,
      balanceReference: (r.balance_reference as string | null) ?? null,
      lat: r.ship_lat === null ? null : String(r.ship_lat),
      lng: r.ship_lng === null ? null : String(r.ship_lng),
    };
  }

  /** "I have spoken to him" — the clock stops and the request has a name on it. */
  async contacted(no: string, actor: AuthUser, ip: string): Promise<BulkAdminView> {
    const r = await this.change(no, ['NEW', 'CONTACTED'], actor, ip, 'bulk.contacted', () => ({ status: 'CONTACTED', assigned_to: actor.id, contacted_at: this.db.fn.now() }));
    await this.escalations.resolve('BULK_CONTACT', Number(r.id), 'CONTACTED', actor.id);
    return this.adminOne(no);
  }

  async quote(no: string, b: BulkQuoteInput, actor: AuthUser, ip: string): Promise<BulkAdminView> {
    const t = quoteTotal(b.lines, b.deliveryFee, b.discount);
    if (!t.ok) {
      const [hi, en] = { NO_LINES: ['कम से कम एक सामान लिखें', 'Write at least one item'], DISCOUNT_TOO_BIG: ['छूट कुल से ज़्यादा है', 'The discount is more than the total'], ZERO: ['कुल शून्य है — दाम भरें', 'The total is zero — fill in the prices'], TOO_BIG: ['कुल बहुत बड़ा है — दाम जाँचें', 'The total is too large — check the prices'] }[t.why]!;
      throw rule(hi!, en!, 'lines');
    }
    if (b.deliveryDate < istDate()) throw rule('डिलीवरी की तारीख निकल चुकी है', 'The delivery date is in the past', 'deliveryDate');
    const advance = b.advance === undefined ? advanceOf(t.total, await this.settings.int('bulk_advance_percent', 30)) : toPaise(b.advance);
    if (advance <= 0 || advance > t.total) throw rule(`एडवांस ₹1 से ₹${fromPaise(t.total)} के बीच रखें`, `The advance must be between ₹1 and ₹${fromPaise(t.total)}`, 'advance');
    const days = await this.settings.int('bulk_quote_days', 3);
    const r = await this.db.transaction(async (trx) => {
      const r = await this.locked(trx, no, ['NEW', 'CONTACTED', 'QUOTED']);
      const version = Number(r.quote_version) + 1;
      await trx('bulk_request_items').insert(
        b.lines.map((l) => ({ request_id: r.id, quote_version: version, name: clean(l.name) ?? '-', pack: clean(l.pack), quantity: l.quantity, price: l.price, line_total: lineTotal(l) })),
      );
      await trx('bulk_requests').where({ id: r.id }).update({
        status: 'QUOTED',
        quote_version: version,
        delivery_fee: b.deliveryFee,
        discount: b.discount,
        final_total: fromPaise(t.total),
        advance_amount: fromPaise(advance),
        quote_note: clean(b.note),
        delivery_date: b.deliveryDate,
        delivery_time: clean(b.deliveryTime),
        quoted_at: trx.fn.now(),
        valid_until: trx.raw('NOW() + INTERVAL ? DAY', [days]),
        assigned_to: actor.id,
        contacted_at: r.contacted_at ?? trx.fn.now(),
      });
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'bulk.quote', entityType: 'bulk_request', entityId: Number(r.id), before: { version: r.quote_version, total: r.final_total }, after: { version, total: fromPaise(t.total), advance: fromPaise(advance), deliveryDate: b.deliveryDate }, ip }, trx);
      return r;
    });
    await this.escalations.resolve('BULK_CONTACT', Number(r.id), 'QUOTED', actor.id);
    await this.tell(Number(r.customer_id), no, 'bulk.quoted', 'बड़े ऑर्डर का पक्का दाम आ गया', `${no}: कुल ₹${fromPaise(t.total)} · डिलीवरी ${b.deliveryDate}. ${advance < t.total ? `एडवांस ₹${fromPaise(advance)}, बाकी ₹${fromPaise(t.total - advance)} डिलीवरी पर।` : 'देखकर भुगतान करें।'}`);
    return this.adminOne(no);
  }

  /** Cash in hand or a bank transfer, taken down by somebody who may verify payments: the whole advance, or all of the rest. */
  async paidByHand(no: string, b: { version: number; part: BulkPart; reference: string }, actor: AuthUser, ip: string): Promise<BulkAdminView> {
    await this.db.transaction(async (trx) => {
      const r = await this.locked(trx, no, b.part === 'ADVANCE' ? ['QUOTED'] : ['PAID']);
      if (Number(r.quote_version) !== b.version) throw conflict('दाम बदल गया है — पेज दोबारा खोलें', undefined, 'The price has changed — reload the page');
      const amount = b.part === 'ADVANCE' ? advancePaise(r) : duePaise(r);
      if (amount <= 0) throw conflict('इसका पूरा भुगतान हो चुका है', undefined, 'This is already paid in full');
      await this.settle(trx, r, b.part, amount, 'MANUAL', { reference: clean(b.reference) });
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'bulk.paid_by_hand', entityType: 'bulk_request', entityId: Number(r.id), after: { part: b.part, amount: fromPaise(amount), reference: b.reference }, ip }, trx);
    });
    await this.paidNotice(no, b.part);
    return this.adminOne(no);
  }

  async move(no: string, b: { deliveryDate: string; deliveryTime?: string; reason: string }, actor: AuthUser, ip: string): Promise<BulkAdminView> {
    if (b.deliveryDate < istDate()) throw rule('डिलीवरी की तारीख निकल चुकी है', 'The delivery date is in the past', 'deliveryDate');
    const r = await this.change(no, ['QUOTED', 'PAID'], actor, ip, 'bulk.move', () => ({ delivery_date: b.deliveryDate, delivery_time: clean(b.deliveryTime), day_alert_at: null, overdue_alert_at: null }), b.reason);
    await this.tell(Number(r.customer_id), no, 'bulk.moved', 'डिलीवरी की तारीख बदली', `${no}: अब ${b.deliveryDate}${b.deliveryTime ? `, ${b.deliveryTime}` : ''} — ${b.reason}`);
    return this.adminOne(no);
  }

  /** The goods are there and nothing is due any more. */
  async done(no: string, actor: AuthUser, ip: string): Promise<BulkAdminView> {
    const r = await this.change(no, ['PAID'], actor, ip, 'bulk.done', (r) => {
      const due = duePaise(r);
      if (due > 0) throw rule(`पहले बाकी ₹${fromPaise(due)} लें — उसके बाद "Delivered" करें`, `Take the remaining ₹${fromPaise(due)} first, then mark it delivered`);
      return { status: 'DONE', done_at: this.db.fn.now() };
    });
    await this.tell(Number(r.customer_id), no, 'bulk.done', 'बड़ा ऑर्डर पहुँच गया', `${no} — सामान पहुँचा दिया गया। कमी हो तो कस्टमर केयर को बताएं।`);
    return this.adminOne(no);
  }

  /** Before payment anybody with bulk.manage may close it; a paid one gives all the money back, so it needs payments.refund. */
  async cancel(no: string, reason: string, actor: AuthUser, ip: string): Promise<BulkAdminView> {
    const r = await this.db.transaction(async (trx) => {
      const r = await this.locked(trx, no, ['NEW', 'CONTACTED', 'QUOTED', 'PAID']);
      const left = toPaise(String(r.amount_paid)) - toPaise(String(r.refunded_amount));
      let back: Back = [];
      if (left > 0) {
        this.mayRefund(actor);
        back = await this.giveBack(trx, r, left, reason, actor.id);
      }
      await trx('bulk_requests').where({ id: r.id }).update({ status: 'CANCELLED', cancelled_at: trx.fn.now(), cancelled_by_role: actor.role, cancel_reason: clean(reason), refunded_amount: r.amount_paid });
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'bulk.cancel', entityType: 'bulk_request', entityId: Number(r.id), before: { status: r.status }, after: { refunded: fromPaise(left) }, reason, ip }, trx);
      return { ...r, back };
    });
    await this.escalations.resolve('BULK_CONTACT', Number((r as Row).id), 'CANCELLED', actor.id);
    await this.tell(Number((r as Row).customer_id), no, 'bulk.cancelled', 'बड़ा ऑर्डर रद्द', `${no}: ${reason}${backText(r.back)}`);
    await this.afterBack(no, r.back);
    return this.adminOne(no);
  }

  /** Something did not come or was short: a part goes back, the rest of the order stands. */
  async refundPart(no: string, b: { amount: string; reason: string }, actor: AuthUser, ip: string): Promise<BulkAdminView> {
    this.mayRefund(actor);
    const amount = toPaise(b.amount);
    const r = await this.db.transaction(async (trx) => {
      const r = await this.locked(trx, no, ['PAID', 'DONE']);
      const left = toPaise(String(r.amount_paid)) - toPaise(String(r.refunded_amount));
      if (amount <= 0 || amount > left) throw rule(`ज़्यादा से ज़्यादा ₹${fromPaise(left)} लौटा सकते हैं`, `At most ₹${fromPaise(left)} can go back`, 'amount');
      const back = await this.giveBack(trx, r, amount, b.reason, actor.id);
      await trx('bulk_requests').where({ id: r.id }).update({ refunded_amount: fromPaise(toPaise(String(r.refunded_amount)) + amount) });
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'bulk.refund_part', entityType: 'bulk_request', entityId: Number(r.id), before: { refunded: r.refunded_amount }, after: { amount: fromPaise(amount) }, reason: b.reason, ip }, trx);
      return { ...r, back };
    });
    await this.tell(Number((r as Row).customer_id), no, 'bulk.refunded', 'कुछ पैसा वापस', `${no}: ${b.reason}${backText(r.back)}`);
    await this.afterBack(no, r.back);
    return this.adminOne(no);
  }

  private mayRefund(actor: AuthUser): void {
    if (!actor.isGlobalAdmin && !actor.permissions.has('payments.refund')) throw new AppError('FORBIDDEN');
  }

  // ── helpers ──
  private async locked(trx: Knex.Transaction, no: string, from: BulkStatus[]): Promise<Row> {
    const r = (await trx('bulk_requests').where({ bulk_number: no }).forUpdate().first()) as Row | undefined;
    if (!r) throw notFound();
    if (!from.includes(r.status as BulkStatus)) throw conflict('इस ऑर्डर की स्थिति बदल चुकी है — पेज दोबारा खोलें', { status: r.status }, 'This order has moved on — reload the page');
    return r;
  }

  private change(no: string, from: BulkStatus[], actor: AuthUser, ip: string, action: string, patch: (r: Row) => Record<string, unknown>, reason?: string): Promise<Row> {
    return this.db.transaction(async (trx) => {
      const r = await this.locked(trx, no, from);
      const p = patch(r);
      await trx('bulk_requests').where({ id: r.id }).update(p);
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action, entityType: 'bulk_request', entityId: Number(r.id), before: { status: r.status, deliveryDate: r.delivery_date ? dateOnly(r.delivery_date) : null }, after: { status: p.status ?? r.status, deliveryDate: p.delivery_date ?? undefined }, reason, ip }, trx);
      return r;
    });
  }

  private async tell(userId: number, no: string, type: string, title: string, body: string): Promise<void> {
    await this.notify.send({ userId, type, title, body, linkUrl: `/mera/bada-order/${no}`, channels: ['IN_APP', 'PUSH'] }).catch((e) => Log.warn('bulk.notify_failed', { err: String(e) }));
  }

  private async paidNotice(no: string, part: BulkPart): Promise<void> {
    const r = await this.row(no);
    const when = dateOnly(r.delivery_date);
    const due = duePaise(r);
    const got = part === 'ADVANCE' ? String(r.amount_paid) : fromPaise(toPaise(String(r.amount_paid)) - advancePaise(r));
    const rest = due > 0 ? ` बाकी ₹${fromPaise(due)} डिलीवरी पर देने हैं।` : ' पूरा भुगतान हो गया।';
    await this.tell(Number(r.customer_id), no, 'bulk.paid', due > 0 ? 'एडवांस मिल गया ✓' : 'पूरा भुगतान मिल गया ✓', `${no}: ₹${got} मिल गए।${rest} डिलीवरी ${when}.`);
    await this.notify.sendToPermission('bulk.manage', { type: 'bulk.paid', title: part === 'ADVANCE' ? 'बड़े ऑर्डर का भुगतान आया' : 'बड़े ऑर्डर का बाकी पैसा आया', body: `${no} · ₹${got} ·${rest} डिलीवरी ${when}`, linkUrl: `/admin/bulk?no=${no}`, channels: ['IN_APP', 'PUSH'], dedupeKey: `bulk:paid:${part}:${no}` }).catch(() => undefined);
  }

  /** Nobody called in time → escalation; the day before delivery → reminder; the day after, still not done → alert. Once each. */
  async sweep(): Promise<number> {
    let n = 0;
    const once = async (col: string, rows: Row[], fn: (r: Row) => Promise<void>): Promise<void> => {
      for (const r of rows) {
        if (!(await this.db('bulk_requests').where({ id: r.id }).whereNull(col).update({ [col]: this.db.fn.now() }))) continue;
        n++;
        await fn(r);
      }
    };
    const alert = (r: Row, key: string, title: string, body: string): Promise<unknown> =>
      this.notify.sendToPermission('bulk.manage', { type: `bulk.${key}`, title, body, linkUrl: `/admin/bulk?no=${String(r.bulk_number)}`, channels: ['IN_APP', 'PUSH'], dedupeKey: `bulk:${key}:${String(r.bulk_number)}:${istDate()}` }).catch(() => undefined);
    const hours = await this.settings.int('bulk_contact_hours', 6);
    await once('late_alert_at', (await this.db('bulk_requests').where({ status: 'NEW' }).whereNull('late_alert_at').where('created_at', '<', this.db.raw('NOW() - INTERVAL ? HOUR', [hours])).limit(200)) as Row[], async (r) => {
      await this.escalations.open('BULK_CONTACT', { type: 'bulk_request', id: Number(r.id), label: String(r.bulk_number) }, 'NOT_CONTACTED', r.created_at as string);
      await alert(r, 'late', '⚠️ बड़े ऑर्डर पर अभी बात नहीं हुई', `${String(r.bulk_number)} — ${hours} घंटे हो गए, ग्राहक से बात करें`);
    });
    const today = istDate();
    const paid = (): Knex.QueryBuilder => this.db('bulk_requests').where({ status: 'PAID' });
    await once('day_alert_at', (await paid().whereNull('day_alert_at').whereBetween('delivery_date', [today, addDays(today, 1)]).limit(200)) as Row[], async (r) => {
      await alert(r, 'day', 'बड़े ऑर्डर की डिलीवरी पास है', `${String(r.bulk_number)} · ${dateOnly(r.delivery_date)} ${String(r.delivery_time ?? '')} · ${String(r.ship_village ?? '')}${duePaise(r) > 0 ? ` · ₹${fromPaise(duePaise(r))} लेने हैं` : ''}`);
      if (duePaise(r) > 0) await this.tell(Number(r.customer_id), String(r.bulk_number), 'bulk.balance_due', 'बड़े ऑर्डर की डिलीवरी पास है', `${String(r.bulk_number)}: डिलीवरी ${dateOnly(r.delivery_date)}. बाकी ₹${fromPaise(duePaise(r))} तैयार रखें, या अभी ऐप से दे दें।`);
    });
    await once('overdue_alert_at', (await paid().whereNull('overdue_alert_at').where('delivery_date', '<', today).limit(200)) as Row[], async (r) => {
      await alert(r, 'overdue', '⚠️ बड़ा ऑर्डर पूरा नहीं हुआ', `${String(r.bulk_number)} — डिलीवरी ${dateOnly(r.delivery_date)} की थी। पहुँच गया तो "Delivered" करें, वरना ग्राहक से बात करें`);
    });
    // C174 — money that a person must send: a day is enough
    for (const x of (await this.db('bulk_refunds as f').join('bulk_requests as r', 'r.id', 'f.request_id').where({ 'f.status': 'PENDING', 'f.method': 'MANUAL' }).whereNull('f.late_alert_at').where('f.created_at', '<', this.db.raw('NOW() - INTERVAL 24 HOUR')).limit(200).select('f.id', 'f.amount', 'r.bulk_number')) as Row[]) {
      if (!(await this.db('bulk_refunds').where({ id: x.id }).whereNull('late_alert_at').update({ late_alert_at: this.db.fn.now() }))) continue;
      n++;
      await this.refundAlert(String(x.bulk_number), `late-${String(x.id)}`, '⚠️ 24 घंटे से पैसा नहीं लौटा', `${String(x.bulk_number)}: ग्राहक के ₹${String(x.amount)} अभी भेजने बाकी हैं`);
    }
    return n;
  }

  private async row(no: string): Promise<Row> {
    const r = (await this.db('bulk_requests').where({ bulk_number: no }).first()) as Row | undefined;
    if (!r) throw notFound();
    return r;
  }

  private async own(u: AuthUser, no: string): Promise<Row> {
    const r = (await this.db('bulk_requests').where({ bulk_number: no, customer_id: u.id }).first()) as Row | undefined;
    if (!r) throw notFound(); // someone else's looks like none
    return r;
  }

  private async items(id: number, version: number): Promise<BulkItemView[]> {
    const rows = (await this.db('bulk_request_items').where({ request_id: id, quote_version: version }).orderBy('id')) as Row[];
    return rows.map((i) => ({ name: String(i.name), pack: (i.pack as string | null) ?? null, quantity: Number(i.quantity), price: i.price === null ? null : String(i.price), lineTotal: i.line_total === null ? null : String(i.line_total) }));
  }

  private async view(r: Row): Promise<BulkView> {
    const version = Number(r.quote_version);
    const [items, ready, hours, refunds] = await Promise.all([this.items(Number(r.id), version), this.payments.gatewayReady(), this.settings.int('bulk_contact_hours', 6), this.refunds(r)]);
    const expired = r.status === 'QUOTED' && Boolean(r.valid_until) && new Date(String(r.valid_until)).getTime() < Date.now();
    const row = listRow(r);
    const payPart = r.status === 'QUOTED' && !expired ? ('ADVANCE' as const) : r.status === 'PAID' && Number(row.due) > 0 ? ('BALANCE' as const) : null;
    return {
      ...row,
      note: (r.note as string | null) ?? null,
      items,
      quoteVersion: version,
      deliveryFee: String(r.delivery_fee),
      discount: String(r.discount),
      quoteNote: (r.quote_note as string | null) ?? null,
      validUntil: iso(r.valid_until),
      expired,
      contactHours: hours,
      ship: { name: String(r.ship_name), village: (r.ship_village as string | null) ?? null, line1: String(r.ship_line1), landmark: (r.ship_landmark as string | null) ?? null },
      payMethod: (r.pay_method as BulkView['payMethod']) ?? null,
      amountPaid: String(r.amount_paid),
      refunded: String(r.refunded_amount),
      refunds,
      cancelReason: (r.cancel_reason as string | null) ?? null,
      balanceMethod: (r.balance_method as BulkView['balanceMethod']) ?? null,
      payPart,
      payAmount: payPart === 'ADVANCE' ? fromPaise(advancePaise(r)) : payPart === 'BALANCE' ? String(row.due) : null,
      canPay: payPart !== null,
      onlineOpen: ready.ready,
      canCancel: ['NEW', 'CONTACTED', 'QUOTED'].includes(String(r.status)),
    };
  }
}

const BACK_HI: Record<BulkRefund['method'], string> = {
  ONLINE: 'उसी खाते में लौटेगा जिससे दिया था (UPI/कार्ड/बैंक, 3–7 दिन)।',
  MANUAL: 'आपको सीधे बैंक/UPI से भेजा जाएगा — कस्टमर केयर आपसे बात करेगा।',
  WALLET: 'आपके वॉलेट में लौट आया।',
};
const backText = (back: Back): string => back.map((x) => ` · ₹${fromPaise(x.amount)} ${BACK_HI[x.method]}`).join('');
/** Prices sent before P11f have no advance: all of it first. */
const advancePaise = (r: Row): number => toPaise(String(r.advance_amount ?? r.final_total ?? '0'));
/** Still to come for an accepted order. Money given back does not change what the goods cost. */
const duePaise = (r: Row): number => (r.status === 'PAID' ? Math.max(0, toPaise(String(r.final_total ?? '0')) - toPaise(String(r.amount_paid))) : 0);
const lineTotal = (l: { quantity: number; price: string | null }): string | null => {
  const p = linePaise(l);
  return p === null ? null : fromPaise(p);
};
function listRow(r: Row): BulkListRow {
  return {
    number: String(r.bulk_number),
    status: r.status as BulkStatus,
    occasion: r.occasion as BulkListRow['occasion'],
    needDate: dateOnly(r.need_date),
    people: r.people === null ? null : Number(r.people),
    village: (r.ship_village as string | null) ?? null,
    estTotal: String(r.est_total),
    finalTotal: r.final_total === null ? null : String(r.final_total),
    advance: r.final_total === null ? null : fromPaise(advancePaise(r)),
    due: fromPaise(duePaise(r)),
    deliveryDate: r.delivery_date ? dateOnly(r.delivery_date) : null,
    deliveryTime: (r.delivery_time as string | null) ?? null,
    createdAt: new Date(r.created_at as string).toISOString(),
    late: Boolean(r.late_alert_at) && r.status === 'NEW',
    ...(r.customer_name !== undefined ? { customerName: (r.customer_name as string | null) ?? null, staffName: (r.staff_name as string | null) ?? null } : {}),
  };
}
