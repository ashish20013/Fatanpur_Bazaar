import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type { Knex } from 'knex';
import type { PlanItemView, PlanSlot, PlanView, SubscriptionView } from '@fb/shared-types';
import { KNEX } from '../../database/knex.provider';
import { ENV, type Env } from '../../config/config.module';
import { AppError, conflict, notFound, rule } from '../../common/errors';
import { Log } from '../../common/logger';
import { fromPaise, mulQty, toPaise } from '../../common/utils/money';
import { orderNumber as makeOrderNumber } from '../../common/utils/ids';
import { hhmmToMinutes, istClock, istDate, istMinutes, istYmd } from '../../common/utils/time';
import type { AuthUser } from '../../common/types';
import { SettingsService } from '../settings/settings.service';
import { PaymentsService } from '../payments/payments.service';
import { ComplianceService } from '../catalog/compliance.service';
import { InventoryService } from '../catalog/inventory.service';
import { NotificationService } from '../notifications/notification.service';
import { AuditService } from '../audit/audit.service';
import { WalletService } from '../wallet/wallet.service';
import { OrderEvents } from '../orders/order-events';
import { OrderStateService } from '../orders/order-state.service';
import { LocationService } from '../location/location.service';
import { ServiceAreaService } from '../service-area/service-area.service';
import { CronService } from '../jobs/cron.service';

export type PlanInput = {
  nameHi: string;
  nameEn?: string | null;
  descriptionHi?: string | null;
  descriptionEn?: string | null;
  period: 'WEEKLY' | 'MONTHLY';
  days: number;
  isActive: boolean;
  sortOrder?: number;
  items: { productId: number; quantity: number }[];
};

type SubRow = Record<string, unknown> & { id: number; sub_number: string; user_id: number; status: string };

const SUB_PREFIX = 'SUB-';

/** A DATE column → 'YYYY-MM-DD'. mysql2 gives a Date at IST midnight (connection timezone +05:30), so read it in IST. */
const ymdOf = (v: unknown): string => (v instanceof Date ? istDate(v) : String(v).slice(0, 10));

/**
 * v2 P5d — weekly / monthly plans (MASTER §9; owner 18 Dec, C122–C125).
 *
 *  • The admin makes the plans and puts the goods in them. The customer picks a plan, an address and a slot
 *    (morning / evening), and pays the whole plan first (Cashfree). The price is locked at that moment.
 *  • Every morning / evening the worker makes that day's delivery as an ordinary order (rider pool, tracking,
 *    delivery OTP) — paid from the plan, delivery charge 0. Goods out of stock are not sent; their money stays
 *    in the plan and comes back at the end.
 *  • The customer changes the list as he likes, before paying and while it runs (plan-changes.service, C180).
 *  • He can cancel any time. When a plan ends, what is left goes to his wallet at once — `refund_due` says how much;
 *    from the wallet he may ask for it in his bank (withdrawals.service, C181).
 */
@Injectable()
export class PlansService implements OnModuleInit {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    @Inject(ENV) private readonly env: Env,
    private readonly settings: SettingsService,
    private readonly payments: PaymentsService,
    private readonly inventory: InventoryService,
    private readonly notify: NotificationService,
    private readonly audit: AuditService,
    private readonly wallet: WalletService,
    private readonly events: OrderEvents,
    private readonly state: OrderStateService,
    private readonly location: LocationService,
    private readonly area: ServiceAreaService,
    private readonly cron: CronService,
    private readonly compliance: ComplianceService,
  ) {}

  onModuleInit(): void {
    this.payments.registerExternal(SUB_PREFIX, (ref, id, amt) => this.captured(ref, id, amt));
    this.cron.register({ name: 'plans:deliveries', schedule: { every: true }, run: async () => `${await this.runDue()} made` });
    this.cron.register({ name: 'plans:unpaid', schedule: { every: true }, run: async () => `${await this.sweepUnpaid()} closed` });
    // A plan delivery that is cancelled (out of stock at the shop, delivery failed for good) gives its value back to the plan.
    this.state.registerHook({
      name: 'plans',
      after: async (ctx) => {
        if (!['CANCELLED', 'REJECTED', 'DELIVERY_FAILED'].includes(String(ctx.to))) return;
        // inside the transition's own transaction: the order row is already locked by it
        await this.orderVoided(ctx.trx, Number(ctx.order.id));
      },
    });
  }

  private async gate(): Promise<void> {
    if (!(await this.settings.feature('plans'))) throw notFound();
  }

  // ───────────────────────── plans (admin + public) ─────────────────────────

  /** The "every N days" choices (Global Admin `plan_gap_options`, default 1,2,3). */
  async gapOptions(): Promise<number[]> {
    const raw = await this.settings.str('plan_gap_options', '1,2,3');
    const v = [...new Set(raw.split(',').map((x) => Number(x.trim())).filter((n) => Number.isInteger(n) && n >= 1 && n <= 7))].sort((a, b) => a - b);
    return v.length ? v : [1];
  }

  async listPlans(onlyActive: boolean): Promise<PlanView[]> {
    const gaps = await this.gapOptions();
    const q = this.db('plans').orderBy([{ column: 'sort_order' }, { column: 'id' }]);
    if (onlyActive) q.where({ is_active: 1 });
    const plans = (await q.select()) as Record<string, unknown>[];
    if (!plans.length) return [];
    const items = (await this.db('plan_items as pi')
      .join('products as p', 'p.id', 'pi.product_id')
      .whereIn('pi.plan_id', plans.map((p) => Number(p.id)))
      .select('pi.plan_id', 'pi.quantity', 'p.id as product_id', 'p.name', 'p.name_hi', 'p.unit', 'p.unit_value', 'p.price', 'p.stock_qty', 'p.is_available')
      .select(this.db.raw('(SELECT url_sm FROM product_images im WHERE im.product_id = p.id ORDER BY im.sort_order, im.id LIMIT 1) AS img'))
      .orderBy([{ column: 'pi.sort_order' }, { column: 'pi.id' }])) as Record<string, unknown>[];
    return plans.map((p) => {
      const its: PlanItemView[] = items
        .filter((i) => Number(i.plan_id) === Number(p.id))
        .map((i) => ({
          productId: Number(i.product_id),
          name: String(i.name),
          nameHi: (i.name_hi as string | null) ?? null,
          unit: (i.unit as string | null) ?? null,
          unitValue: i.unit_value === null ? null : String(i.unit_value),
          imageUrl: (i.img as string | null) ?? null,
          quantity: Number(i.quantity),
          unitPrice: String(i.price),
          available: Number(i.is_available) === 1 && Number(i.stock_qty) > 0,
        }));
      const per = its.reduce((s, i) => s + mulQty(toPaise(i.unitPrice), i.quantity), 0);
      return {
        id: Number(p.id),
        nameHi: String(p.name_hi),
        nameEn: (p.name_en as string | null) ?? null,
        descriptionHi: (p.description_hi as string | null) ?? null,
        descriptionEn: (p.description_en as string | null) ?? null,
        period: p.period as PlanView['period'],
        days: Number(p.days),
        isActive: Number(p.is_active) === 1,
        sortOrder: Number(p.sort_order),
        items: its,
        perDelivery: fromPaise(per),
        options: gaps.map((g) => {
          const n = Math.ceil(Number(p.days) / g);
          return { everyDays: g, deliveries: n, total: fromPaise(per * n) };
        }),
      };
    });
  }

  async publicPlans(): Promise<PlanView[]> {
    await this.gate();
    return (await this.listPlans(true)).filter((p) => p.items.length > 0);
  }

  async savePlan(id: number | null, b: PlanInput, actor: AuthUser, ip: string): Promise<{ id: number }> {
    const ids = [...new Set(b.items.map((i) => i.productId))];
    if (ids.length !== b.items.length) throw rule('एक सामान प्लान में एक ही बार डालें', undefined, 'Add each item once');
    if (ids.length) {
      const ok = (await this.db('products').whereIn('id', ids).where({ item_type: 'PRODUCT', prescription_required: 0 }).pluck('id')) as number[];
      if (ok.length !== ids.length) throw rule('प्लान में सिर्फ़ आम सामान (दवा/सेवा नहीं)', undefined, 'Plans take ordinary goods only (no medicines or services)');
    }
    const row = {
      name_hi: b.nameHi.trim(),
      name_en: b.nameEn?.trim() || null,
      description_hi: b.descriptionHi?.trim() || null,
      description_en: b.descriptionEn?.trim() || null,
      period: b.period,
      days: b.days,
      is_active: b.isActive ? 1 : 0,
      sort_order: b.sortOrder ?? 0,
    };
    return this.db.transaction(async (trx) => {
      let planId = id;
      const before = id ? await trx('plans').where({ id }).forUpdate().first() : null;
      if (id && !before) throw notFound();
      if (id) await trx('plans').where({ id }).update(row);
      else [planId] = await trx('plans').insert({ ...row, created_by: actor.id });
      await trx('plan_items').where({ plan_id: planId }).delete();
      if (b.items.length) await trx('plan_items').insert(b.items.map((i, n) => ({ plan_id: planId, product_id: i.productId, quantity: i.quantity, sort_order: n })));
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: id ? 'plan.update' : 'plan.create', entityType: 'plan', entityId: Number(planId), before, after: { ...row, items: b.items }, ip }, trx);
      return { id: Number(planId) };
    });
  }

  // ───────────────────────── customer ─────────────────────────

  private async slotLabel(slot: PlanSlot): Promise<string> {
    return slot === 'MORNING' ? await this.settings.str('plan_morning_label', 'सुबह 7–10 बजे') : await this.settings.str('plan_evening_label', 'शाम 5–8 बजे');
  }

  private static addDays(ymd: string, n: number): string {
    const d = new Date(`${ymd}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  }

  /**
   * C180 — goods a plan may carry: ordinary goods on sale now (no medicine, no licence goods, no services), at the
   * shop's own price. `ids` = these exactly; `q` = a search.
   */
  async goods(f: { q?: string; ids?: number[] }): Promise<PlanItemView[]> {
    const q = this.db('products as p')
      .join('categories as c', 'c.id', 'p.category_id')
      .where({ 'p.item_type': 'PRODUCT', 'p.prescription_required': 0, 'p.is_regulated': 0, 'p.is_available': 1, 'c.is_active': 1 })
      .where('p.stock_qty', '>', 0)
      .where('p.price', '>', 0)
      .whereIn('c.vertical', await this.compliance.sqlVerticals())
      .select('p.id', 'p.name', 'p.name_hi', 'p.unit', 'p.unit_value', 'p.price')
      .select(this.db.raw('(SELECT url_sm FROM product_images im WHERE im.product_id = p.id ORDER BY im.sort_order, im.id LIMIT 1) AS img'));
    if (f.ids) q.whereIn('p.id', f.ids.length ? f.ids : [0]);
    else {
      for (const w of (f.q ?? '').trim().split(/\s+/).filter(Boolean).slice(0, 5)) {
        const like = `%${w.replace(/[\\%_]/g, '\\$&')}%`;
        q.where((x) => x.where('p.name', 'like', like).orWhere('p.name_hi', 'like', like).orWhere('p.search_text', 'like', like));
      }
      q.orderBy([{ column: 'p.is_featured', order: 'desc' }, { column: 'p.id' }]).limit(30);
    }
    const rows = (await q) as Record<string, unknown>[];
    return rows.map((r) => ({ productId: Number(r.id), name: String(r.name), nameHi: (r.name_hi as string | null) ?? null, unit: (r.unit as string | null) ?? null, unitValue: r.unit_value === null ? null : String(r.unit_value), imageUrl: (r.img as string | null) ?? null, quantity: 1, unitPrice: String(r.price), available: true }));
  }

  async publicGoods(q: string): Promise<PlanItemView[]> {
    await this.gate();
    return this.goods({ q });
  }

  /** `items` = the customer's own list (C180); without it the plan goes as the admin made it. */
  async subscribe(userId: number, planId: number, b: { addressId: number; slot: PlanSlot; everyDays: number; startDate?: string; items?: { productId: number; quantity: number }[] }): Promise<SubscriptionView> {
    await this.gate();
    const plan = (await this.listPlans(true)).find((p) => p.id === planId);
    if (!plan || !plan.items.length) throw notFound();
    const opt = plan.options.find((o) => o.everyDays === b.everyDays);
    if (!opt) throw rule('यह विकल्प अभी नहीं है', undefined, 'This option is not offered');
    let chosen = plan.items;
    if (b.items) {
      const found = new Map((await this.goods({ ids: b.items.map((i) => i.productId) })).map((g) => [g.productId, g]));
      const gone = b.items.filter((i) => !found.has(i.productId)).length;
      if (gone) throw rule(`${gone} सामान अभी नहीं मिल सकता — लिस्ट दोबारा देखें`, undefined, `${gone} item(s) cannot be had right now — please check the list again`);
      chosen = b.items.map((i) => ({ ...(found.get(i.productId) as PlanItemView), quantity: i.quantity }));
    }
    const missing = chosen.filter((i) => !i.available);
    if (missing.length) throw rule(`अभी ये सामान नहीं है: ${missing.map((m) => m.nameHi ?? m.name).join(', ')} — थोड़ी देर बाद देखें`, undefined, `Out of stock right now: ${missing.map((m) => m.name).join(', ')}`);
    const address = await this.db('addresses').where({ id: b.addressId, user_id: userId }).whereNull('deleted_at').first();
    if (!address) throw notFound();
    const check = await this.area.check({
      villageId: address.village_id ?? undefined,
      lat: address.latitude !== null ? Number(address.latitude) : undefined,
      lng: address.longitude !== null ? Number(address.longitude) : undefined,
      accuracyM: address.gps_accuracy_m ?? undefined,
      localityId: address.locality_id ?? null,
    });
    if (!check.serviceable) throw this.area.outOfAreaError(check, check.village?.nameHi ?? 'इस पते');
    // The first delivery is tomorrow at the earliest (today's run may already be over), at most 7 days ahead.
    const tomorrow = PlansService.addDays(istDate(), 1);
    const start = b.startDate ?? tomorrow;
    if (start < tomorrow || start > PlansService.addDays(istDate(), 7)) throw rule('शुरुआत कल से अगले 7 दिन के बीच चुनें', undefined, 'Pick a start between tomorrow and 7 days from now');

    const per = chosen.reduce((s, i) => s + mulQty(toPaise(i.unitPrice), i.quantity), 0);
    const total = per * opt.deliveries;
    const id = await this.db.transaction(async (trx) => {
      const ymd = istYmd();
      await trx.raw('INSERT INTO subscription_number_seq (day, n) VALUES (?, LAST_INSERT_ID(1)) ON DUPLICATE KEY UPDATE n = LAST_INSERT_ID(n + 1)', [istDate()]);
      const seq = Number(((await trx.raw('SELECT LAST_INSERT_ID() AS n')) as [{ n: number }[]])[0][0].n);
      const subNumber = `${SUB_PREFIX}${ymd}-${String(seq).padStart(4, '0')}`;
      const [sid] = await trx('subscriptions').insert({
        sub_number: subNumber,
        user_id: userId,
        plan_id: plan.id,
        plan_name_hi: plan.nameHi,
        plan_name_en: plan.nameEn,
        period: plan.period,
        address_id: address.id,
        slot: b.slot,
        deliveries_total: opt.deliveries,
        deliveries_planned: opt.deliveries,
        every_days: opt.everyDays,
        start_date: start,
        next_date: null,
        per_delivery_amount: fromPaise(per),
        amount_total: fromPaise(total),
        status: 'PENDING_PAYMENT',
      });
      await trx('subscription_items').insert(
        chosen.map((i) => ({ subscription_id: sid, product_id: i.productId, name: i.name, name_hi: i.nameHi, unit: i.unit, unit_value: i.unitValue, unit_price: i.unitPrice, quantity: i.quantity })),
      );
      return Number(sid);
    });
    return this.view(id);
  }

  async pay(userId: number, subNo: string, client: 'web' | 'app'): Promise<{ driver: string; mode: string; paymentSessionId: string; amount: string; subNumber: string }> {
    await this.gate();
    const s = await this.own(userId, subNo);
    if (s.status !== 'PENDING_PAYMENT') throw conflict('इस प्लान का भुगतान हो चुका है या यह बंद है', undefined, 'This plan is already paid or closed');
    const returnUrl = client === 'app' ? `${this.env.APP_URL}/pay/done?o=${encodeURIComponent(subNo)}` : `${this.env.APP_URL}/mera/plans/${encodeURIComponent(subNo)}?check=1`;
    const r = await this.payments.externalSession({ ref: subNo, amount: String(s.amount_total), userId, returnUrl });
    return { ...r, subNumber: subNo };
  }

  /** "I paid" — ask the gateway (never the browser). */
  async check(userId: number, subNo: string): Promise<SubscriptionView> {
    const s = await this.own(userId, subNo);
    if (s.status === 'PENDING_PAYMENT' || s.status === 'EXPIRED') await this.payments.externalReconcile(subNo).catch((e) => Log.warn('plans.reconcile_failed', { err: String(e) }));
    return this.view(s.id);
  }

  /** Signed webhook / reconcile: the gateway took the money for this plan. */
  private async captured(subNo: string, gatewayPaymentId: string | null, amountPaise: number | null): Promise<void> {
    const r = await this.db.transaction(async (trx) => {
      const s = (await trx('subscriptions').where({ sub_number: subNo }).forUpdate().first()) as SubRow | undefined;
      if (!s) return null;
      const known = (s as unknown as { gateway_payment_id: string | null }).gateway_payment_id;
      if (known && known === String(gatewayPaymentId)) return null; // the same payment told again
      if (!(await this.payments.firstSeen(trx, subNo, gatewayPaymentId, amountPaise))) return null;
      if (!['PENDING_PAYMENT', 'EXPIRED'].includes(s.status)) {
        // C165 — already paid or closed: this extra payment goes back whole to the wallet, the plan's own money is untouched
        if (gatewayPaymentId && (amountPaise ?? 0) > 0) await this.wallet.credit(trx, Number(s.user_id), amountPaise as number, 'ORDER_REFUND', subNo, 'प्लान: दोबारा आया पैसा वापस');
        return null;
      }
      const owed = toPaise(String(s.amount_total));
      const got = amountPaise ?? owed;
      if (got < owed) {
        // Less than the plan costs: never start it; the money goes to his wallet at once.
        await trx('subscriptions').where({ id: s.id }).update({ amount_paid: fromPaise(got), gateway_payment_id: gatewayPaymentId, paid_at: trx.fn.now(), status: 'CANCELLED', cancelled_at: trx.fn.now(), cancel_reason: 'कम भुगतान आया', ...(await this.toWallet(trx, s, got)) });
        return { kind: 'short' as const, s, got };
      }
      const today = istDate();
      const start = ymdOf(s.start_date);
      const first = start > today ? start : PlansService.addDays(today, 1);
      await trx('subscriptions').where({ id: s.id }).update({ amount_paid: fromPaise(owed), gateway_payment_id: gatewayPaymentId, paid_at: trx.fn.now(), status: 'ACTIVE', next_date: first, start_date: first });
      if (got > owed) await this.wallet.credit(trx, Number(s.user_id), got - owed, 'ORDER_REFUND', subNo, 'प्लान: ज़्यादा आया पैसा वापस');
      await this.notify.send({ userId: s.user_id, type: 'plan.active', title: 'प्लान चालू हो गया', body: `${String(s.plan_name_hi)} — पहली डिलीवरी ${first.slice(8, 10)}/${first.slice(5, 7)} · ${istClock()}`, linkUrl: `/mera/plans/${subNo}`, channels: ['IN_APP', 'PUSH'], dedupeKey: `plan:${subNo}:active` }, trx);
      return { kind: 'ok' as const, s, got };
    });
    if (r?.kind === 'short') {
      await this.notify.sendToPermission('payments.refund', { type: 'refund.pending', title: '⚠️ प्लान: कम भुगतान', body: `${subNo}: ₹${fromPaise(r.got)} आया, प्लान ₹${String(r.s.amount_total)} — पैसा ग्राहक के वॉलेट में लौटा दिया`, linkUrl: '/admin/plans', channels: ['IN_APP', 'PUSH'], dedupeKey: `plan:${subNo}:short` });
    }
  }

  async mine(userId: number): Promise<SubscriptionView[]> {
    await this.gate();
    const ids = (await this.db('subscriptions').where({ user_id: userId }).whereNot({ status: 'EXPIRED' }).orderBy('id', 'desc').limit(50).pluck('id')) as number[];
    return Promise.all(ids.map((id) => this.view(id)));
  }

  async detail(userId: number, subNo: string): Promise<SubscriptionView> {
    await this.gate();
    const s = await this.own(userId, subNo);
    return this.view(s.id, true);
  }

  private async own(userId: number, subNo: string): Promise<SubRow> {
    const s = (await this.db('subscriptions').where({ sub_number: subNo, user_id: userId }).first()) as SubRow | undefined;
    if (!s) throw notFound();
    return s;
  }

  /**
   * Cancel — customer (own plan) or admin. Nothing new is made after this; an order already made today still
   * goes. What is left (paid − used) goes to his wallet at once (C180); from there he may ask for it in his bank.
   */
  async cancel(subNo: string, reason: string, actor: AuthUser, ip: string, asCustomer: boolean): Promise<SubscriptionView> {
    const r = await this.db.transaction(async (trx) => {
      const s = (await trx('subscriptions').where(asCustomer ? { sub_number: subNo, user_id: actor.id } : { sub_number: subNo }).forUpdate().first()) as SubRow | undefined;
      if (!s) throw notFound();
      if (!['ACTIVE', 'PENDING_PAYMENT'].includes(s.status)) throw conflict('यह प्लान पहले से बंद है', undefined, 'This plan is already closed');
      const left = Math.max(0, toPaise(String(s.amount_paid)) - toPaise(String(s.amount_used)));
      await trx('subscriptions').where({ id: s.id }).update({
        status: 'CANCELLED',
        next_date: null,
        cancelled_at: trx.fn.now(),
        cancel_reason: reason.slice(0, 255),
        cancelled_by: actor.id,
        ...(await this.toWallet(trx, s, left)),
      });
      await trx('subscription_changes').where({ subscription_id: s.id, status: 'PENDING_PAYMENT' }).update({ status: 'EXPIRED' });
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'plan.cancel', entityType: 'subscription', entityId: s.id, before: { status: s.status }, after: { status: 'CANCELLED', refundDue: fromPaise(left), reason }, ip }, trx);
      return { s, left };
    });
    if (!asCustomer) {
      await this.notify.send({ userId: r.s.user_id, type: 'plan.cancelled', title: 'प्लान बंद हुआ', body: `${String(r.s.plan_name_hi)} बंद किया गया${r.left > 0 ? ` — ₹${fromPaise(r.left)} आपके वॉलेट में` : ''}`, linkUrl: `/mera/plans/${subNo}`, channels: ['IN_APP', 'PUSH'] });
    }
    return this.view(r.s.id);
  }

  // ───────────────────────── admin ─────────────────────────

  async adminList(q: { status?: string; refund?: boolean; page: number; perPage: number }): Promise<{ items: SubscriptionView[]; total: number }> {
    const base = this.db('subscriptions');
    if (q.status) base.where({ status: q.status });
    else base.whereNot({ status: 'EXPIRED' });
    if (q.refund) base.where({ refund_status: 'PENDING' });
    const total = Number(((await base.clone().count({ n: '*' })) as { n: number }[])[0].n);
    const ids = (await base.orderBy('id', 'desc').limit(q.perPage).offset((q.page - 1) * q.perPage).pluck('id')) as number[];
    return { items: await Promise.all(ids.map((id) => this.view(id, false, true))), total };
  }

  async adminDetail(subNo: string): Promise<SubscriptionView> {
    const s = await this.db('subscriptions').where({ sub_number: subNo }).first('id');
    if (!s) throw notFound();
    return this.view(Number(s.id), true, true);
  }

  /** "पैसे लौटा दिए" — wallet (instant) or manual bank/UPI with its reference. Audited; once only. */
  async refund(subNo: string, b: { method: 'WALLET' | 'MANUAL'; reference?: string }, actor: AuthUser, ip: string): Promise<SubscriptionView> {
    if (b.method === 'MANUAL' && !b.reference?.trim()) throw new AppError('VALIDATION_FAILED', {}, { field: 'reference' });
    const s = await this.db.transaction(async (trx) => {
      const s = (await trx('subscriptions').where({ sub_number: subNo }).forUpdate().first()) as SubRow | undefined;
      if (!s) throw notFound();
      if (s.refund_status !== 'PENDING') throw conflict('इस प्लान का कोई रिफंड बाकी नहीं', undefined, 'No refund pending on this plan');
      const amt = toPaise(String(s.refund_due));
      if (b.method === 'WALLET') await this.wallet.credit(trx, s.user_id, amt, 'ORDER_REFUND', subNo, 'प्लान के बचे पैसे', actor.id);
      await trx('subscriptions').where({ id: s.id }).update({ refund_status: 'DONE', refund_method: b.method, refund_reference: b.reference?.trim().slice(0, 120) ?? null, refunded_at: trx.fn.now(), refunded_by: actor.id });
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'plan.refund', entityType: 'subscription', entityId: s.id, after: { amount: fromPaise(amt), method: b.method, reference: b.reference ?? null }, ip }, trx);
      await this.notify.send({ userId: s.user_id, type: 'plan.refund', title: 'प्लान के पैसे लौटाए गए', body: `₹${fromPaise(amt)} — ${b.method === 'WALLET' ? 'आपके वॉलेट में' : 'आपके खाते में भेजे गए'} · ${istClock()}`, linkUrl: `/mera/plans/${subNo}`, channels: ['IN_APP', 'PUSH'] }, trx);
      return s;
    });
    return this.view(s.id, false, true);
  }

  // ───────────────────────── daily deliveries ─────────────────────────

  /** Worker tick: makes today's deliveries for each slot once its time has come. */
  async runDue(now: Date = new Date()): Promise<number> {
    const today = istDate(now);
    const mins = istMinutes(now);
    let made = 0;
    for (const slot of ['MORNING', 'EVENING'] as const) {
      const at = await this.settings.str(slot === 'MORNING' ? 'plan_morning_create_at' : 'plan_evening_create_at', slot === 'MORNING' ? '06:00' : '15:00');
      if (mins < hhmmToMinutes(at)) continue;
      const due = (await this.db('subscriptions').where({ status: 'ACTIVE', slot }).where('next_date', '<=', today).orderBy('id').limit(100).pluck('id')) as number[];
      for (const id of due) {
        try {
          if (await this.makeDelivery(id, today)) made++;
        } catch (e) {
          Log.error('plans.delivery_failed', { id, err: String(e) });
        }
      }
    }
    return made;
  }

  /** One plan delivery → one ordinary order. Row-locked: two workers never make the same day twice. */
  async makeDelivery(subId: number, today: string): Promise<string | null> {
    const out = await this.db.transaction(async (trx) => {
      const s = (await trx('subscriptions').where({ id: subId }).forUpdate().first()) as SubRow | undefined;
      const next = s?.next_date ? ymdOf(s.next_date) : null;
      if (!s || s.status !== 'ACTIVE' || !next || next > today) return null;
      const items = (await trx('subscription_items').where({ subscription_id: s.id }).orderBy('product_id')) as Record<string, unknown>[];
      const a = await trx('addresses').where({ id: s.address_id }).first();
      // Cannot happen while the books are right; if they are not, stop here rather than send goods nobody paid for.
      const money = Math.max(0, toPaise(String(s.amount_paid)) - toPaise(String(s.amount_used)));
      if (items.reduce((t, it) => t + mulQty(toPaise(String(it.unit_price)), Number(it.quantity)), 0) > money) {
        await trx('subscriptions').where({ id: s.id }).update({ status: 'COMPLETED', next_date: null, ...(await this.toWallet(trx, s, money)) });
        Log.error('plan.balance_short', { sub: String(s.sub_number) });
        await this.notify.send({ userId: s.user_id, type: 'plan.refund', title: 'प्लान के पैसे पूरे हो गए', body: `${String(s.plan_name_hi)}: बचे ₹${fromPaise(money)} आपके वॉलेट में`, linkUrl: `/mera/plans/${s.sub_number}`, channels: ['IN_APP', 'PUSH'], dedupeKey: `plan:${s.sub_number}:done` }, trx);
        return null;
      }
      const done = Number(s.deliveries_done) + 1;
      const last = done >= Number(s.deliveries_total);
      const advance = async (usedPaise: number): Promise<void> => {
        const used = toPaise(String(s.amount_used)) + usedPaise;
        const left = Math.max(0, toPaise(String(s.amount_paid)) - used);
        await trx('subscriptions').where({ id: s.id }).update({
          deliveries_done: done,
          amount_used: fromPaise(used),
          next_date: last ? null : PlansService.addDays(today, Number(s.every_days)),
          status: last ? 'COMPLETED' : 'ACTIVE',
          ...(last ? await this.toWallet(trx, s, left) : {}),
        });
        if (last && left > 0) await this.notify.send({ userId: s.user_id, type: 'plan.refund', title: 'प्लान पूरा हुआ — बचे पैसे वॉलेट में', body: `${String(s.plan_name_hi)}: ₹${fromPaise(left)} आपके वॉलेट में आ गए`, linkUrl: '/mera/wallet', channels: ['IN_APP', 'PUSH'], dedupeKey: `plan:${s.sub_number}:done` }, trx);
      };
      const orderNo = await (async () => {
        await trx.raw('INSERT INTO order_counters (ymd, seq) VALUES (?, LAST_INSERT_ID(1)) ON DUPLICATE KEY UPDATE seq = LAST_INSERT_ID(seq + 1)', [istYmd()]);
        return makeOrderNumber(istYmd(), Number(((await trx.raw('SELECT LAST_INSERT_ID() AS seq')) as [{ seq: number }[]])[0][0].seq));
      })();

      // Each item on its own savepoint: what is out of stock is skipped, the rest still goes.
      const sent: Record<string, unknown>[] = [];
      const skipped: string[] = [];
      for (const it of items) {
        const p = await trx('products as p').leftJoin('suppliers as su', 'su.id', 'p.supplier_id').where('p.id', Number(it.product_id)).first('p.id', 'p.is_available', 'p.mrp', 'p.tax_rate', trx.raw('COALESCE(su.name_hi, su.name) AS supplier_name'));
        if (!p || Number(p.is_available) !== 1) {
          skipped.push(String(it.name_hi ?? it.name));
          continue;
        }
        try {
          await trx.transaction(async (sp) => this.inventory.reserveForOrder(sp, [{ productId: Number(it.product_id), quantity: Number(it.quantity), itemType: 'PRODUCT', label: String(it.name_hi ?? it.name) }], orderNo, s.user_id));
          sent.push({ ...it, _p: p });
        } catch {
          skipped.push(String(it.name_hi ?? it.name));
        }
      }
      const village = a?.village_id ? await trx('villages').where({ id: a.village_id }).first('name', 'name_hi') : null;
      const villageName = village ? (village.name_hi ?? village.name) : null;
      if (!sent.length || !a) {
        await advance(0);
        await this.notify.send({ userId: s.user_id, type: 'plan.skipped', title: 'आज की प्लान डिलीवरी नहीं जा सकी', body: `${String(s.plan_name_hi)}: ${skipped.join(', ') || 'सामान'} अभी नहीं है — इसके पैसे प्लान में जमा रहेंगे`, linkUrl: `/mera/plans/${s.sub_number}`, channels: ['IN_APP', 'PUSH'], dedupeKey: `plan:${s.sub_number}:${today}:${String(s.slot)}:skip` }, trx);
        return { orderNo: null, s };
      }
      const total = sent.reduce((t, it) => t + mulQty(toPaise(String(it.unit_price)), Number(it.quantity)), 0);
      const slotLabel = await this.slotLabel(s.slot as PlanSlot);
      const by = await this.settings.str(s.slot === 'MORNING' ? 'plan_morning_by' : 'plan_evening_by', s.slot === 'MORNING' ? '10:00' : '20:00');
      const [orderId] = await trx('orders').insert({
        order_number: orderNo,
        customer_id: s.user_id,
        address_id: a.id,
        order_type: 'DELIVERY',
        status: 'CONFIRMED',
        items_total: fromPaise(total),
        delivery_fee: '0.00', // owner: plan deliveries are free
        visiting_charge: '0.00',
        discount: '0.00',
        wallet_used: '0.00',
        grand_total: fromPaise(total),
        payment_method: 'PLAN',
        payment_status: 'PAID',
        ship_name: a.receiver_name,
        ship_phone: a.phone,
        ship_line1: a.line1,
        ship_landmark: a.landmark,
        ship_village: villageName,
        ship_lat: a.latitude,
        ship_lng: a.longitude,
        customer_note: `प्लान ${s.sub_number} · डिलीवरी ${done}/${String(s.deliveries_total)}`,
        slot_label: slotLabel,
        promised_by: `${today} ${by}:00`,
        subscription_id: s.id,
        confirmed_at: trx.fn.now(),
      });
      const store = (await trx('settings').whereIn('key', ['center_lat', 'center_lng', 'store_pin_source']).select('key', 'value')) as { key: string; value: string }[];
      const sv = (k: string): string | null => store.find((r) => r.key === k)?.value || null;
      await trx('order_location_snapshots').insert({
        order_id: orderId,
        pin_lat: a.latitude,
        pin_lng: a.longitude,
        pin_source: a.pin_source ?? null,
        pin_confirmed_at: a.pin_confirmed_at ?? null,
        confirmed_for_order: 0,
        address_text: [a.line1, a.landmark, villageName].filter(Boolean).join(', ').slice(0, 600),
        village_id: a.village_id ?? null,
        locality_id: a.locality_id ?? null,
        approach_point_id: await this.location.verifiedApproachFor(a.id, trx),
        pickup_lat: sv('center_lat'),
        pickup_lng: sv('center_lng'),
        pickup_source: sv('store_pin_source') ?? 'SETTINGS',
      });
      await trx('order_items').insert(
        sent.map((it) => {
          const p = it._p as Record<string, unknown>;
          return {
            order_id: orderId,
            product_id: it.product_id,
            item_type: 'PRODUCT',
            product_name: it.name,
            product_name_hi: it.name_hi,
            supplier_name: p.supplier_name ?? null,
            unit: it.unit,
            unit_value: it.unit_value,
            unit_price: it.unit_price, // the price locked when the plan was bought
            mrp: p.mrp ?? it.unit_price,
            tax_rate: p.tax_rate ?? 0,
            quantity: it.quantity,
            line_total: fromPaise(mulQty(toPaise(String(it.unit_price)), Number(it.quantity))),
            prescription_required: 0,
          };
        }),
      );
      await trx('order_status_logs').insert({ order_id: orderId, from_status: null, to_status: 'CONFIRMED', changed_by: s.user_id, actor_role: 'SYSTEM', note: `plan ${s.sub_number}` });
      await trx('payments').insert({ order_id: orderId, method: 'PLAN', status: 'PAID', amount: fromPaise(total), amount_received: fromPaise(total), paid_at: trx.fn.now() });
      await advance(total);
      const when = istClock();
      await this.notify.send({ userId: s.user_id, type: 'order.placed', title: 'आज की प्लान डिलीवरी', body: `${orderNo} · ${String(s.plan_name_hi)} · ${slotLabel}${skipped.length ? ` · आज नहीं: ${skipped.join(', ')}` : ''} · ${when}`, linkUrl: `/mera/order/${orderNo}`, channels: ['IN_APP', 'PUSH'], dedupeKey: `order:${orderNo}:placed` }, trx);
      await this.notify.sendToPermission('orders.view_all', { type: 'order.placed', title: 'प्लान डिलीवरी', body: `${orderNo} · ${String(a.receiver_name ?? 'ग्राहक')} · ${villageName ?? ''} · ${slotLabel} · ${when}`, linkUrl: `/admin/orders/${orderNo}`, channels: ['IN_APP'], dedupeKey: `order:${orderNo}:placed` }, trx);
      return { orderNo, s };
    });
    if (out?.orderNo) {
      try {
        this.events.orderConfirmed(out.orderNo); // into the rider pool like any confirmed order
      } catch (e) {
        Log.warn('plans.realtime_failed', { err: String(e) });
      }
    }
    return out?.orderNo ?? null;
  }

  /**
   * C180 — money of a plan that has ended goes to the wallet by itself. Returns the columns for the caller's update.
   * A plan that still waits in the old refund queue keeps waiting there: that sum is not paid twice.
   */
  private async toWallet(trx: Knex.Transaction, s: SubRow, paise: number): Promise<Record<string, unknown>> {
    if (paise <= 0) return {};
    await this.wallet.credit(trx, Number(s.user_id), paise, 'ORDER_REFUND', String(s.sub_number), 'प्लान के बचे पैसे');
    if (s.refund_status === 'PENDING') return {};
    return { refund_due: fromPaise(toPaise(String(s.refund_due)) + paise), refund_status: 'DONE', refund_method: 'WALLET', refunded_at: trx.fn.now() };
  }

  /** A plan delivery that will not happen gives its value back to the plan (and to the refund if the plan has ended). */
  private async orderVoided(trx: Knex.Transaction, orderId: number): Promise<void> {
    {
      const o = await trx('orders').where({ id: orderId, payment_method: 'PLAN' }).first('id', 'order_number', 'subscription_id', 'grand_total', 'payment_status');
      const orderNumber = String(o?.order_number ?? '');
      if (!o?.subscription_id || o.payment_status !== 'PAID') return;
      const s = (await trx('subscriptions').where({ id: o.subscription_id }).forUpdate().first()) as SubRow | undefined;
      if (!s) return;
      const back = toPaise(String(o.grand_total));
      const used = Math.max(0, toPaise(String(s.amount_used)) - back);
      const closed = s.status === 'CANCELLED' || s.status === 'COMPLETED';
      await trx('orders').where({ id: o.id }).update({ payment_status: 'REFUNDED' });
      await trx('payments').where({ order_id: o.id, method: 'PLAN' }).update({ status: 'REFUNDED', refund_amount: String(o.grand_total), refunded_at: trx.fn.now(), refund_ref: `PLAN ${String(s.sub_number)}` });
      await trx('subscriptions').where({ id: s.id }).update({
        amount_used: fromPaise(used),
        ...(closed ? await this.toWallet(trx, s, back) : {}),
      });
      if (closed) await this.notify.send({ userId: s.user_id, type: 'plan.refund', title: 'प्लान के पैसे वॉलेट में', body: `${orderNumber} नहीं पहुँचा — ₹${fromPaise(back)} आपके वॉलेट में लौटाए गए`, linkUrl: '/mera/wallet', channels: ['IN_APP', 'PUSH'], dedupeKey: `plan:${orderNumber}:back` }, trx);
    }
  }

  /** Plans nobody paid for within 2 hours close quietly (after one last look at the gateway). */
  async sweepUnpaid(): Promise<number> {
    const old = (await this.db('subscriptions').where({ status: 'PENDING_PAYMENT' }).where('created_at', '<', this.db.raw('NOW() - INTERVAL 10 MINUTE')).orderBy('id').limit(20).select('sub_number', 'created_at')) as { sub_number: string; created_at: Date }[];
    let n = 0;
    for (const s of old) {
      const paid = await this.payments.externalReconcile(s.sub_number).catch(() => false);
      if (paid) continue;
      if (Date.now() - new Date(s.created_at).getTime() > 2 * 3600_000) {
        n += await this.db('subscriptions').where({ sub_number: s.sub_number, status: 'PENDING_PAYMENT' }).update({ status: 'EXPIRED' });
      }
    }
    return n;
  }

  // ───────────────────────── view ─────────────────────────

  async view(id: number, withDeliveries = false, withCustomer = false): Promise<SubscriptionView> {
    const s = (await this.db('subscriptions').where({ id }).first()) as SubRow;
    const items = (await this.db('subscription_items').where({ subscription_id: id }).orderBy('id')) as Record<string, unknown>[];
    const d = (v: unknown): string | null => (v === null || v === undefined ? null : ymdOf(v));
    const ts = (v: unknown): string | null => (v === null || v === undefined ? null : v instanceof Date ? v.toISOString() : String(v));
    const view: SubscriptionView = {
      subNumber: s.sub_number,
      planId: Number(s.plan_id),
      planNameHi: String(s.plan_name_hi),
      planNameEn: (s.plan_name_en as string | null) ?? null,
      period: s.period as SubscriptionView['period'],
      slot: s.slot as PlanSlot,
      slotLabel: await this.slotLabel(s.slot as PlanSlot),
      status: s.status as SubscriptionView['status'],
      deliveriesTotal: Number(s.deliveries_total),
      deliveriesDone: Number(s.deliveries_done),
      everyDays: Number(s.every_days),
      startDate: d(s.start_date) ?? '',
      nextDate: d(s.next_date),
      perDelivery: String(s.per_delivery_amount),
      amountTotal: String(s.amount_total),
      amountPaid: String(s.amount_paid),
      amountUsed: String(s.amount_used),
      refundDue: String(s.refund_due),
      refundStatus: s.refund_status as SubscriptionView['refundStatus'],
      refundMethod: (s.refund_method as 'WALLET' | 'MANUAL' | null) ?? null,
      refundReference: withCustomer ? ((s.refund_reference as string | null) ?? null) : null,
      createdAt: ts(s.created_at) ?? '',
      cancelledAt: ts(s.cancelled_at),
      items: items.map((i) => ({ productId: Number(i.product_id), name: String(i.name), nameHi: (i.name_hi as string | null) ?? null, unit: (i.unit as string | null) ?? null, unitValue: i.unit_value === null ? null : String(i.unit_value), unitPrice: String(i.unit_price), quantity: Number(i.quantity) })),
      balance: fromPaise(Math.max(0, toPaise(String(s.amount_paid)) - toPaise(String(s.amount_used)))),
      pendingChange: null,
    };
    if (s.status === 'ACTIVE') {
      const pc = (await this.db('subscription_changes').where({ subscription_id: id, status: 'PENDING_PAYMENT' }).orderBy('id', 'desc').first('change_number', 'extra_amount')) as { change_number: string; extra_amount: string } | undefined;
      view.pendingChange = pc ? { number: pc.change_number, extra: String(pc.extra_amount) } : null;
    }
    if (withDeliveries) {
      const os = (await this.db('orders').where({ subscription_id: id }).orderBy('id', 'desc').limit(60).select('order_number', 'status', 'placed_at', 'grand_total')) as Record<string, unknown>[];
      view.deliveries = os.map((o) => ({ orderNumber: String(o.order_number), status: String(o.status), placedAt: ts(o.placed_at) ?? '', total: String(o.grand_total) }));
    }
    if (withCustomer) {
      const u = (await this.db('users').where({ id: s.user_id }).first('name')) as { name: string | null } | undefined;
      const v = (await this.db('addresses as a').leftJoin('villages as v', 'v.id', 'a.village_id').where('a.id', Number(s.address_id)).first('v.name_hi', 'v.name')) as { name_hi: string | null; name: string | null } | undefined;
      view.customer = { id: Number(s.user_id), name: u?.name ?? null, village: v?.name_hi ?? v?.name ?? null };
    }
    return view;
  }
}
