'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { ComplaintView } from '@fb/shared-types';
import { call, errText } from '@/lib/client';
import { bffFile } from '../KycDocs';
import { buttonClass } from '../ui';

const REASON: Record<ComplaintView['reason'], string> = { DAMAGED: 'Broken / spoiled', WRONG_ITEM: 'Wrong item', MISSING: 'Missing', QUALITY: 'Poor quality', OTHER: 'Other' };
const FILTERS = ['OPEN', 'REFUNDED', 'REJECTED', 'ALL'] as const;

/**
 * v2 P8a (A42) — customer care's complaint queue: photo (10-minute link, recorded), items + amount claimed,
 * refund to the wallet (≤ claimed; the API also caps it at what was paid) or reject with a reason.
 */
export function ComplaintsAdmin({ rows, status }: { rows: ComplaintView[]; status: string }): React.ReactNode {
  const router = useRouter();
  const [amt, setAmt] = useState<Record<number, string>>({});
  const [note, setNote] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const resolve = async (c: ComplaintView, action: 'REFUND' | 'REJECT'): Promise<void> => {
    setBusy(c.id);
    setErr(null);
    setOk(null);
    try {
      const r = await call<ComplaintView>(`/admin/complaints/${c.id}/resolve`, { method: 'POST', body: { action, amount: action === 'REFUND' ? amt[c.id] || undefined : undefined, note: note[c.id]?.trim() || undefined } });
      setOk(action === 'REFUND' ? `Refunded ₹${r.refundAmount} to the wallet — ${c.orderNumber}` : `Rejected — ${c.orderNumber}`);
      router.refresh();
    } catch (e) {
      setErr(errText(e, 'en'));
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="space-y-3">
      <div role="tablist" className="flex flex-wrap gap-x-1 border-b border-line">
        {FILTERS.map((f) => (
          <Link key={f} href={`/admin/complaints?status=${f}`} role="tab" aria-selected={status === f} className={`-mb-px flex h-11 items-center border-b-2 px-3 text-base font-semibold no-underline ${status === f ? 'border-em-700 text-em-800' : 'border-transparent text-ink-2'}`}>
            {f.charAt(0) + f.slice(1).toLowerCase()}
          </Link>
        ))}
      </div>
      {err ? <p role="alert" className="text-base text-danger">{err}</p> : null}
      {ok ? <p role="status" className="fb-card bg-em-50 p-3 text-base text-em-700">{ok}</p> : null}
      {rows.length === 0 ? <p className="fb-card p-4 text-base text-ink-2">No complaints here.</p> : null}
      <ul className="space-y-3">
        {rows.map((c) => (
          <li key={c.id} className={`fb-card space-y-2 p-4 ${c.flagged ? 'ring-2 ring-au-300' : ''}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold">
                <Link href={`/admin/orders/${c.orderNumber}`}>{c.orderNumber}</Link> · {REASON[c.reason]} · <span className="tabular-nums">₹{c.claimedAmount}</span>
              </p>
              <span className="text-sm text-ink-3">{new Date(c.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' })}</span>
            </div>
            <p className="text-base text-ink-2">
              {c.customerName ?? '—'} · {c.monthCount ?? 0} complaint{(c.monthCount ?? 0) === 1 ? '' : 's'} in 30 days{c.flagged ? ' · ⚠ many — check carefully' : ''}
            </p>
            <p className="text-base">{c.items.map((i) => `${i.name} × ${i.quantity} (₹${i.amount})`).join(', ')}</p>
            {c.note ? <p className="rounded bg-paper px-3 py-2 text-base text-ink-2">{c.note}</p> : null}
            <a href={bffFile(c.photoUrl)} className="font-semibold text-em-700">
              Open photo (recorded)
            </a>
            {c.status === 'OPEN' ? (
              <div className="flex flex-wrap items-end gap-2 border-t border-line pt-2">
                <label className="flex flex-col gap-1 text-sm">
                  Refund ₹ (max {c.claimedAmount})
                  <input className="h-11 w-28 rounded border border-line-2 bg-card px-2" inputMode="decimal" placeholder={c.claimedAmount} value={amt[c.id] ?? ''} onChange={(e) => setAmt((a) => ({ ...a, [c.id]: e.target.value }))} />
                </label>
                <label className="flex min-w-48 flex-1 flex-col gap-1 text-sm">
                  Note (required to reject — the customer sees it)
                  <input className="h-11 rounded border border-line-2 bg-card px-2" maxLength={255} value={note[c.id] ?? ''} onChange={(e) => setNote((n) => ({ ...n, [c.id]: e.target.value }))} />
                </label>
                <button type="button" disabled={busy !== null} onClick={() => void resolve(c, 'REFUND')} className={buttonClass('primary', 'sm')}>
                  Refund to wallet
                </button>
                <button type="button" disabled={busy !== null || (note[c.id] ?? '').trim().length < 3} onClick={() => void resolve(c, 'REJECT')} className={buttonClass('secondary', 'sm')}>
                  Reject
                </button>
              </div>
            ) : (
              <p className="text-base">
                {c.status === 'REFUNDED' ? `Refunded ₹${c.refundAmount}` : 'Rejected'}
                {c.resolutionNote ? ` — ${c.resolutionNote}` : ''}
              </p>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
