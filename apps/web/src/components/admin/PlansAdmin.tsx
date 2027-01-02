'use client';

import Link from 'next/link';
import { useState } from 'react';
import type { PlanView, SubscriptionView } from '@fb/shared-types';
import { call } from '@/lib/client';
import { rupees } from '@/lib/format';
import { Badge, buttonClass } from '../ui';
import { nul, useAdminAction } from './admin-client';

type Item = { productId: number; name: string; quantity: number };
type Draft = { nameHi: string; nameEn: string; descriptionHi: string; descriptionEn: string; period: 'WEEKLY' | 'MONTHLY'; days: string; isActive: boolean; sortOrder: string; items: Item[] };
const fromPlan = (p: PlanView): Draft => ({
  nameHi: p.nameHi,
  nameEn: p.nameEn ?? '',
  descriptionHi: p.descriptionHi ?? '',
  descriptionEn: p.descriptionEn ?? '',
  period: p.period,
  days: String(p.days),
  isActive: p.isActive,
  sortOrder: String(p.sortOrder),
  items: p.items.map((i) => ({ productId: i.productId, name: i.nameHi ?? i.name, quantity: i.quantity })),
});
const blank: Draft = { nameHi: '', nameEn: '', descriptionHi: '', descriptionEn: '', period: 'WEEKLY', days: '7', isActive: false, sortOrder: '0', items: [] };
const ddmm = (ymd: string | null): string => (ymd ? `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}` : '—');
const input = 'h-11 w-full rounded border border-line bg-card px-3 text-base';

function PlanForm({ id, initial, onDone }: { id: number | null; initial: Draft; onDone: () => void }): React.ReactNode {
  const a = useAdminAction();
  const [d, setD] = useState<Draft>(initial);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<{ id: number; name: string; nameHi: string | null; price: string }[]>([]);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]): void => setD({ ...d, [k]: v });
  const search = async (): Promise<void> => {
    if (q.trim().length < 2) return;
    const r = await call<{ id: number; name: string; nameHi: string | null; price: string }[] | { items: { id: number; name: string; nameHi: string | null; price: string }[] }>(`/admin/products?q=${encodeURIComponent(q.trim())}&perPage=10`);
    setFound(Array.isArray(r) ? r : r.items);
  };
  const save = (): void =>
    void a.run(
      'save',
      () =>
        call(id ? `/admin/plans/${id}` : '/admin/plans', {
          method: id ? 'PATCH' : 'POST',
          body: {
            nameHi: d.nameHi.trim(),
            nameEn: nul(d.nameEn),
            descriptionHi: nul(d.descriptionHi),
            descriptionEn: nul(d.descriptionEn),
            period: d.period,
            days: Number(d.days) || 7,
            isActive: d.isActive,
            sortOrder: Number(d.sortOrder) || 0,
            items: d.items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
          },
        }),
      'Saved',
    ).then((r) => r && onDone());
  return (
    <div className="space-y-3 rounded-lg border border-line bg-paper p-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">Name (Hindi)<input className={input} value={d.nameHi} onChange={(e) => set('nameHi', e.target.value)} /></label>
        <label className="block text-sm">Name (English)<input className={input} value={d.nameEn} onChange={(e) => set('nameEn', e.target.value)} /></label>
        <label className="block text-sm">Description (Hindi)<input className={input} value={d.descriptionHi} onChange={(e) => set('descriptionHi', e.target.value)} /></label>
        <label className="block text-sm">Description (English)<input className={input} value={d.descriptionEn} onChange={(e) => set('descriptionEn', e.target.value)} /></label>
        <label className="block text-sm">Type
          <select className={input} value={d.period} onChange={(e) => { const p = e.target.value as Draft['period']; setD({ ...d, period: p, days: p === 'WEEKLY' ? '7' : '30' }); }}>
            <option value="WEEKLY">Weekly</option>
            <option value="MONTHLY">Monthly</option>
          </select>
        </label>
        <label className="block text-sm">Days the plan runs<input className={input} inputMode="numeric" value={d.days} onChange={(e) => set('days', e.target.value.replace(/\D/g, ''))} /></label>
        <label className="block text-sm">Sort order<input className={input} inputMode="numeric" value={d.sortOrder} onChange={(e) => set('sortOrder', e.target.value.replace(/\D/g, ''))} /></label>
        <label className="flex items-center gap-2 text-base"><input type="checkbox" className="h-5 w-5" checked={d.isActive} onChange={(e) => set('isActive', e.target.checked)} /> Customers can buy it</label>
      </div>
      <div>
        <p className="text-sm font-semibold">Items in every delivery</p>
        {d.items.length ? (
          <ul className="mt-1 divide-y divide-line rounded border border-line bg-card">
            {d.items.map((i, n) => (
              <li key={i.productId} className="flex items-center gap-2 p-2">
                <span className="min-w-0 flex-1 text-base">{i.name}</span>
                <input aria-label={`Quantity ${i.name}`} className="h-10 w-16 rounded border border-line px-2 text-center" inputMode="numeric" value={i.quantity} onChange={(e) => set('items', d.items.map((x, m) => (m === n ? { ...x, quantity: Math.max(1, Number(e.target.value.replace(/\D/g, '')) || 1) } : x)))} />
                <button type="button" className={buttonClass('ghost', 'sm')} onClick={() => set('items', d.items.filter((_, m) => m !== n))}>Remove</button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ink-3">No items yet — search and add below.</p>
        )}
        <div className="mt-2 flex gap-2">
          <input className={input} placeholder="Search product (e.g. aloo, tamatar)" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void search(); } }} />
          <button type="button" className={buttonClass('secondary', 'md')} onClick={() => void search()}>Search</button>
        </div>
        {found.length ? (
          <ul className="mt-1 divide-y divide-line rounded border border-line bg-card">
            {found.map((p) => (
              <li key={p.id} className="flex items-center justify-between gap-2 p-2">
                <span className="text-base">{p.nameHi ?? p.name} <span className="text-ink-3">· {rupees(p.price)}</span></span>
                <button type="button" disabled={d.items.some((i) => i.productId === p.id)} className={buttonClass('secondary', 'sm')} onClick={() => set('items', [...d.items, { productId: p.id, name: p.nameHi ?? p.name, quantity: 1 }])}>Add</button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      {a.err ? <p role="alert" className="text-base font-semibold text-danger">{a.err}</p> : null}
      <div className="flex gap-2">
        <button type="button" disabled={a.busy !== null || d.nameHi.trim().length < 2} onClick={save} className={buttonClass('primary', 'md')}>Save plan</button>
        <button type="button" onClick={onDone} className={buttonClass('ghost', 'md')}>Close</button>
      </div>
    </div>
  );
}

/** v2 P5d — Admin → Plans: make plans (items, days), see who bought what, stop a plan, return the rest of the money. */
export function PlansAdmin({ plans, subs, tab }: { plans: PlanView[]; subs: SubscriptionView[]; tab: string }): React.ReactNode {
  const a = useAdminAction();
  const [edit, setEdit] = useState<number | 'new' | null>(null);
  const cancel = (no: string): void => {
    const reason = window.prompt(`Stop plan ${no}? Reason (the customer sees it):`);
    if (reason && reason.trim().length >= 2) void a.run(`c-${no}`, () => call(`/admin/subscriptions/${no}/cancel`, { method: 'POST', body: { reason: reason.trim() } }), 'Plan stopped');
  };
  const refund = (no: string, method: 'WALLET' | 'MANUAL'): void => {
    if (method === 'MANUAL') {
      const reference = window.prompt('Bank / UPI reference (UTR) of the money you sent:');
      if (!reference?.trim()) return;
      void a.run(`r-${no}`, () => call(`/admin/subscriptions/${no}/refund`, { method: 'POST', body: { method, reference: reference.trim() } }), 'Refund recorded');
    } else if (window.confirm('Put the rest of the money in the customer’s wallet?')) {
      void a.run(`r-${no}`, () => call(`/admin/subscriptions/${no}/refund`, { method: 'POST', body: { method } }), 'Refund sent to wallet');
    }
  };
  const tabs = [
    { k: 'plans', label: 'Plans' },
    { k: 'active', label: 'Active' },
    { k: 'refunds', label: 'Refunds due' },
    { k: 'all', label: 'All bought plans' },
  ];
  return (
    <div className="space-y-4">
      <nav className="flex flex-wrap gap-2" aria-label="Plans sections">
        {tabs.map((x) => (
          <Link key={x.k} href={`/admin/plans?tab=${x.k}`} aria-current={tab === x.k ? 'page' : undefined} className={buttonClass(tab === x.k ? 'primary' : 'secondary', 'sm')}>{x.label}</Link>
        ))}
      </nav>
      {a.ok ? <p role="status" className="text-base font-semibold text-ok">{a.ok}</p> : null}
      {a.err ? <p role="alert" className="text-base font-semibold text-danger">{a.err}</p> : null}

      {tab === 'plans' ? (
        <section className="space-y-3">
          <p className="text-base text-ink-3">Delivery is free on plans. The customer pays the whole plan first, picks morning or evening and how often (every day / every 2nd / every 3rd day — Settings → Plan choices). The price is locked when they buy.</p>
          {edit === 'new' ? <PlanForm id={null} initial={blank} onDone={() => setEdit(null)} /> : <button type="button" className={buttonClass('primary', 'md')} onClick={() => setEdit('new')}>+ New plan</button>}
          <ul className="space-y-3">
            {plans.map((p) => (
              <li key={p.id} className="fb-card space-y-2 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-base font-bold">{p.nameHi}{p.nameEn ? ` / ${p.nameEn}` : ''}</p>
                  <span className="flex gap-2"><Badge tone={p.isActive ? 'ok' : 'muted'}>{p.isActive ? 'On sale' : 'Hidden'}</Badge><Badge tone="info">{p.period === 'WEEKLY' ? 'Weekly' : 'Monthly'} · {p.days} days</Badge></span>
                </div>
                <p className="text-sm text-ink-2">{p.items.map((i) => `${i.nameHi ?? i.name} × ${i.quantity}`).join(', ') || 'No items'}</p>
                <p className="text-sm">One delivery {rupees(p.perDelivery)} · {p.options.map((o) => `every ${o.everyDays}d: ${o.deliveries} × = ${rupees(o.total)}`).join(' · ')}</p>
                {edit === p.id ? <PlanForm id={p.id} initial={fromPlan(p)} onDone={() => setEdit(null)} /> : <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => setEdit(p.id)}>Edit</button>}
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <section className="overflow-x-auto">
          {subs.length ? (
            <table className="w-full min-w-[720px] text-left text-base">
              <thead className="text-sm text-ink-3">
                <tr><th className="p-2">Plan</th><th className="p-2">Customer</th><th className="p-2">Status</th><th className="p-2">Deliveries</th><th className="p-2">Money</th><th className="p-2">Actions</th></tr>
              </thead>
              <tbody className="divide-y divide-line">
                {subs.map((s) => (
                  <tr key={s.subNumber} className="align-top">
                    <td className="p-2"><span className="font-semibold">{s.planNameHi}</span><br /><span className="text-sm text-ink-3">{s.subNumber} · {s.slot === 'MORNING' ? 'Morning' : 'Evening'} · every {s.everyDays}d</span></td>
                    <td className="p-2">{s.customer?.name ?? '—'}<br /><span className="text-sm text-ink-3">{s.customer?.village ?? ''}</span></td>
                    <td className="p-2"><Badge tone={s.status === 'ACTIVE' ? 'ok' : s.status === 'PENDING_PAYMENT' ? 'warn' : 'muted'}>{s.status}</Badge>{s.status === 'ACTIVE' ? <><br /><span className="text-sm">next {ddmm(s.nextDate)}</span></> : null}</td>
                    <td className="p-2">{s.deliveriesDone} / {s.deliveriesTotal}</td>
                    <td className="p-2 text-sm">paid {rupees(s.amountPaid)}<br />used {rupees(s.amountUsed)}{s.refundStatus !== 'NONE' ? <><br /><span className="font-semibold">{s.refundStatus === 'PENDING' ? `to return ${rupees(s.refundDue)}` : `returned ${rupees(s.refundDue)} (${s.refundMethod ?? ''}${s.refundReference ? ` ${s.refundReference}` : ''})`}</span></> : null}</td>
                    <td className="p-2">
                      <div className="flex flex-wrap gap-1">
                        {s.status === 'ACTIVE' || s.status === 'PENDING_PAYMENT' ? <button type="button" disabled={a.busy !== null} className={buttonClass('secondary', 'sm')} onClick={() => cancel(s.subNumber)}>Stop</button> : null}
                        {s.refundStatus === 'PENDING' ? (
                          <>
                            <button type="button" disabled={a.busy !== null} className={buttonClass('primary', 'sm')} onClick={() => refund(s.subNumber, 'WALLET')}>Refund to wallet</button>
                            <button type="button" disabled={a.busy !== null} className={buttonClass('secondary', 'sm')} onClick={() => refund(s.subNumber, 'MANUAL')}>Sent by bank/UPI</button>
                          </>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-base text-ink-3">Nothing here.</p>
          )}
        </section>
      )}
    </div>
  );
}
