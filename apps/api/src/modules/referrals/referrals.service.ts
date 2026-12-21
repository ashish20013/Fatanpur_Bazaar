import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type { Knex } from 'knex';
import { KNEX } from '../../database/knex.provider';
import { Log } from '../../common/logger';
import { fromPaise, toPaise } from '../../common/utils/money';
import { hmacSha256 } from '../../common/utils/hash';
import { localPhone } from '../../common/utils/phone';
import { AppError } from '../../common/errors';
import { ENV, type Env } from '../../config/config.module';
import { AuditService } from '../audit/audit.service';
import type { MyReferrals, ReferralFunnel, ReferralRow, ReferralStage } from '@fb/shared-types';
import type { AuthUser } from '../../common/types';
import { decideReferral } from '../../domain/referral';
import { SettingsService } from '../settings/settings.service';
import { WalletService } from '../wallet/wallet.service';
import { NotificationService } from '../notifications/notification.service';
import { OrderStateService, type TransitionCtx } from '../orders/order-state.service';
import { OrderEvents } from '../orders/order-events';

/** A22 Referral.check on DELIVERED/COMPLETED — every anti-abuse guard, then credit in the same trx. */
@Injectable()
export class ReferralsService implements OnModuleInit {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    private readonly settings: SettingsService,
    private readonly wallet: WalletService,
    private readonly notify: NotificationService,
    private readonly state: OrderStateService,
    private readonly events: OrderEvents,
    @Inject(ENV) private readonly env: Env,
    private readonly audit: AuditService,
  ) {}

  onModuleInit(): void {
    this.state.registerHook({ name: 'referral', after: (c) => this.onTransition(c) });
    // COD orders are born CONFIRMED (no transition) — the placement announces them
    this.events.onOrderConfirmed((no) => {
      void this.db('orders').where({ order_number: no }).first('id', 'customer_id').then((o) => (o ? this.firstOrder(this.db, Number(o.id), Number(o.customer_id)) : undefined)).catch((e: unknown) => Log.warn('referral.first_order_failed', { error: String(e) }));
    });
  }

  /** The referred friend's first confirmed order — once (guarded update), however it got confirmed. */
  private async firstOrder(db: Knex | Knex.Transaction, orderId: number, customerId: number): Promise<void> {
    const r = await db('referrals').where({ referred_id: customerId }).whereNull('first_order_id').first('id', 'referrer_id');
    if (!r) return;
    const n = await db('referrals').where({ id: r.id }).whereNull('first_order_id').update({ first_order_id: orderId, first_order_at: db.fn.now() });
    if (n === 1) await this.event(db, r.referrer_id, customerId, 'FIRST_ORDER', orderId);
  }

  private async onTransition(ctx: TransitionCtx): Promise<void> {
    // v2 P8b — the funnel's FIRST_ORDER step: the referred friend's first order that got confirmed
    if (ctx.to === 'CONFIRMED') return this.firstOrder(ctx.trx, ctx.order.id, ctx.order.customer_id);
    if (ctx.to !== 'DELIVERED' && ctx.to !== 'COMPLETED') return;
    // v2 P8b — DELIVERED step (the first one only), recorded even when rewards are switched off
    const seen = await ctx.trx('referrals').where({ referred_id: ctx.order.customer_id }).whereNull('delivered_at').first('id', 'referrer_id');
    if (seen) {
      await ctx.trx('referrals').where({ id: seen.id }).update({ delivered_at: ctx.trx.fn.now() });
      await this.event(ctx.trx, seen.referrer_id, ctx.order.customer_id, 'DELIVERED', ctx.order.id);
    }
    // Two switches: the owner's feature flag (does Refer & earn exist at all — v2 P2.2) and the
    // admin's business switch `referral_enabled` (are rewards being paid right now).
    if (!(await this.settings.feature('referral')) || !(await this.settings.bool('referral_enabled', true))) return;
    const { trx, order } = ctx;
    const ref = await trx('referrals').where({ referred_id: order.customer_id }).whereNull('reward_issued_at').forUpdate().first();
    if (!ref) return;
    const [{ n }] = (await trx('orders').where({ customer_id: order.customer_id }).whereIn('status', ['DELIVERED', 'COMPLETED']).count({ n: '*' })) as { n: number }[];
    const customer = await trx('users').where({ id: order.customer_id }).first('phone_verified');
    const referrerSession = await trx('auth_sessions').where({ user_id: ref.referrer_id }).orderBy('id').first('ip_address');
    const addr = await trx('addresses').where({ id: order.address_id }).first('line1', 'village_id');
    const sameAddress = addr ? Boolean(await trx('addresses').where({ user_id: ref.referrer_id, line1: addr.line1, village_id: addr.village_id }).first('id')) : false;
    const [{ today }] = (await trx('referrals').whereRaw('DATE(reward_issued_at) = CURDATE()').count({ today: '*' })) as { today: number }[];
    const payment = await trx('payments').where({ order_id: order.id }).first('status');
    const decision = decideReferral({
      referral: ref,
      customerId: order.customer_id,
      deliveredCount: Number(n),
      paymentStatus: payment?.status ?? order.payment_status,
      payable: String(order.final_grand_total ?? order.grand_total),
      minOrder: await this.settings.str('referral_min_order', '199.00'),
      phoneVerified: Number(customer?.phone_verified) === 1,
      referrerSignupIp: referrerSession?.ip_address ?? null,
      sameAddress,
      rewardsToday: Number(today),
      dailyCap: await this.settings.int('referral_daily_cap', 3),
    });
    if (decision.action === 'FLAG') {
      await trx('referrals').where({ id: ref.id }).update({ is_flagged: 1, flag_reason: decision.why.slice(0, 120) });
      await this.event(trx, ref.referrer_id, ref.referred_id, 'FLAGGED', order.id);
      await this.notify.sendToPermission('customers.manage', { type: 'referral.flagged', title: 'रेफ़रल जाँच के लिए रुका', body: decision.why.slice(0, 120), linkUrl: '/admin/referrals?status=FLAGGED', channels: ['IN_APP'], dedupeKey: `refflag:${ref.id}` }, trx);
      Log.info('referral.flagged', { referralId: ref.id, why: decision.why });
      return;
    }
    if (decision.action !== 'REWARD') return;
    const amount = await this.settings.money('referral_reward', 1000);
    await this.wallet.credit(trx, ref.referrer_id, amount, 'REFERRAL_REWARD', order.order_number, 'रेफ़रल इनाम');
    await trx('referrals').where({ id: ref.id }).update({ reward_amount: fromPaise(amount), reward_issued_at: trx.fn.now() });
    await this.event(trx, ref.referrer_id, ref.referred_id, 'REWARDED', order.id);
    await this.notify.send({ userId: ref.referrer_id, type: 'referral.reward', title: 'रेफ़रल इनाम मिला 🎉', body: `आपके दोस्त का पहला ऑर्डर पहुँच गया — ₹${Number(fromPaise(amount))} आपके वॉलेट में।`, channels: ['IN_APP', 'PUSH'], dedupeKey: `ref:${ref.id}` }, trx);
  }

  private async event(trx: Knex | Knex.Transaction, referrerId: number, referredId: number | null, event: string, orderId: number | null): Promise<void> {
    const u = await trx('users').where({ id: referrerId }).first('referral_code');
    await trx('referral_events').insert({ code: u?.referral_code ?? '-', referrer_id: referrerId, referred_id: referredId, event, order_id: orderId });
  }

  /**
   * v2 P8b — an invite link was opened (`/r/CODE`). Public, so: format check, a live referrer, Refer & earn on,
   * and one count per address per code per day (the address only as a keyed hash). Never says who the referrer is.
   */
  async open(code: string, ip: string, ua: string, source: 'WEB' | 'APP'): Promise<{ valid: boolean }> {
    if (!/^[A-Z2-9]{6,12}$/.test(code) || !(await this.settings.feature('referral'))) return { valid: false };
    const r = await this.db('users').where({ referral_code: code, status: 'ACTIVE' }).first('id');
    if (!r) return { valid: false };
    const ipHash = hmacSha256(ip, this.env.APP_SECRET);
    const dup = await this.db('referral_events').where({ code, ip_hash: ipHash, event: 'LINK_OPEN' }).whereRaw('created_at >= NOW() - INTERVAL 1 DAY').first('id');
    if (!dup) await this.db('referral_events').insert({ code, referrer_id: r.id, event: 'LINK_OPEN', source, ip_hash: ipHash, ua_hash: ua ? hmacSha256(ua.slice(0, 300), this.env.APP_SECRET) : null });
    return { valid: true };
  }

  private stage(r: Record<string, unknown>): ReferralStage {
    if (r.reward_issued_at) return 'REWARDED';
    if (r.rejected_at) return 'REJECTED';
    if (Number(r.is_flagged) === 1) return 'FLAGGED';
    if (r.delivered_at) return 'DELIVERED';
    if (r.first_order_id) return 'ORDERED';
    return 'SIGNED_UP';
  }

  /** The customer's own invite page: code, link, reward, how far each friend got (first name only). */
  async mine(u: AuthUser): Promise<MyReferrals> {
    const me = await this.db('users').where({ id: u.id }).first('referral_code');
    const code = (me?.referral_code as string | null) ?? null;
    const site = this.env.APP_URL || '';
    const rows = (await this.db('referrals as r').join('users as b', 'b.id', 'r.referred_id').where('r.referrer_id', u.id).orderBy('r.id', 'desc').limit(100)
      .select('r.*', 'b.name as friend')) as Record<string, unknown>[];
    const opens = code ? Number(((await this.db('referral_events').where({ code, event: 'LINK_OPEN' }).count({ n: '*' }).first()) as { n: number }).n) : 0;
    const earned = rows.reduce((a, r) => a + (r.reward_amount ? toPaise(r.reward_amount as string) : 0), 0);
    return {
      code,
      link: code && site ? `${site.replace(/\/$/, '')}/r/${code}` : null,
      reward: fromPaise(await this.settings.money('referral_reward', 1000)),
      minOrder: await this.settings.str('referral_min_order', '199.00'),
      counts: { opens, signups: rows.length, ordered: rows.filter((r) => r.first_order_id).length, rewarded: rows.filter((r) => r.reward_issued_at).length },
      earned: fromPaise(earned),
      friends: rows.map((r) => ({ name: String(r.friend ?? '').trim().split(/\s+/)[0] || 'दोस्त', joinedAt: new Date(r.created_at as string).toISOString(), stage: this.stage(r) })),
    };
  }

  /** Admin: each step's count in the last `days`, money paid, top referrers. */
  async funnel(days: number): Promise<ReferralFunnel> {
    const rows = (await this.db('referral_events').whereRaw('created_at >= NOW() - INTERVAL ? DAY', [days]).groupBy('event').select('event').count({ n: '*' })) as { event: string; n: number }[];
    const order = ['LINK_OPEN', 'SIGNUP', 'FIRST_ORDER', 'DELIVERED', 'REWARDED', 'FLAGGED'] as const;
    const paid = (await this.db('referrals').whereRaw('reward_issued_at >= NOW() - INTERVAL ? DAY', [days]).sum({ v: 'reward_amount' }).first()) as { v: string | null };
    const top = (await this.db('referrals as r').join('users as a', 'a.id', 'r.referrer_id').whereRaw('r.created_at >= NOW() - INTERVAL ? DAY', [days]).groupBy('a.id', 'a.name').select('a.id', 'a.name').count({ signups: '*' })
      .select(this.db.raw('SUM(r.reward_issued_at IS NOT NULL) AS rewarded')).orderBy('signups', 'desc').limit(10)) as { id: number; name: string | null; signups: number; rewarded: number }[];
    return {
      days,
      steps: order.map((e) => ({ event: e, count: Number(rows.find((r) => r.event === e)?.n ?? 0) })),
      paid: fromPaise(toPaise(paid?.v ?? 0)),
      top: top.map((t) => ({ userId: Number(t.id), name: t.name, signups: Number(t.signups), rewarded: Number(t.rewarded) })),
    };
  }

  /** Admin: every referral with how far it got. */
  async list(status: string | undefined, page: number): Promise<ReferralRow[]> {
    const q = this.db('referrals as r').join('users as a', 'a.id', 'r.referrer_id').join('users as b', 'b.id', 'r.referred_id').leftJoin('orders as o', 'o.id', 'r.first_order_id')
      .orderBy('r.id', 'desc').limit(50).offset((page - 1) * 50)
      .select('r.*', 'a.name as a_name', 'a.phone as a_phone', 'a.referral_code as a_code', 'b.name as b_name', 'b.phone as b_phone', 'o.order_number')
      .select(this.db.raw("(SELECT COUNT(*) FROM referral_events e WHERE e.code = a.referral_code AND e.event = 'LINK_OPEN') AS opens"));
    if (status === 'FLAGGED') q.where('r.is_flagged', 1).whereNull('r.reward_issued_at').whereNull('r.rejected_at');
    else if (status === 'REWARDED') q.whereNotNull('r.reward_issued_at');
    else if (status === 'PENDING') q.whereNull('r.reward_issued_at').where('r.is_flagged', 0);
    const rows = (await q) as Record<string, unknown>[];
    const iso = (d: unknown): string | null => (d ? new Date(d as string).toISOString() : null);
    return rows.map((r) => ({
      id: Number(r.id),
      referrer: { id: Number(r.referrer_id), name: (r.a_name as string | null) ?? null, phone: r.a_phone ? localPhone(String(r.a_phone)) : null, code: (r.a_code as string | null) ?? null },
      referred: { id: Number(r.referred_id), name: (r.b_name as string | null) ?? null, phone: r.b_phone ? localPhone(String(r.b_phone)) : null },
      source: (r.source as string | null) ?? null,
      createdAt: iso(r.created_at)!,
      firstOrder: (r.order_number as string | null) ?? null,
      deliveredAt: iso(r.delivered_at),
      reward: (r.reward_amount as string | null) ?? null,
      rewardedAt: iso(r.reward_issued_at),
      stage: this.stage(r),
      flagReason: (r.flag_reason as string | null) ?? null,
      linkOpens: Number(r.opens ?? 0),
    }));
  }

  /** A flagged referral that is not genuine: never paid; the referrer is not told the reason. */
  async reject(id: number, actor: AuthUser, note: string, ip: string): Promise<void> {
    if (note.trim().length < 3) throw new AppError('VALIDATION_FAILED', {}, { field: 'note' });
    await this.db.transaction(async (trx) => {
      const ref = await trx('referrals').where({ id, is_flagged: 1 }).whereNull('reward_issued_at').whereNull('rejected_at').forUpdate().first();
      if (!ref) throw new AppError('NOT_FOUND');
      await trx('referrals').where({ id }).update({ rejected_at: trx.fn.now(), rejected_by: actor.id });
      await this.event(trx, ref.referrer_id, ref.referred_id, 'REJECTED', null);
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'referral.reject', entityType: 'referral', entityId: id, reason: note, ip }, trx);
    });
  }

  async flagged(): Promise<unknown[]> {
    return this.db('referrals as r').join('users as a', 'a.id', 'r.referrer_id').join('users as b', 'b.id', 'r.referred_id').where('r.is_flagged', 1).whereNull('r.reward_issued_at').select('r.id', 'a.name as referrer', 'b.name as referred', 'r.created_at as createdAt');
  }

  /** Admin approves a flagged referral → pay it (still only once). */
  async approve(id: number, actorId: number): Promise<void> {
    await this.db.transaction(async (trx) => {
      const ref = await trx('referrals').where({ id, is_flagged: 1 }).whereNull('reward_issued_at').forUpdate().first();
      if (!ref || ref.rejected_at) return;
      const amount = await this.settings.money('referral_reward', 1000);
      await this.wallet.credit(trx, ref.referrer_id, amount, 'REFERRAL_REWARD', `ref:${id}`, 'रेफ़रल इनाम (मंज़ूर)', actorId);
      await trx('referrals').where({ id }).update({ reward_amount: fromPaise(amount), reward_issued_at: trx.fn.now(), is_flagged: 0 });
      await this.event(trx, ref.referrer_id, ref.referred_id, 'REWARDED', null);
      await this.audit.log({ actorId: actorId, actorRole: 'ADMIN', action: 'referral.approve', entityType: 'referral', entityId: id }, trx);
    });
  }
}
