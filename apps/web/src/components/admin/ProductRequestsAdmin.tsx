'use client';

import { useState } from 'react';
import { call } from '@/lib/client';
import { buttonClass } from '../ui';
import { useAdminAction } from './admin-client';
import { inputCls } from './form-kit';

export type ProductRequestRow = { id: number; sellerName: string; categoryHi: string | null; name: string; pack: string; price: string; stockQty: number; note: string | null; createdAt: string };

/**
 * v2 P9b (C153) — shops ask for items that are not in the catalog. Add the product in Products (or find it), then
 * "Added" with its id so the shop can list its offer on it; or refuse with a reason the shop sees.
 */
export function ProductRequestsAdmin({ rows }: { rows: ProductRequestRow[] }): React.ReactNode {
  const a = useAdminAction();
  const [pid, setPid] = useState<Record<number, string>>({});
  const [why, setWhy] = useState<Record<number, string>>({});
  return (
    <section className="space-y-2">
      <h2 className="text-lg font-bold">
        New item requests from shops <span className="text-ink-3">· {rows.length}</span>
      </h2>
      {a.err ? <p role="alert" className="text-base text-danger">{a.err}</p> : null}
      {a.ok ? <p role="status" className="rounded bg-em-50 p-3 text-base text-em-800">{a.ok}</p> : null}
      {rows.length === 0 ? <p className="text-base text-ink-3">No requests waiting.</p> : null}
      <ul className="grid gap-2">
        {rows.map((r) => (
          <li key={r.id} className="space-y-2 rounded-xl border border-line bg-card p-3">
            <p className="font-semibold">
              {r.name} · {r.pack} · <span className="tabular-nums">₹{r.price}</span> · stock {r.stockQty}
            </p>
            <p className="text-sm text-ink-3">
              {r.sellerName}
              {r.categoryHi ? ` · ${r.categoryHi}` : ''}
              {r.note ? ` · “${r.note}”` : ''}
            </p>
            <div className="flex flex-wrap items-end gap-2">
              <label className="block text-sm">
                Product id (after adding it)
                <input className={`${inputCls} mt-1 !w-32`} inputMode="numeric" value={pid[r.id] ?? ''} onChange={(e) => setPid({ ...pid, [r.id]: e.target.value.replace(/\D/g, '') })} />
              </label>
              <button
                type="button"
                className={buttonClass('primary', 'md')}
                disabled={a.busy !== null}
                onClick={() => void a.run(`d${r.id}`, () => call(`/admin/product-requests/${r.id}/done`, { method: 'POST', body: pid[r.id] ? { productId: Number(pid[r.id]) } : {} }), 'Marked added — the shop was told.')}
              >
                Added
              </button>
              <label className="block min-w-48 flex-1 text-sm">
                Reason (shop sees it)
                <input className={`${inputCls} mt-1`} value={why[r.id] ?? ''} maxLength={300} onChange={(e) => setWhy({ ...why, [r.id]: e.target.value })} />
              </label>
              <button
                type="button"
                className={buttonClass('secondary', 'md')}
                disabled={a.busy !== null || !(why[r.id] ?? '').trim()}
                onClick={() => void a.run(`r${r.id}`, () => call(`/admin/product-requests/${r.id}/reject`, { method: 'POST', body: { reason: why[r.id] } }), 'Refused — the shop was told.')}
              >
                Refuse
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
