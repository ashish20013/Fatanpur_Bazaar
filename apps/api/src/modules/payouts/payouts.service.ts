import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type { Knex } from 'knex';
import type { PayoutBank, PayoutDue, PayoutInput, PayoutRecord, SellerMoney, SellerStatementRow } from '@fb/shared-types';
import { holdsRole, notOwn } from '../../common/held-role';
import { KNEX } from '../../database/knex.provider';
import { AppError, conflict, notFound } from '../../common/errors';
import type { AuthUser } from '../../common/types';
import { fromPaise, toPaise } from '../../common/utils/money';
import { openBank } from '../../common/utils/secretbox';
import { AuditService } from '../audit/audit.service';
import { CronService } from '../jobs/cron.service';
import { NotificationService } from '../notifications/notification.service';
import { OrderStateService } from '../orders/order-state.service';
import { SettingsService } from '../settings/settings.service';
import { WalletService } from '../wallet/wallet.service';

const iso = (d: unknown): string => (d instanceof Date ? d.toISOString() : new Date(String(d)).toISOString());
const rupees = (p: number): string => `₹${(p / 100).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;

/**
 * v2 P7b — partner money (A41, C60, C146). The owner pays shops and riders himself from the bank, within 24–48 h
 * of the work. The system keeps the books and reminds:
 *
 *   order DELIVERED → one SALE row per shop with a login (gross − commission% = net). Default shop: none.
 *   rider: the delivery earning is already credited to the rider's wallet (A17) — that balance is what is owed.
 *   "भेजना बाकी" = shops with unpaid rows + riders with a wallet balance, oldest first, REMIND / ALERT by age.
 *   "भेज दिया" {amount, method, UTR, date} → payouts row, shop rows marked paid / rider wallet PAYOUT debit,
 *   audit, and the partner is told.
 *
 * ⚠️ Money is integer paise in code, DECIMAL in the DB. Ledger rows are never edited except the payout link;
 * a correction is a new ADJUST row. The amount is checked against the server's own sum — never the client's.
 */
@Injectable()
export class PayoutsService implements OnModuleInit {
  constructor(
    @Inject(KNEX) private readonly db: Knex,
    private readonly settings: SettingsService,
    private readonly notify: NotificationService,
    private readonly audit: AuditService,
    private readonly wallet: WalletService,
    private readonly state: OrderStateService,
    private readonly cron: CronService,
  ) {}

  onModuleInit(): void {
    this.state.registerHook({
      name: 'seller-ledger',
      after: async ({ trx, order, to }) => {
        if (to === 'DELIVERED') await this.recordSales(trx, order.id);
      },
    });
    this.cron.register({ name: 'payouts:remind', schedule: { every: true }, run: () => this.remind() });
  }

  /** One SALE row per shop with a login in this order. Idempotent (unique kind+order+seller). */
  async recordSales(trx: Knex.Transaction, orderId: number): Promise<number> {
    const parts = (await trx('order_items as i')
      .join('sellers as s', 's.id', 'i.seller_id')
      .where({ 'i.order_id': orderId, 'i.is_removed': 0, 's.is_default': 0 })
      .whereNotNull('s.user_id')
      .groupBy('s.id', 's.commission_pct')
      .select('s.id', 's.commission_pct')
      .sum({ gross: this.db.raw('COALESCE(i.final_line_total, i.line_total)') })) as { id: number; commission_pct: string; gross: string }[];
    let n = 0;
    for (const p of parts) {
      const gross = toPaise(p.gross ?? 0);
      const pct = Number(p.commission_pct ?? 0);
      // Commission rounds to the paisa, half up; the shop gets the rest — the two always add to gross.
      const commission = Math.round((gross * Math.round(pct * 100)) / 10000);
      const r = await trx.raw('INSERT IGNORE INTO seller_ledger (seller_id, order_id, kind, gross, commission_pct, commission, net) VALUES (?, ?, ?, ?, ?, ?, ?)', [p.id, orderId, 'SALE', fromPaise(gross), pct.toFixed(2), fromPaise(commission), fromPaise(gross - commission)]);
      n += Number((r as [{ affectedRows: number }])[0]?.affectedRows ?? 0);
    }
    return n;
  }

  private async limits(): Promise<{ remind: number; alert: number }> {
    return { remind: await this.settings.int('payout_remind_hours', 24), alert: await this.settings.int('payout_alert_hours', 48) };
  }

  /** "भेजना बाकी" — every partner with money waiting, oldest first. */
  async dues(): Promise<PayoutDue[]> {
    const { remind, alert } = await this.limits();
    const shops = (await this.db('seller_ledger as l')
      .join('sellers as s', 's.id', 'l.seller_id')
      .whereNull('l.payout_id')
      .groupBy('s.id', 's.name', 's.bank_ifsc', 's.bank_last4')
      .select('s.id', 's.name', 's.bank_ifsc', 's.bank_last4')
      .sum({ due: 'l.net' })
      .count({ n: '*' })
      .min({ oldest: 'l.earned_at' })) as { id: number; name: string; due: string; n: number | string; oldest: Date; bank_ifsc: string | null; bank_last4: string | null }[];
    const riders = (await this.db('wallets as w')
      .join('users as u', 'u.id', 'w.user_id')
      .where(holdsRole('u', 'DELIVERY_BOY', 'WORKER', 'DOCTOR')) // v2 P9c-2 / P9d-2 — workers and doctors are paid like riders (wallet share)
      .where('w.balance', '>', 0)
      .select('u.id', 'u.name', 'w.balance as due', 'w.id as walletId')
      .select(
        this.db.raw(`(SELECT MIN(t.created_at) FROM wallet_transactions t WHERE t.wallet_id = w.id AND t.source = 'RIDER_EARNING'
          AND t.created_at > COALESCE((SELECT MAX(p.created_at) FROM wallet_transactions p WHERE p.wallet_id = w.id AND p.source = 'PAYOUT'), '1970-01-01')) AS oldest`),
        this.db.raw(`(SELECT COUNT(*) FROM wallet_transactions t WHERE t.wallet_id = w.id AND t.source = 'RIDER_EARNING'
          AND t.created_at > COALESCE((SELECT MAX(p.created_at) FROM wallet_transactions p WHERE p.wallet_id = w.id AND p.source = 'PAYOUT'), '1970-01-01')) AS n`),
      )) as { id: number; name: string; due: string; oldest: Date | null; n: number | string }[];
    const now = Date.now();
    const row = (party: PayoutDue['party'], id: number, name: string, due: string, n: number | string, oldest: Date | null, bank?: PayoutDue['bank']): PayoutDue => {
      const hours = oldest ? Math.floor((now - new Date(oldest).getTime()) / 3_600_000) : 0;
      return { party, partyId: Number(id), name, bank: bank ?? null, due: fromPaise(toPaise(due)), entries: Number(n), oldestAt: oldest ? iso(oldest) : null, hours, level: !oldest ? 'OK' : hours >= alert ? 'ALERT' : hours >= remind ? 'REMIND' : 'OK' };
    };
    return [...shops.filter((s) => toPaise(s.due) > 0).map((s) => row('SELLER', s.id, s.name, s.due, s.n, s.oldest, s.bank_last4 ? { ifsc: s.bank_ifsc ?? '', last4: s.bank_last4 } : null)), ...riders.map((r) => row('RIDER', r.id, r.name || `#${r.id}`, r.due, r.n, r.oldest))].sort((a, b) => b.hours - a.hours);
  }

  /** "भेज दिया" — record a bank (or UPI / cash) payment the admin has made. */
  async pay(input: PayoutInput, actor: AuthUser, ip: string): Promise<PayoutRecord> {
    const amount = toPaise(input.amount);
    if (amount <= 0) throw new AppError('VALIDATION_FAILED', {}, { field: 'amount' });
    const today = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
    if (input.paidOn > today) throw new AppError('VALIDATION_FAILED', {}, { field: 'paidOn' });
    const id = await this.db.transaction(async (trx) => {
      let userId: number | null;
      if (input.party === 'SELLER') {
        const s = await trx('sellers').where({ id: input.partyId }).forUpdate().first('id', 'name', 'user_id');
        if (!s) throw notFound();
        notOwn(actor, s.user_id as number | null);
        const rows = (await trx('seller_ledger').where({ seller_id: s.id }).whereNull('payout_id').forUpdate().select('id', 'net')) as { id: number; net: string }[];
        const due = rows.reduce((a, r) => a + toPaise(r.net), 0);
        // A shop is paid everything it is owed in one go; a changed total (a new sale meanwhile) is refused, not guessed.
        if (due <= 0) throw conflict('NOTHING_DUE');
        if (due !== amount) throw new AppError('BUSINESS_RULE', { reason: `बाकी अब ${rupees(due)} है — सूची ताज़ा करके दोबारा भरें` });
        userId = s.user_id ? Number(s.user_id) : null;
        const [pid] = await trx('payouts').insert({ party: 'SELLER', party_id: s.id, amount: fromPaise(amount), method: input.method, reference: input.reference?.trim().slice(0, 80) || null, paid_on: input.paidOn, note: input.note?.trim().slice(0, 255) || null, paid_by: actor.id });
        await trx('seller_ledger').whereIn('id', rows.map((r) => r.id)).update({ payout_id: pid });
        await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'payout.seller', entityType: 'seller', entityId: s.id, after: { payoutId: pid, amount: fromPaise(amount), method: input.method, entries: rows.length }, ip }, trx);
        await this.tell(trx, userId, amount, input, '/seller');
        return Number(pid);
      }
      if (input.party === 'RIDER') {
        const u = await trx('users').where({ id: input.partyId }).where(holdsRole('users', 'DELIVERY_BOY', 'WORKER', 'DOCTOR')).first('id', 'name');
        if (!u) throw notFound();
        notOwn(actor, u.id as number);
        // Wallet debit refuses more than the balance (it locks the wallet row).
        await this.wallet.debit(trx, u.id, amount, 'PAYOUT', null, `बैंक में भेजा${input.reference ? ` · ${input.reference.slice(0, 40)}` : ''}`, actor.id);
        const [pid] = await trx('payouts').insert({ party: 'RIDER', party_id: u.id, amount: fromPaise(amount), method: input.method, reference: input.reference?.trim().slice(0, 80) || null, paid_on: input.paidOn, note: input.note?.trim().slice(0, 255) || null, paid_by: actor.id });
        await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'payout.rider', entityType: 'rider', entityId: u.id, after: { payoutId: pid, amount: fromPaise(amount), method: input.method }, ip }, trx);
        await this.tell(trx, Number(u.id), amount, input, '/delivery');
        return Number(pid);
      }
      // WORKER payouts arrive with worker bookings (P9).
      throw new AppError('BUSINESS_RULE', { reason: 'वर्कर का भुगतान वर्कर बुकिंग के साथ (P9) आएगा' });
    });
    return (await this.history({ id }))[0]!;
  }

  private async tell(trx: Knex.Transaction, userId: number | null, amount: number, input: PayoutInput, link: string): Promise<void> {
    if (!userId) return;
    const how = input.method === 'CASH' ? 'नकद दिया गया' : `आपके बैंक में भेजा गया${input.reference ? ` (UTR ${input.reference.slice(0, 30)})` : ''}`;
    await this.notify.send({ userId, type: 'payout.sent', title: `${rupees(amount)} भेज दिए गए`, body: `${input.paidOn}: ${rupees(amount)} ${how}।`, linkUrl: link, channels: ['IN_APP', 'PUSH'] }, trx);
  }

  async history(f: { id?: number; party?: PayoutRecord['party']; partyId?: number; limit?: number } = {}): Promise<PayoutRecord[]> {
    const q = this.db('payouts as p')
      .join('users as a', 'a.id', 'p.paid_by')
      .leftJoin('sellers as s', function () {
        this.on('s.id', 'p.party_id').andOnVal('p.party', '=', 'SELLER');
      })
      .leftJoin('users as u', function () {
        this.on('u.id', 'p.party_id').andOnVal('p.party', '<>', 'SELLER');
      })
      .orderBy('p.id', 'desc')
      .limit(Math.min(f.limit ?? 50, 200))
      .select('p.*', 'a.name as paidByName', this.db.raw('COALESCE(s.name, u.name) AS partyName'));
    if (f.id) q.where('p.id', f.id);
    if (f.party) q.where('p.party', f.party);
    if (f.partyId) q.where('p.party_id', f.partyId);
    const rows = (await q) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: Number(r.id),
      party: r.party as PayoutRecord['party'],
      partyId: Number(r.party_id),
      name: String(r.partyName ?? ''),
      amount: String(r.amount),
      method: r.method as PayoutRecord['method'],
      reference: (r.reference as string | null) ?? null,
      paidOn: r.paid_on instanceof Date ? iso(new Date((r.paid_on as Date).getTime() + 5.5 * 3_600_000)).slice(0, 10) : String(r.paid_on).slice(0, 10),
      note: (r.note as string | null) ?? null,
      paidBy: String(r.paidByName ?? ''),
      createdAt: iso(r.created_at),
    }));
  }

  /** A shop's own statement (the shop's login only — the controller passes its own seller id). */
  async sellerMoney(sellerId: number): Promise<SellerMoney> {
    const s = await this.db('sellers').where({ id: sellerId }).first('commission_pct');
    const sales = (await this.db('seller_ledger as l').leftJoin('orders as o', 'o.id', 'l.order_id').where('l.seller_id', sellerId).orderBy('l.id', 'desc').limit(100)
      .select('l.kind', this.db.raw('COALESCE(o.order_number, l.ref) AS order_number'), 'l.gross', 'l.commission_pct', 'l.commission', 'l.net', 'l.earned_at', 'l.payout_id')) as Record<string, unknown>[];
    const pays = (await this.db('payouts').where({ party: 'SELLER', party_id: sellerId }).orderBy('id', 'desc').limit(50)) as Record<string, unknown>[];
    const due = (await this.db('seller_ledger').where({ seller_id: sellerId }).whereNull('payout_id').sum({ v: 'net' }).first()) as { v: string | null };
    const paid = (await this.db('payouts').where({ party: 'SELLER', party_id: sellerId }).sum({ v: 'amount' }).first()) as { v: string | null };
    const rows: SellerStatementRow[] = [
      ...sales.map((r) => ({ kind: r.kind as 'SALE' | 'ADJUST', orderNumber: (r.order_number as string) ?? null, gross: String(r.gross), commissionPct: String(r.commission_pct), commission: String(r.commission), net: String(r.net), at: iso(r.earned_at), paid: r.payout_id !== null, reference: null })),
      ...pays.map((p) => ({ kind: 'PAYOUT' as const, orderNumber: null, gross: '0.00', commissionPct: '0.00', commission: '0.00', net: String(p.amount), at: iso(p.created_at), paid: true, reference: (p.reference as string | null) ?? null })),
    ].sort((a, b) => (a.at < b.at ? 1 : -1));
    return { due: fromPaise(toPaise(due?.v ?? 0)), paidTotal: fromPaise(toPaise(paid?.v ?? 0)), commissionPct: String(s?.commission_pct ?? '0.00'), rows };
  }

  /** v2 P7c — the shop's bank, in full, for the payer only. Audited every time (who saw whose account). */
  async bank(sellerId: number, actor: AuthUser, ip: string): Promise<PayoutBank> {
    const s = await this.db('sellers').where({ id: sellerId }).first('id', 'bank_enc');
    if (!s) throw notFound();
    const plain = openBank(s.bank_enc);
    if (!plain) throw new AppError('BUSINESS_RULE', { reason: 'इस दुकान का बैंक खाता दर्ज नहीं है (या पढ़ा नहीं जा सका) — दुकान से दोबारा लें' });
    await this.audit.log({ actorId: actor.id, actorRole: actor.role, action: 'bank.view', entityType: 'seller', entityId: s.id, ip });
    return JSON.parse(plain) as PayoutBank;
  }

  /** The logged-in shop's statement; no linked shop → 404. */
  async myMoney(u: AuthUser): Promise<SellerMoney> {
    const s = await this.db('sellers').where({ user_id: u.id }).whereNot('status', 'ARCHIVED').first('id');
    if (!s) throw notFound();
    return this.sellerMoney(Number(s.id));
  }

  /** Cron: tell whoever pays (payouts.manage) — once a day per partner per level. */
  async remind(): Promise<string> {
    const day = new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
    let n = 0;
    for (const d of await this.dues()) {
      if (d.level === 'OK') continue;
      const red = d.level === 'ALERT';
      await this.notify.sendToPermission('payouts.manage', {
        type: red ? 'payout.alert' : 'payout.remind',
        title: red ? `🔴 ${d.hours} घंटे से भुगतान बाकी` : `भुगतान बाकी: ${d.name}`,
        body: `${d.name} (${d.party === 'SELLER' ? 'दुकान' : 'राइडर'}) — ₹${d.due}, ${d.hours} घंटे से`,
        linkUrl: '/admin/payouts',
        channels: red ? ['IN_APP', 'PUSH'] : ['IN_APP'],
        dedupeKey: `payout:${d.level}:${d.party}:${d.partyId}:${day}`,
      });
      n++;
    }
    return `reminded ${n}`;
  }
}
