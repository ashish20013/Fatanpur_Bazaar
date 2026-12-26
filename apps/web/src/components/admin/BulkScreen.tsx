import Link from 'next/link';
import type { ReactNode } from 'react';
import type { BulkAdminView, BulkListRow } from '@fb/shared-types';
import { authed, getMe } from '@/lib/data';
import { BulkAdmin } from './BulkAdmin';

const STATUSES = ['NEW', 'CONTACTED', 'QUOTED', 'PAID', 'DONE', 'CANCELLED'] as const;
export const BULK_LABEL: Record<string, string> = { NEW: 'New', CONTACTED: 'Talked', QUOTED: 'Price sent', PAID: 'Accepted', DONE: 'Delivered', CANCELLED: 'Cancelled' };
export const OCCASION: Record<string, string> = { WEDDING: 'Wedding', PUJA: 'Puja', PARTY: 'Party', OTHER: 'Other' };

/** v2 P11d (C169) — admin and supervisor share this. API gate: bulk.manage. */
export async function BulkScreen({ base, sp }: { base: '/admin/bulk' | '/supervisor/bulk'; sp: { status?: string; no?: string } }): Promise<ReactNode> {
  if (sp.no && /^BK-\d{8}-\d{4,6}$/.test(sp.no)) {
    const [r, me] = await Promise.all([authed<BulkAdminView>(`/admin/bulk-requests/${sp.no}`), getMe()]);
    const can = (p: 'payments.verify' | 'payments.refund' | 'support.manage'): boolean => Boolean(me && (me.isGlobalAdmin || me.permissions.includes(p)));
    return (
      <div className="space-y-3">
        <Link href={`${base}?status=${r.status}`} className="inline-flex min-h-11 items-center text-base font-semibold text-em-700">
          ← Big orders
        </Link>
        <BulkAdmin key={`${r.number}-${r.status}-${r.quoteVersion}-${r.due}`} initial={r} canVerify={can('payments.verify')} canRefund={can('payments.refund')} canChat={can('support.manage')} />
      </div>
    );
  }
  const status = (STATUSES as readonly string[]).includes(sp.status ?? '') ? sp.status! : 'NEW';
  const r = await authed<{ items: BulkListRow[]; total: number; counts: Record<string, number> }>(`/admin/bulk-requests?status=${status}`);
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">Big orders</h1>
      <p className="text-base text-ink-3">Weddings, pujas and parties. Talk to the customer, send a final price, he pays all of it, you deliver on the day. Riders and shop stock are not touched by these orders.</p>
      <div className="flex flex-wrap gap-2">
        {STATUSES.map((s) => (
          <Link key={s} href={`${base}?status=${s}`} aria-current={s === status ? 'page' : undefined} className={`inline-flex min-h-11 items-center rounded-full border px-3 text-sm font-semibold ${s === status ? 'border-em-700 bg-em-700 text-white' : 'border-line'}`}>
            {BULK_LABEL[s]}
            {r.counts[s] ? ` · ${r.counts[s]}` : ''}
          </Link>
        ))}
      </div>
      {r.items.length ? (
        <ul className="space-y-2">
          {r.items.map((c) => (
            <li key={c.number}>
              <Link href={`${base}?no=${c.number}`} className={`fb-card block space-y-1 p-3 no-underline ${c.late ? 'border-2 border-danger' : ''}`}>
                <span className="flex flex-wrap justify-between gap-2 font-semibold text-ink">
                  <span className="tabular-nums">
                    {c.number} · {OCCASION[c.occasion]}
                    {c.people ? ` · ${c.people} people` : ''}
                  </span>
                  <span className="tabular-nums">{c.finalTotal ? `₹${c.finalTotal}` : `about ₹${c.estTotal}`}{Number(c.due) > 0 ? ` · due ₹${c.due}` : ''}</span>
                </span>
                <span className="block text-base text-ink-2">
                  {c.customerName ?? 'Customer'} · {c.village ?? '—'} · {c.deliveryDate ? `delivery ${c.deliveryDate} ${c.deliveryTime ?? ''}` : `needed ${c.needDate}`}
                  {c.staffName ? ` · with ${c.staffName}` : ''}
                </span>
                {c.late ? <span className="block text-base font-semibold text-danger">Nobody has talked to him yet</span> : null}
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <p className="fb-card p-4 text-base text-ink-2">Nothing here.</p>
      )}
    </div>
  );
}
