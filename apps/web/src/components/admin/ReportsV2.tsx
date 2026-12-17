import Link from 'next/link';
import type { ReactNode } from 'react';
import type { SalesReport } from '@fb/shared-types';
import { authed } from '@/lib/data';
import { rupees } from '@/lib/format';
import { dict, type Lang } from '@/lib/i18n';
import { Badge, buttonClass } from '../ui';
import { StatCard, TableWrap, Td, Th } from './table';

const BYS = ['product', 'seller', 'village', 'rider', 'customer', 'hour', 'day'] as const;
type By = (typeof BYS)[number];
type Row = { key: string; label: string; orders: number; qty: number | null; amount: string; extra?: Record<string, string | null> };
type Breakdown = { rows: Row[]; totals: { orders: number; amount: string } };
type Finance = {
  collected: { method: string; payments: number; amount: string }[];
  refunds: { route: string; payments: number; amount: string }[];
  pending: Record<'upiToVerify' | 'refundQueue' | 'codNotMarked' | 'onlineUnpaid', { count: number; amount: string }>;
  sales: { orders: number; items: string; deliveryFees: string; discounts: string; walletUsed: string; total: string };
  wallet: { type: string; source: string; entries: number; amount: string }[];
  byDay: { date: string; COD: string; GATEWAY: string; UPI: string; refunds: string }[];
};

const ist = (d: Date): string => new Date(d.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10);
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const METHOD: Record<string, string> = { COD: 'COD', GATEWAY: 'Online (Cashfree)', UPI: 'UPI (UTR)' };

/**
 * v2 P4b — sales analytics ("kisne / kitna / kab" by product, shop, village, rider, customer, hour,
 * day) and the finance dashboard. Server-rendered: the filters are a plain GET form, the bars are
 * CSS widths, the export is a download link. No client JS on this page.
 */
export async function ReportsV2({ lang, base, sp }: { lang: Lang; base: string; sp: Record<string, string | undefined> }): Promise<ReactNode> {
  const t = dict(lang);
  const s = t.staff;
  const tab = sp.tab === 'finance' ? 'finance' : 'sales';
  const by: By = BYS.includes(sp.by as By) ? (sp.by as By) : 'product';
  const to = sp.to && DATE.test(sp.to) ? sp.to : ist(new Date());
  const from = sp.from && DATE.test(sp.from) ? sp.from : ist(new Date(Date.now() - 29 * 86400_000));
  const qs = (extra: Record<string, string>): string => new URLSearchParams({ tab, by, from, to, ...extra }).toString();
  const byLabel: Record<By, string> = { product: s.rByProduct, seller: s.rBySeller, village: s.rByVillage, rider: s.rByRider, customer: s.rByCustomer, hour: s.rByHour, day: s.rByDay };
  const tabCls = (on: boolean): string => `inline-flex min-h-11 items-center rounded-full border px-4 text-base no-underline ${on ? 'border-g-700 bg-g-700 font-semibold text-white' : 'border-line bg-white text-ink-2'}`;
  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">{s.reports}</h1>
      <nav className="flex flex-wrap gap-2" aria-label={s.reports}>
        <Link href={`${base}/reports?${qs({ tab: 'sales' })}`} className={tabCls(tab === 'sales')}>{s.rTabSales}</Link>
        <Link href={`${base}/reports?${qs({ tab: 'finance' })}`} className={tabCls(tab === 'finance')}>{s.rTabFinance}</Link>
      </nav>
      <form method="get" className="flex flex-wrap items-end gap-2 rounded-xl border border-line bg-card p-3">
        <input type="hidden" name="tab" value={tab} />
        <label className="grid gap-1 text-sm">{s.rFrom}<input type="date" name="from" defaultValue={from} className="h-11 rounded border border-line px-2 text-body" /></label>
        <label className="grid gap-1 text-sm">{s.rTo}<input type="date" name="to" defaultValue={to} className="h-11 rounded border border-line px-2 text-body" /></label>
        {tab === 'sales' ? (
          <label className="grid gap-1 text-sm">
            {s.rBy}
            <select name="by" defaultValue={by} className="h-11 rounded border border-line px-2 text-body">
              {BYS.map((b) => <option key={b} value={b}>{byLabel[b]}</option>)}
            </select>
          </label>
        ) : <input type="hidden" name="by" value={by} />}
        <button type="submit" className={buttonClass('primary', 'sm')}>{s.rShow}</button>
      </form>
      {tab === 'sales' ? await Sales({ lang, by, from, to, byLabel }) : await FinanceView({ lang, base, from, to })}
    </div>
  );
}

async function Sales({ lang, by, from, to, byLabel }: { lang: Lang; by: By; from: string; to: string; byLabel: Record<By, string> }): Promise<ReactNode> {
  const s = dict(lang).staff;
  const [b, legacy] = await Promise.all([
    authed<Breakdown>(`/admin/reports/breakdown?by=${by}&from=${from}&to=${to}`).catch(() => null),
    authed<SalesReport>(`/admin/reports/sales?from=${from}&to=${to}`).catch(() => null),
  ]);
  if (!b) return <p className="text-base text-danger">{s.rFinanceNoAccess.replace('payments.view', by === 'customer' ? 'customers.view' : 'reports.view')}</p>;
  const max = Math.max(1, ...b.rows.map((r) => Number(r.amount)));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-base font-semibold">{s.rTotal(b.totals.orders, rupees(b.totals.amount))}</p>
        <a href={`/api/bff/admin/reports/export?kind=sales-${by}&from=${from}&to=${to}`} className={buttonClass('secondary', 'sm')} download>{s.rExport}</a>
      </div>
      {b.rows.length ? (
        <TableWrap compact>
          <thead>
            <tr>
              <Th>{byLabel[by]}</Th>
              <Th align="right">{s.rOrders}</Th>
              {by === 'product' || by === 'seller' ? <Th align="right">{s.rQty}</Th> : null}
              <Th align="right">{s.rAmount}</Th>
              {by === 'rider' ? <><Th align="right">{s.rRiderEarning}</Th><Th align="right">{s.rCod}</Th></> : null}
            </tr>
          </thead>
          <tbody>
            {b.rows.map((r) => (
              <tr key={r.key}>
                <Td>
                  <span className="block">{r.label}{by === 'customer' && r.extra?.last4 ? <span className="text-ink-3"> · …{r.extra.last4}</span> : null}</span>
                  <span className="mt-1 block h-1.5 rounded-full bg-em-600" style={{ width: `${Math.max(2, Math.round((Number(r.amount) / max) * 100))}%` }} aria-hidden="true" />
                </Td>
                <Td align="right">{r.orders}</Td>
                {by === 'product' || by === 'seller' ? <Td align="right">{r.qty}</Td> : null}
                <Td align="right" className="fb-price">{rupees(r.amount)}</Td>
                {by === 'rider' ? <><Td align="right">{rupees(r.extra?.earning ?? '0')}</Td><Td align="right">{rupees(r.extra?.cod ?? '0')}</Td></> : null}
              </tr>
            ))}
          </tbody>
        </TableWrap>
      ) : <p className="text-base text-ink-3">{s.rNoData}</p>}
      {legacy?.zeroSearch.length ? (
        <section>
          <h2 className="mb-1 text-lg">{dict(lang).search.zero}</h2>
          <ul className="flex flex-wrap gap-2">
            {legacy.zeroSearch.map((z) => <li key={z.query}><Badge tone="warn">{z.query} · {z.times}</Badge></li>)}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

async function FinanceView({ lang, base, from, to }: { lang: Lang; base: string; from: string; to: string }): Promise<ReactNode> {
  const s = dict(lang).staff;
  const f = await authed<Finance>(`/admin/reports/finance?from=${from}&to=${to}`).catch(() => null);
  if (!f) return <p className="text-base text-danger">{s.rFinanceNoAccess}</p>;
  const waiting: [keyof Finance['pending'], string][] = [['upiToVerify', s.rUpiToVerify], ['refundQueue', s.rRefundQueue], ['codNotMarked', s.rCodNotMarked], ['onlineUnpaid', s.rOnlineUnpaid]];
  return (
    <div className="space-y-5">
      <section>
        <h2 className="mb-2 text-lg">{s.rWaiting}</h2>
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          {waiting.map(([k, label]) => (
            <Link key={k} href={base === '/admin' ? '/admin/payments' : `${base}/orders`} className="no-underline">
              <StatCard label={label} value={`${f.pending[k].count} · ${rupees(f.pending[k].amount)}`} />
            </Link>
          ))}
        </div>
      </section>
      <div className="grid gap-4 lg:grid-cols-2">
        <section>
          <h2 className="mb-1 text-lg">{s.rCollected}</h2>
          <TableWrap compact>
            <tbody>
              {f.collected.length ? f.collected.map((c) => (
                <tr key={c.method}><Td>{METHOD[c.method] ?? c.method}</Td><Td align="right">{c.payments}</Td><Td align="right" className="fb-price">{rupees(c.amount)}</Td></tr>
              )) : <tr><Td>{s.rNoData}</Td></tr>}
            </tbody>
          </TableWrap>
        </section>
        <section>
          <h2 className="mb-1 text-lg">{s.rRefunds}</h2>
          <TableWrap compact>
            <tbody>
              {f.refunds.length ? f.refunds.map((r) => (
                <tr key={r.route}><Td>{r.route === 'GATEWAY' ? 'Cashfree' : r.route === 'WALLET' ? 'Wallet' : 'UPI / bank (manual)'}</Td><Td align="right">{r.payments}</Td><Td align="right" className="fb-price">{rupees(r.amount)}</Td></tr>
              )) : <tr><Td>{s.rNoData}</Td></tr>}
            </tbody>
          </TableWrap>
        </section>
      </div>
      <section>
        <h2 className="mb-1 text-lg">{s.rSales}</h2>
        <div className="grid grid-cols-2 gap-2 lg:grid-cols-6">
          <StatCard label={s.rOrders} value={String(f.sales.orders)} />
          <StatCard label={s.rItems} value={rupees(f.sales.items)} />
          <StatCard label={s.rFees} value={rupees(f.sales.deliveryFees)} />
          <StatCard label={s.rDiscounts} value={rupees(f.sales.discounts)} />
          <StatCard label={s.rWalletUsed} value={rupees(f.sales.walletUsed)} />
          <StatCard label={s.rAmount} value={rupees(f.sales.total)} />
        </div>
      </section>
      <section>
        <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg">{s.rByDayMoney}</h2>
          <a href={`/api/bff/admin/reports/export?kind=finance-daily&from=${from}&to=${to}`} className={buttonClass('secondary', 'sm')} download>{s.rExport}</a>
        </div>
        {f.byDay.length ? (
          <TableWrap compact>
            <thead><tr><Th>{s.rByDay}</Th><Th align="right">COD</Th><Th align="right">Online</Th><Th align="right">UPI</Th><Th align="right">{s.rRefunds}</Th></tr></thead>
            <tbody>
              {f.byDay.map((d) => (
                <tr key={d.date}><Td>{d.date}</Td><Td align="right">{rupees(d.COD)}</Td><Td align="right">{rupees(d.GATEWAY)}</Td><Td align="right">{rupees(d.UPI)}</Td><Td align="right">{rupees(d.refunds)}</Td></tr>
              ))}
            </tbody>
          </TableWrap>
        ) : <p className="text-base text-ink-3">{s.rNoData}</p>}
      </section>
      {f.wallet.length ? (
        <section>
          <h2 className="mb-1 text-lg">{s.rWallet}</h2>
          <TableWrap compact>
            <tbody>{f.wallet.map((w) => <tr key={`${w.type}-${w.source}`}><Td>{w.type}</Td><Td>{w.source}</Td><Td align="right">{w.entries}</Td><Td align="right" className="fb-price">{rupees(w.amount)}</Td></tr>)}</tbody>
          </TableWrap>
        </section>
      ) : null}
    </div>
  );
}
