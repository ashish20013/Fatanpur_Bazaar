import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type { Knex } from 'knex';
import type { WithdrawalHome, WithdrawalView } from '@fb/shared-types';
import { KNEX } from '../../database/knex.provider';
import { conflict, notFound, rule } from '../../common/errors';
import type { AuthUser } from '../../common/types';
import { fromPaise, toPaise } from '../../common/utils/money';
import { moneyNumber } from '../../common/utils/money-number';
import { openBank, sealBank } from '../../common/utils/secretbox';
import { notOwn } from '../../common/held-role';
import { AuditService } from '../audit/audit.service';
import { CronService } from '../jobs/cron.service';
import { NotificationService } from '../notifications/notification.service';
import { SettingsService } from '../settings/settings.service';
import { WalletService } from './wallet.service';

export type WithdrawDest = { method: 'BANK'; holder: string; account: string; ifsc: string } | { method: 'UPI'; holder: string; upi: string };
type Row = { id: number; request_number: string; user_id: number; amount: string; method: 'BANK' | 'UPI'; dest_enc: string | null; dest_hint: string; status: WithdrawalView['status']; reference: string | null; note: string | null; created_at: Date; handled_at: Date | null; name?: string | null };

/**
 * C181 (owner 25 Dec) — wallet money in the customer's own bank. He asks; the sum leaves the wallet at once, so it
 * cannot be spent twice; the owner sends it from his bank and writes the reference. Refused or withdrawn → it is back.
 *
 *  • Rewards and cashback cannot be cashed: they are for shopping. They stop counting once an order that used the
 *    wallet has really been delivered (placing and cancelling an order does not turn a reward into cash).
 *  • Partners (rider, worker…) are paid through Partner payouts, never here: the same balance must not go out twice.
 *  • One open request at a time.
 */
@Injectable()
export class WithdrawalsService implements OnModuleInit {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    private readonly wallet: WalletService,
    private readonly settings: SettingsService,
    private readonly audit: AuditService,
    private readonly notify: NotificationService,
    private readonly cron: CronService,
  ) {}

  onModuleInit(): void {
    this.cron.register({ name: 'withdrawals:late', schedule: { everyMinutes: 60 }, run: async () => `${await this.lateAlerts()} late` });
  }

  private async available(db: Knex, userId: number, balance: number): Promise<number> {
    const w = await db('wallets').where({ user_id: userId }).first('id');
    if (!w) return 0;
    const sum = async (q: Knex.QueryBuilder): Promise<number> => toPaise(String(((await q) as { s: string | null }[])[0]?.s ?? '0'));
    const bonus = await sum(db('wallet_transactions').where({ wallet_id: w.id, type: 'CREDIT' }).whereIn('source', ['REFERRAL_REWARD', 'CASHBACK']).sum({ s: 'amount' }));
    if (!bonus) return balance;
    const spent = await sum(db('orders').where({ customer_id: userId }).whereIn('status', ['DELIVERED', 'COMPLETED']).sum({ s: 'wallet_used' }));
    return Math.max(0, balance - Math.max(0, bonus - spent));
  }

  private view(r: Row): WithdrawalView {
    return { number: r.request_number, amount: String(r.amount), method: r.method, hint: r.dest_hint, status: r.status, reference: r.reference, note: r.note, createdAt: r.created_at.toISOString(), handledAt: r.handled_at?.toISOString() ?? null };
  }

  async home(u: AuthUser): Promise<WithdrawalHome> {
    const on = u.role === 'CUSTOMER' && (await this.settings.bool('wallet_withdraw_enabled', true));
    const rows = (await this.db('wallet_withdrawals').where({ user_id: u.id }).orderBy('id', 'desc').limit(20)) as Row[];
    return { enabled: on, min: fromPaise(await this.settings.money('wallet_withdraw_min', 1000)), available: fromPaise(on ? await this.available(this.db, u.id, await this.wallet.balance(u.id)) : 0), items: rows.map((r) => this.view(r)) };
  }

  async request(u: AuthUser, amount: string, dest: WithdrawDest, ip: string): Promise<WithdrawalView> {
    if (u.role !== 'CUSTOMER') throw rule('आपका पैसा साथी भुगतान से बैंक में आता है', undefined, 'Partners are paid through partner payouts');
    if (!(await this.settings.bool('wallet_withdraw_enabled', true))) throw rule('अभी बैंक में भेजने की सुविधा बंद है', undefined, 'Sending to the bank is switched off right now');
    const p = toPaise(amount);
    const min = await this.settings.money('wallet_withdraw_min', 1000);
    if (p < min) throw rule(`कम से कम ₹${fromPaise(min)} मंगा सकते हैं`, undefined, `The smallest amount is ₹${fromPaise(min)}`);
    // outside the transaction: inside it, two taps would each hold a shared lock and wait for the other
    await this.db.raw('INSERT IGNORE INTO wallets (user_id, balance) VALUES (?, 0)', [u.id]);
    const number = await this.db.transaction(async (trx) => {
      const w = (await trx('wallets').where({ user_id: u.id }).forUpdate().first('balance')) as { balance: string }; // two taps wait here
      if (await trx('wallet_withdrawals').where({ user_id: u.id, status: 'REQUESTED' }).first('id')) throw conflict('आपकी एक रिक्वेस्ट पहले से चल रही है', undefined, 'One request is already open');
      const can = await this.available(trx, u.id, toPaise(w.balance));
      if (p > can) throw rule(`बैंक में ₹${fromPaise(can)} तक मंगा सकते हैं — इनाम के पैसे सिर्फ़ ख़रीदारी में चलते हैं`, undefined, `Up to ₹${fromPaise(can)} can go to the bank — rewards are for shopping only`);
      const no = await moneyNumber(trx, 'WD');
      const hint = dest.method === 'BANK' ? `${dest.ifsc} ••${dest.account.slice(-4)}` : `UPI ••${dest.upi.slice(-6)}`;
      await trx('wallet_withdrawals').insert({ request_number: no, user_id: u.id, amount: fromPaise(p), method: dest.method, dest_enc: sealBank(JSON.stringify(dest)), dest_hint: hint });
      await this.wallet.debit(trx, u.id, p, 'WITHDRAWAL', no, 'बैंक में मंगाए', u.id);
      await this.audit.log({ actorId: u.id, actorRole: u.role, action: 'withdrawal.request', entityType: 'withdrawal', entityId: no, after: { amount: fromPaise(p), hint }, ip }, trx);
      return no;
    });
    await this.notify.sendToPermission('payments.refund', { type: 'withdrawal.request', title: 'वॉलेट का पैसा बैंक में भेजना है', body: `${number}: ₹${fromPaise(p)}`, linkUrl: '/admin/withdrawals', channels: ['IN_APP', 'PUSH'], dedupeKey: `wd:${number}` });
    return this.view((await this.db('wallet_withdrawals').where({ request_number: number }).first()) as Row);
  }

  private async back(trx: Knex.Transaction, r: Row, by: number, note: string): Promise<void> {
    await this.wallet.credit(trx, r.user_id, toPaise(String(r.amount)), 'WITHDRAWAL', r.request_number, note, by);
  }

  async cancel(u: AuthUser, number: string): Promise<WithdrawalView> {
    await this.db.transaction(async (trx) => {
      const r = (await trx('wallet_withdrawals').where({ request_number: number, user_id: u.id }).forUpdate().first()) as Row | undefined;
      if (!r) throw notFound();
      if (r.status !== 'REQUESTED') throw conflict('यह रिक्वेस्ट बंद हो चुकी है', undefined, 'This request is already closed');
      await trx('wallet_withdrawals').where({ id: r.id }).update({ status: 'CANCELLED', handled_at: trx.fn.now() });
      await this.back(trx, r, u.id, 'बैंक की रिक्वेस्ट वापस ली');
    });
    return this.view((await this.db('wallet_withdrawals').where({ request_number: number }).first()) as Row);
  }

  // ── admin ──
  async list(open: boolean): Promise<WithdrawalView[]> {
    const q = this.db('wallet_withdrawals as w').join('users as u', 'u.id', 'w.user_id').select('w.*', 'u.name').limit(100);
    if (open) q.where({ 'w.status': 'REQUESTED' }).orderBy('w.id');
    else q.whereNot({ 'w.status': 'REQUESTED' }).orderBy('w.id', 'desc');
    return ((await q) as Row[]).map((r) => ({ ...this.view(r), customer: { id: r.user_id, name: r.name ?? null }, waitingHours: Math.floor((Date.now() - r.created_at.getTime()) / 3600_000) }));
  }

  /** The full account, only for the person who pays; every look is on record. */
  async dest(number: string, actor: AuthUser, ip: string): Promise<WithdrawDest> {
    const r = (await this.db('wallet_withdrawals').where({ request_number: number }).first()) as Row | undefined;
    const plain = openBank(r?.dest_enc);
    if (!r || !plain) throw notFound();
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'withdrawal.view_account', entityType: 'withdrawal', entityId: number, ip });
    return JSON.parse(plain) as WithdrawDest;
  }

  async decide(number: string, b: { paid: true; reference: string } | { paid: false; reason: string }, actor: AuthUser, ip: string): Promise<void> {
    await this.db.transaction(async (trx) => {
      const r = (await trx('wallet_withdrawals').where({ request_number: number }).forUpdate().first()) as Row | undefined;
      if (!r) throw notFound();
      notOwn(actor, r.user_id);
      if (r.status !== 'REQUESTED') throw conflict('यह रिक्वेस्ट पहले ही बंद हो चुकी है', undefined, 'This request is already closed');
      await trx('wallet_withdrawals').where({ id: r.id }).update({ status: b.paid ? 'PAID' : 'REJECTED', reference: b.paid ? b.reference : null, note: b.paid ? null : b.reason, handled_by: actor.id, handled_at: trx.fn.now() });
      if (!b.paid) await this.back(trx, r, actor.id, 'बैंक में नहीं भेजा जा सका: पैसा वापस');
      await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: b.paid ? 'withdrawal.paid' : 'withdrawal.reject', entityType: 'withdrawal', entityId: number, after: b.paid ? { amount: r.amount, reference: b.reference } : { amount: r.amount, reason: b.reason }, ip }, trx);
      await this.notify.send({ userId: r.user_id, type: 'withdrawal.done', title: b.paid ? 'पैसा आपके खाते में भेज दिया' : 'पैसा बैंक में नहीं भेजा जा सका', body: b.paid ? `₹${r.amount} · ${r.dest_hint} · UTR ${b.reference}` : `${b.reason} — ₹${r.amount} आपके वॉलेट में वापस`, linkUrl: '/mera/wallet', channels: ['IN_APP', 'PUSH'], dedupeKey: `wd:${number}:done` }, trx);
    });
  }

  /** Waiting longer than `payout_alert_hours` (48): one alert each. */
  private async lateAlerts(): Promise<number> {
    const hours = await this.settings.int('payout_alert_hours', 48);
    const rows = (await this.db('wallet_withdrawals').where({ status: 'REQUESTED' }).whereNull('late_alert_at').where('created_at', '<', this.db.raw('NOW() - INTERVAL ? HOUR', [hours])).select('id', 'request_number', 'amount')) as Row[];
    for (const r of rows) {
      await this.notify.sendToPermission('payments.refund', { type: 'withdrawal.late', title: '⚠️ वॉलेट का पैसा अभी नहीं भेजा', body: `${r.request_number}: ₹${r.amount} — ${hours} घंटे से ज़्यादा हो गए`, linkUrl: '/admin/withdrawals', channels: ['IN_APP', 'PUSH'], dedupeKey: `wd:${r.request_number}:late` });
      await this.db('wallet_withdrawals').where({ id: r.id }).update({ late_alert_at: this.db.fn.now() });
    }
    return rows.length;
  }
}
