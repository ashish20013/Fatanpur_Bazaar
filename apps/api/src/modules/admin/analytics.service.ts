import { Inject, Injectable } from '@nestjs/common';
import type { Knex } from 'knex';
import { KNEX } from '../../database/knex.provider';
import { fromPaise, toPaise } from '../../common/utils/money';

export const BREAKDOWNS = ['product', 'seller', 'village', 'rider', 'customer', 'hour', 'day'] as const;
export type Breakdown = (typeof BREAKDOWNS)[number];

export interface BreakdownRow {
  key: string;
  label: string;
  orders: number;
  qty: number | null;
  amount: string;
  /** rider: kamai + COD collected; customer: last 4 digits only */
  extra?: Record<string, string | number | null>;
}

const DONE = ['DELIVERED', 'COMPLETED'];
const ORDER_AMOUNT = 'COALESCE(o.final_grand_total, o.grand_total)';
const LINE_AMOUNT = 'COALESCE(oi.final_line_total, oi.line_total)';
const LINE_QTY = 'COALESCE(oi.final_quantity, oi.quantity)';

/**
 * v2 P4b — sales analytics ("kisne / kitna / kab", product · seller · gaon · rider-wise) and the
 * finance dashboard (MASTER §9). Delivered/completed orders only for sales; money by when it moved.
 * Read-only SQL, all grouped in the DB (no row-by-row loops), capped at 200 rows.
 */
@Injectable()
export class AnalyticsService {
  constructor(@Inject(KNEX) private readonly db: Knex) {}

  private done(from: string, to: string): Knex.QueryBuilder {
    return this.db('orders as o').whereIn('o.status', DONE).whereRaw('DATE(o.placed_at) BETWEEN ? AND ?', [from, to]);
  }

  async breakdown(by: Breakdown, from: string, to: string): Promise<{ by: Breakdown; from: string; to: string; rows: BreakdownRow[]; totals: { orders: number; amount: string } }> {
    const raw = this.db.raw.bind(this.db);
    let rows: Record<string, unknown>[];
    if (by === 'product' || by === 'seller') {
      const q = this.done(from, to).join('order_items as oi', 'oi.order_id', 'o.id').where('oi.is_removed', 0);
      if (by === 'product') {
        // by id only: orders keep the name of their day, so a renamed product was split into two lines
        q.groupBy('oi.product_id').select('oi.product_id as k', raw('MAX(COALESCE(oi.product_name_hi, oi.product_name)) as label'));
      } else {
        // a line with no seller is the default shop (C79)
        q.groupBy(raw('COALESCE(oi.seller_id, 0)')).select(raw('COALESCE(oi.seller_id, 0) as k'), raw("MAX(COALESCE(oi.seller_name, 'Fatanpur Bazaar')) as label"));
      }
      rows = await q.select(raw('COUNT(DISTINCT o.id) as orders'), raw(`SUM(${LINE_QTY}) as qty`), raw(`SUM(${LINE_AMOUNT}) as amount`)).orderBy('amount', 'desc').limit(200);
    } else if (by === 'rider') {
      rows = await this.done(from, to)
        .join('delivery_assignments as da', function () {
          this.on('da.order_id', '=', 'o.id').andOnVal('da.status', '=', 'DELIVERED');
        })
        .leftJoin('users as u', 'u.id', 'da.rider_id')
        .groupBy('da.rider_id', 'u.name')
        .select('da.rider_id as k', raw("COALESCE(u.name, CONCAT('Rider #', da.rider_id)) as label"), raw('COUNT(DISTINCT o.id) as orders'), raw(`SUM(${ORDER_AMOUNT}) as amount`), raw('SUM(da.earning) as earning'), raw('SUM(da.cod_collected) as cod'))
        .orderBy('orders', 'desc')
        .limit(200);
    } else {
      const q = this.done(from, to);
      if (by === 'village') q.groupBy('o.ship_village').select(raw("COALESCE(o.ship_village, '—') as k"), raw("COALESCE(o.ship_village, '—') as label"));
      if (by === 'customer') q.leftJoin('users as u', 'u.id', 'o.customer_id').groupBy('o.customer_id', 'u.name', 'u.phone').select('o.customer_id as k', raw("COALESCE(u.name, '—') as label"), raw("IF(u.phone LIKE '91%', RIGHT(u.phone, 4), NULL) as last4"));
      if (by === 'hour') q.groupBy(raw('HOUR(o.placed_at)')).select(raw('HOUR(o.placed_at) as k'), raw("LPAD(HOUR(o.placed_at), 2, '0') as label"));
      if (by === 'day') q.groupBy(raw('DATE(o.placed_at)')).select(raw("DATE_FORMAT(o.placed_at, '%Y-%m-%d') as k"), raw("DATE_FORMAT(o.placed_at, '%Y-%m-%d') as label"));
      q.select(raw('COUNT(*) as orders'), raw(`SUM(${ORDER_AMOUNT}) as amount`));
      rows = await (by === 'hour' || by === 'day' ? q.orderBy('k') : q.orderBy('amount', 'desc')).limit(200);
    }
    const out: BreakdownRow[] = rows.map((r): BreakdownRow => ({
      key: String(r.k),
      label: by === 'hour' ? `${r.label}:00–${String((Number(r.k) + 1) % 24).padStart(2, '0')}:00` : String(r.label),
      orders: Number(r.orders),
      qty: r.qty === undefined || r.qty === null ? null : Number(r.qty),
      amount: money(r.amount),
      ...(by === 'rider'
        ? { extra: { earning: money(r.earning), cod: money(r.cod) } as Record<string, string | number | null> }
        : by === 'customer'
          ? { extra: { last4: (r.last4 as string | null) ?? null } as Record<string, string | number | null> }
          : {}),
    }));
    const [tot] = (await this.done(from, to).select(raw('COUNT(*) as orders'), raw(`SUM(${ORDER_AMOUNT}) as amount`))) as { orders: number; amount: string | null }[];
    return { by, from, to, rows: out, totals: { orders: Number(tot?.orders ?? 0), amount: money(tot?.amount) } };
  }

  /** Finance dashboard: money in (by when it was received), money back, money still waiting. */
  async finance(from: string, to: string): Promise<{
    from: string;
    to: string;
    collected: { method: string; payments: number; amount: string }[];
    refunds: { route: string; payments: number; amount: string }[];
    pending: Record<'upiToVerify' | 'refundQueue' | 'codNotMarked' | 'onlineUnpaid', { count: number; amount: string }>;
    sales: { orders: number; items: string; deliveryFees: string; discounts: string; walletUsed: string; total: string };
    wallet: { type: string; source: string; entries: number; amount: string }[];
    byDay: { date: string; COD: string; GATEWAY: string; UPI: string; refunds: string }[];
  }> {
    const raw = this.db.raw.bind(this.db);
    const RECEIVED = 'COALESCE(p.amount_received, p.amount_final, p.amount)';
    const [collected, refunds, upi, queue, cod, online, sales, wallet, inDays, outDays] = await Promise.all([
      this.db('payments as p').whereNotNull('p.paid_at').whereRaw('DATE(p.paid_at) BETWEEN ? AND ?', [from, to]).groupBy('p.method').select('p.method', raw('COUNT(*) as n'), raw(`SUM(${RECEIVED}) as amount`)),
      this.db('payments as p').whereNotNull('p.refunded_at').whereRaw('DATE(p.refunded_at) BETWEEN ? AND ?', [from, to])
        .groupBy('route').select(raw("CASE WHEN p.refund_ref = 'WALLET' THEN 'WALLET' WHEN p.method = 'GATEWAY' AND p.refund_ref LIKE 'rf-%' THEN 'GATEWAY' ELSE 'MANUAL' END as route"), raw('COUNT(*) as n'), raw('SUM(p.refund_amount) as amount')),
      this.db('payments as p').where('p.status', 'AWAITING_VERIFICATION').first(raw('COUNT(*) as n'), raw(`SUM(${RECEIVED}) as amount`)),
      this.db('payments as p').where('p.status', 'REFUND_PENDING').first(raw('COUNT(*) as n'), raw(`SUM(${RECEIVED} - p.refund_amount) as amount`)),
      this.db('orders as o').where('o.payment_method', 'COD').whereIn('o.status', DONE).whereNot('o.payment_status', 'PAID').first(raw('COUNT(*) as n'), raw(`SUM(${ORDER_AMOUNT}) as amount`)),
      this.db('orders as o').where('o.payment_method', 'GATEWAY').where('o.payment_status', 'PENDING').whereNotIn('o.status', ['CANCELLED', 'REJECTED', 'PAYMENT_FAILED']).first(raw('COUNT(*) as n'), raw(`SUM(${ORDER_AMOUNT}) as amount`)),
      this.done(from, to).first(
        raw('COUNT(*) as n'),
        raw('SUM(COALESCE(o.final_items_total, o.items_total)) as items'),
        raw('SUM(o.delivery_fee + o.visiting_charge) as fees'),
        raw('SUM(o.discount) as discounts'),
        raw('SUM(o.wallet_used) as wallet'),
        raw(`SUM(${ORDER_AMOUNT}) as total`),
      ),
      this.db('wallet_transactions').whereRaw('DATE(created_at) BETWEEN ? AND ?', [from, to]).groupBy('type', 'source').select('type', 'source', raw('COUNT(*) as n'), raw('SUM(amount) as amount')).orderBy('type').orderBy('source'),
      this.db('payments as p').whereNotNull('p.paid_at').whereRaw('DATE(p.paid_at) BETWEEN ? AND ?', [from, to]).groupBy('d', 'p.method').select(raw("DATE_FORMAT(p.paid_at, '%Y-%m-%d') as d"), 'p.method', raw(`SUM(${RECEIVED}) as amount`)),
      this.db('payments as p').whereNotNull('p.refunded_at').whereRaw('DATE(p.refunded_at) BETWEEN ? AND ?', [from, to]).groupBy('d').select(raw("DATE_FORMAT(p.refunded_at, '%Y-%m-%d') as d"), raw('SUM(p.refund_amount) as amount')),
    ]);
    const days = new Map<string, { date: string; COD: number; GATEWAY: number; UPI: number; refunds: number }>();
    const day = (d: string) => days.get(d) ?? days.set(d, { date: d, COD: 0, GATEWAY: 0, UPI: 0, refunds: 0 }).get(d)!;
    for (const r of inDays as { d: string; method: string; amount: string }[]) {
      const k = r.method === 'COD' || r.method === 'GATEWAY' || r.method === 'UPI' ? r.method : 'UPI';
      day(r.d)[k] += toPaise(money(r.amount));
    }
    for (const r of outDays as { d: string; amount: string }[]) day(r.d).refunds += toPaise(money(r.amount));
    const pend = (r: { n?: number; amount?: string | null } | undefined) => ({ count: Number(r?.n ?? 0), amount: money(r?.amount) });
    const s = sales as Record<string, string | number | null> | undefined;
    return {
      from,
      to,
      collected: (collected as { method: string; n: number; amount: string }[]).map((r) => ({ method: r.method, payments: Number(r.n), amount: money(r.amount) })),
      refunds: (refunds as { route: string; n: number; amount: string }[]).map((r) => ({ route: r.route, payments: Number(r.n), amount: money(r.amount) })),
      pending: { upiToVerify: pend(upi), refundQueue: pend(queue), codNotMarked: pend(cod), onlineUnpaid: pend(online) },
      sales: { orders: Number(s?.n ?? 0), items: money(s?.items), deliveryFees: money(s?.fees), discounts: money(s?.discounts), walletUsed: money(s?.wallet), total: money(s?.total) },
      wallet: (wallet as { type: string; source: string; n: number; amount: string }[]).map((r) => ({ type: r.type, source: r.source, entries: Number(r.n), amount: money(r.amount) })),
      byDay: [...days.values()].sort((a, b) => a.date.localeCompare(b.date)).map((d) => ({ date: d.date, COD: fromPaise(d.COD), GATEWAY: fromPaise(d.GATEWAY), UPI: fromPaise(d.UPI), refunds: fromPaise(d.refunds) })),
    };
  }
}

/** DECIMAL from the DB (string, number or null) → "123.45" — via paise, never float maths. */
function money(v: unknown): string {
  if (v === null || v === undefined || v === '') return '0.00';
  return fromPaise(toPaise(String(v)));
}

/** CSV that Excel opens in Hindi (BOM) and that cannot run a formula (CSV injection). */
export function toCsv(header: string[], rows: (string | number | null)[][]): string {
  const cell = (v: string | number | null): string => {
    let s = v === null || v === undefined ? '' : String(v);
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`;
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return '\uFEFF' + [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}
