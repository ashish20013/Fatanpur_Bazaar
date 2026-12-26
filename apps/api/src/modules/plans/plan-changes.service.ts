import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type { Knex } from 'knex';
import type { PlanChangeQuote, PlanSettle, SubscriptionView } from '@fb/shared-types';
import { KNEX } from '../../database/knex.provider';
import { ENV, type Env } from '../../config/config.module';
import { conflict, notFound, rule } from '../../common/errors';
import { Log } from '../../common/logger';
import { fromPaise, mulQty, toPaise } from '../../common/utils/money';
import { moneyNumber } from '../../common/utils/money-number';
import { istDate } from '../../common/utils/time';
import type { AuthUser } from '../../common/types';
import { AuditService } from '../audit/audit.service';
import { CronService } from '../jobs/cron.service';
import { NotificationService } from '../notifications/notification.service';
import { PaymentsService } from '../payments/payments.service';
import { WalletService } from '../wallet/wallet.service';
import { PlansService } from './plans.service';

export type ChangeItem = { productId: number; quantity: number };
type Line = { productId: number; quantity: number; unitPrice: string; name: string; nameHi: string | null; unit: string | null; unitValue: string | null; today: boolean };
type Sub = { id: number; sub_number: string; user_id: number; status: string; deliveries_total: number; deliveries_planned: number | null; deliveries_done: number; amount_paid: string; amount_used: string; amount_total: string; next_date: Date | string | null };
type Worked = { lines: Line[]; per: number; remaining: number; balance: number; extra: number; fewer: number };

export const CHANGE_PREFIX = 'PC-';

/**
 * C180 (owner 25 Dec) — the customer changes his running plan: adds, removes, more or less of anything. It counts from
 * the next delivery that has not been made yet.
 *
 *  • Price: what is already in the plan keeps its locked price. New goods, or more of something than before, go at
 *    today's price — otherwise a price that rose in between could be bought for a month at the old one.
 *  • Money: less than before → the difference stays in the plan and reaches the wallet when it ends. More than the plan
 *    holds → he pays the difference (wallet or online), or lets the money run for fewer deliveries.
 *  • An online change waits as PENDING_PAYMENT; the plan stays as it was until the gateway says the money came.
 */
@Injectable()
export class PlanChangesService implements OnModuleInit {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    @Inject(ENV) private readonly env: Env,
    private readonly plans: PlansService,
    private readonly payments: PaymentsService,
    private readonly wallet: WalletService,
    private readonly audit: AuditService,
    private readonly notify: NotificationService,
    private readonly cron: CronService,
  ) {}

  onModuleInit(): void {
    this.payments.registerExternal(CHANGE_PREFIX, (ref, id, amt) => this.captured(ref, id, amt));
    this.cron.register({ name: 'plans:changes-unpaid', schedule: { every: true }, run: async () => `${await this.sweep()} closed` });
  }

  /** The new list priced against the plan as it stands. Reads through `trx`, so under a lock it is exact. */
  private async work(trx: Knex, s: Sub, items: ChangeItem[]): Promise<Worked> {
    if (s.status !== 'ACTIVE') throw conflict('यह प्लान अभी चालू नहीं है', undefined, 'This plan is not running');
    const old = new Map(((await trx('subscription_items').where({ subscription_id: s.id })) as Record<string, unknown>[]).map((r) => [Number(r.product_id), r]));
    const fresh = items.filter((i) => i.quantity > Number(old.get(i.productId)?.quantity ?? 0));
    const goods = new Map((await this.plans.goods({ ids: fresh.map((i) => i.productId) })).map((g) => [g.productId, g]));
    const gone = fresh.filter((i) => !goods.has(i.productId));
    if (gone.length) {
      const names = gone.map((i) => String(old.get(i.productId)?.name_hi ?? old.get(i.productId)?.name ?? '')).filter(Boolean);
      throw rule(`${names.join(', ') || 'यह सामान'} अभी नहीं बढ़ सकता — स्टॉक में नहीं है`, undefined, 'That item cannot be added right now — not in stock');
    }
    const lines = items.map((i): Line => {
      const g = goods.get(i.productId);
      if (g) return { productId: i.productId, quantity: i.quantity, unitPrice: g.unitPrice, name: g.name, nameHi: g.nameHi, unit: g.unit, unitValue: g.unitValue, today: true };
      const o = old.get(i.productId)!;
      return { productId: i.productId, quantity: i.quantity, unitPrice: String(o.unit_price), name: String(o.name), nameHi: (o.name_hi as string | null) ?? null, unit: (o.unit as string | null) ?? null, unitValue: o.unit_value === null ? null : String(o.unit_value), today: false };
    });
    const per = lines.reduce((t, l) => t + mulQty(toPaise(l.unitPrice), l.quantity), 0);
    const remaining = Math.max(0, Number(s.deliveries_planned ?? s.deliveries_total) - Number(s.deliveries_done));
    const balance = Math.max(0, toPaise(String(s.amount_paid)) - toPaise(String(s.amount_used)));
    return { lines, per, remaining, balance, extra: Math.max(0, per * remaining - balance), fewer: Math.min(remaining, Math.floor(balance / per)) };
  }

  private async own(db: Knex, userId: number, subNo: string, lock = false): Promise<Sub> {
    const q = db('subscriptions').where({ sub_number: subNo, user_id: userId });
    if (lock) q.forUpdate();
    const s = (await q.first()) as Sub | undefined;
    if (!s) throw notFound();
    return s;
  }

  async quote(userId: number, subNo: string, items: ChangeItem[]): Promise<PlanChangeQuote> {
    const s = await this.own(this.db, userId, subNo);
    const w = await this.work(this.db, s, items);
    return {
      perDelivery: fromPaise(w.per),
      remaining: w.remaining,
      balance: fromPaise(w.balance),
      extra: fromPaise(w.extra),
      fewer: w.fewer,
      leftAtEnd: fromPaise(Math.max(0, w.balance - w.per * w.remaining)),
      nextDate: s.next_date === null ? null : s.next_date instanceof Date ? istDate(s.next_date) : String(s.next_date).slice(0, 10),
      lines: w.lines.map((l) => ({ productId: l.productId, quantity: l.quantity, unitPrice: l.unitPrice, today: l.today })),
    };
  }

  /** `extra` = the sum on his screen; if it moved meanwhile he sees the new one first and nothing is changed. */
  async change(actor: AuthUser, subNo: string, b: { items: ChangeItem[]; settle: PlanSettle; extra: string }, ip: string): Promise<{ subscription: SubscriptionView; payChange: string | null }> {
    const r = await this.db.transaction(async (trx) => {
      const s = await this.own(trx, actor.id, subNo, true);
      const w = await this.work(trx, s, b.items);
      if (w.extra !== toPaise(b.extra)) throw conflict('हिसाब बदल गया है — नई रक़म देखकर दोबारा सेव करें', undefined, 'The amount has changed — please check the new one and save again');
      const settle: PlanSettle = w.extra === 0 ? 'NONE' : b.settle;
      if (settle === 'NONE' && w.extra > 0) throw rule(`₹${fromPaise(w.extra)} और चाहिए — कैसे देना है चुनें`, undefined, `₹${fromPaise(w.extra)} more is needed — choose how to pay`);
      if (settle === 'FEWER' && w.fewer < 1) throw rule('इतने पैसे में एक डिलीवरी भी नहीं होगी — लिस्ट घटाएँ या पैसे जोड़ें', undefined, 'The money left does not cover even one delivery');
      // an older unpaid change is dropped: only his newest wish counts
      await trx('subscription_changes').where({ subscription_id: s.id, status: 'PENDING_PAYMENT' }).update({ status: 'EXPIRED' });
      const number = await moneyNumber(trx, 'PC');
      const [id] = await trx('subscription_changes').insert({ change_number: number, subscription_id: s.id, items_json: JSON.stringify(w.lines), per_delivery: fromPaise(w.per), settle, extra_amount: fromPaise(w.extra), status: 'PENDING_PAYMENT' });
      if (settle === 'ONLINE') return { sid: s.id, payChange: number };
      if (settle === 'WALLET') await this.wallet.debit(trx, s.user_id, w.extra, 'ORDER_PAYMENT', subNo, 'प्लान में सामान बढ़ाया', actor.id);
      await this.apply(trx, s, Number(id), w.lines, w.per, settle === 'WALLET' ? w.extra : 0, settle === 'FEWER' ? w.fewer : w.remaining);
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'plan.items_change', entityType: 'subscription', entityId: s.id, after: { number, perDelivery: fromPaise(w.per), extra: fromPaise(w.extra), settle }, ip }, trx);
      return { sid: s.id, payChange: null };
    });
    return { subscription: await this.plans.view(r.sid, true), payChange: r.payChange };
  }

  private async apply(trx: Knex.Transaction, s: Sub, changeId: number, lines: Line[], per: number, added: number, remaining: number): Promise<void> {
    const before = await trx('subscription_items').where({ subscription_id: s.id }).select('product_id', 'quantity', 'unit_price');
    await trx('subscription_items').where({ subscription_id: s.id }).delete();
    await trx('subscription_items').insert(lines.map((l) => ({ subscription_id: s.id, product_id: l.productId, name: l.name, name_hi: l.nameHi, unit: l.unit, unit_value: l.unitValue, unit_price: l.unitPrice, quantity: l.quantity })));
    await trx('subscriptions').where({ id: s.id }).update({
      per_delivery_amount: fromPaise(per),
      deliveries_total: Number(s.deliveries_done) + remaining,
      amount_paid: fromPaise(toPaise(String(s.amount_paid)) + added),
      amount_total: fromPaise(toPaise(String(s.amount_total)) + added),
    });
    await trx('subscription_changes').where({ id: changeId }).update({ status: 'APPLIED', applied_at: trx.fn.now(), before_json: JSON.stringify(before) });
  }

  async pay(userId: number, number: string, client: 'web' | 'app'): Promise<unknown> {
    const c = (await this.db('subscription_changes as c').join('subscriptions as s', 's.id', 'c.subscription_id').where({ 'c.change_number': number, 's.user_id': userId }).first('c.status', 'c.extra_amount', 's.sub_number')) as { status: string; extra_amount: string; sub_number: string } | undefined;
    if (!c) throw notFound();
    if (c.status !== 'PENDING_PAYMENT') throw conflict('यह बदलाव अब खुला नहीं है', undefined, 'This change is no longer open');
    const back = client === 'app' ? `/pay/done?o=${encodeURIComponent(c.sub_number)}` : `/mera/plans/${encodeURIComponent(c.sub_number)}?check=1`;
    return this.payments.externalSession({ ref: number, amount: String(c.extra_amount), userId, returnUrl: `${this.env.APP_URL}${back}` });
  }

  /** "I paid" for a change — asks the gateway, never the browser. */
  async check(userId: number, subNo: string): Promise<void> {
    const s = await this.own(this.db, userId, subNo);
    const open = (await this.db('subscription_changes').where({ subscription_id: s.id }).whereIn('status', ['PENDING_PAYMENT', 'EXPIRED']).where({ settle: 'ONLINE' }).orderBy('id', 'desc').limit(2).pluck('change_number')) as string[];
    for (const n of open) await this.payments.externalReconcile(n).catch((e) => Log.warn('plan_change.reconcile_failed', { err: String(e) }));
  }

  /** The gateway took the money: the change is made if it is still open, otherwise the money goes to the wallet. */
  private async captured(number: string, gatewayPaymentId: string | null, amountPaise: number | null): Promise<void> {
    await this.db.transaction(async (trx) => {
      const c = (await trx('subscription_changes').where({ change_number: number }).first()) as Record<string, unknown> | undefined;
      if (!c) return;
      const s = (await trx('subscriptions').where({ id: Number(c.subscription_id) }).forUpdate().first()) as Sub;
      const now = (await trx('subscription_changes').where({ id: Number(c.id) }).forUpdate().first()) as { status: string; extra_amount: string; items_json: string | Line[]; per_delivery: string };
      if (!(await this.payments.firstSeen(trx, number, gatewayPaymentId, amountPaise))) return;
      if (!gatewayPaymentId && now.status === 'APPLIED') return;
      const owed = toPaise(String(now.extra_amount));
      const got = amountPaise ?? owed;
      if (now.status !== 'PENDING_PAYMENT' || s.status !== 'ACTIVE' || got < owed) {
        if (got > 0) await this.wallet.credit(trx, s.user_id, got, 'ORDER_REFUND', s.sub_number, 'प्लान का बदलाव नहीं हो सका: पैसा वापस');
        if (now.status === 'PENDING_PAYMENT') await trx('subscription_changes').where({ id: Number(c.id) }).update({ status: 'EXPIRED', gateway_payment_id: gatewayPaymentId });
        await this.notify.send({ userId: s.user_id, type: 'plan.refund', title: 'पैसा वॉलेट में लौटाया', body: `प्लान का बदलाव नहीं हो सका — ₹${fromPaise(got)} आपके वॉलेट में`, linkUrl: `/mera/plans/${s.sub_number}`, channels: ['IN_APP', 'PUSH'] }, trx);
        return;
      }
      if (got > owed) await this.wallet.credit(trx, s.user_id, got - owed, 'ORDER_REFUND', s.sub_number, 'प्लान: ज़्यादा आया पैसा वापस');
      const lines = (typeof now.items_json === 'string' ? JSON.parse(now.items_json) : now.items_json) as Line[];
      const remaining = Math.max(0, Number(s.deliveries_planned ?? s.deliveries_total) - Number(s.deliveries_done));
      await this.apply(trx, s, Number(c.id), lines, toPaise(String(now.per_delivery)), owed, remaining);
      await trx('subscription_changes').where({ id: Number(c.id) }).update({ gateway_payment_id: gatewayPaymentId });
      await this.notify.send({ userId: s.user_id, type: 'plan.changed', title: 'प्लान बदल गया', body: 'नया सामान अगली डिलीवरी से आएगा', linkUrl: `/mera/plans/${s.sub_number}`, channels: ['IN_APP', 'PUSH'], dedupeKey: `plan-change:${number}` }, trx);
    });
  }

  /** Changes nobody paid for within 2 hours are dropped, after a last look at the gateway. */
  private async sweep(): Promise<number> {
    const old = (await this.db('subscription_changes').where({ status: 'PENDING_PAYMENT' }).where('created_at', '<', this.db.raw('NOW() - INTERVAL 2 HOUR')).limit(20).select('id', 'change_number')) as { id: number; change_number: string }[];
    let n = 0;
    for (const c of old) {
      if (await this.payments.externalReconcile(c.change_number).catch(() => false)) continue;
      n += await this.db('subscription_changes').where({ id: c.id, status: 'PENDING_PAYMENT' }).update({ status: 'EXPIRED' });
    }
    return n;
  }
}
