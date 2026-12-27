'use client';

import { useState } from 'react';
import { DEAL_STATUSES, type DealStatus } from '@fb/shared-types';
import { call, errText } from '@/lib/client';
import { formatDate } from '@/lib/format';
import { buttonClass } from '../ui';
import { Notice, inputCls } from './form-kit';

export type AdminDeal = { dealNumber: string; kind: 'RIDE' | 'WORK'; workTitle: string | null; waiting: boolean; status: DealStatus; vehicleKind: string | null; vehicleNo: string | null; customerName: string | null; providerName: string | null; pickupLabel: string | null; dropLabel: string | null; startsAt: string | null; price: string | null; providerShare: string; refunded: string; cancelReason: string | null; late: boolean; createdAt: string };

/** v2 P14d (C192) — bookings for later: those whose time has come and did not start are on top; cancel = full refund. */
export function DealsAdmin({ initial }: { initial: { items: AdminDeal[]; total: number } }): React.ReactNode {
  const [data, setData] = useState(initial);
  const [filter, setFilter] = useState<DealStatus | ''>('');
  const [reason, setReason] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const load = async (f = filter): Promise<void> => setData(await call<{ items: AdminDeal[]; total: number }>(`/admin/deals${f ? `?status=${f}` : ''}`));
  async function cancel(no: string): Promise<void> {
    setBusy(true);
    setMsg(null);
    try {
      await call(`/admin/deals/${no}/cancel`, { method: 'POST', body: { reason: reason[no]?.trim() } });
      await load();
      setMsg({ ok: true, text: `${no} cancelled — the customer got everything back` });
    } catch (e) {
      setMsg({ ok: false, text: errText(e, 'en') });
    } finally {
      setBusy(false);
    }
  }
  async function finish(no: string): Promise<void> {
    setBusy(true);
    setMsg(null);
    try {
      await call(`/admin/deals/${no}/finish`, { method: 'POST', body: { reason: reason[no]?.trim() } });
      await load();
      setMsg({ ok: true, text: `${no} finished — the money is in the provider’s wallet` });
    } catch (e) {
      setMsg({ ok: false, text: errText(e, 'en') });
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-3">
      <Notice err={msg && !msg.ok ? msg.text : null} ok={msg?.ok ? msg.text : null} />
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Status">
        {(['', ...DEAL_STATUSES] as const).map((f) => (
          <button key={f || 'all'} type="button" role="tab" aria-selected={filter === f} onClick={() => { setFilter(f); void load(f); }} className={`min-h-11 rounded border px-3 text-base ${filter === f ? 'border-em-700 bg-em-50 font-semibold' : 'border-line-2 bg-card'}`}>
            {f || 'All'}
          </button>
        ))}
      </div>
      <p className="text-sm text-ink-3">{data.total} bookings</p>
      {data.items.map((x) => (
        <section key={x.dealNumber} className={`space-y-1 rounded border bg-card p-4 text-base ${x.late || x.waiting ? 'border-danger' : 'border-line'}`} aria-label={x.dealNumber}>
          <div className="flex flex-wrap justify-between gap-2">
            <b className="tabular-nums">{x.dealNumber}</b>
            <span className={x.late || x.waiting ? 'font-semibold text-danger' : ''}>{x.late ? 'Time passed — not started' : x.waiting ? 'Worker has not answered' : x.status}</span>
          </div>
          <p>
            {x.kind === 'WORK' ? x.workTitle : `${x.vehicleKind} ${x.vehicleNo}`} · {x.price ? `₹${x.price} · ${x.kind === 'WORK' ? 'worker' : 'rider'} gets ₹${x.providerShare}` : 'no price yet'} {x.startsAt ? `· ${formatDate(x.startsAt)}` : ''}
          </p>
          {x.pickupLabel ? <p className="text-ink-2">{x.pickupLabel}{x.dropLabel ? ` → ${x.dropLabel}` : ''}</p> : null}
          <p className="text-ink-2">Customer: {x.customerName ?? '—'} · {x.kind === 'WORK' ? 'Worker' : 'Rider'}: {x.providerName ?? '—'}</p>
          {Number(x.refunded) > 0 ? <p className="text-ink-2">Refunded ₹{x.refunded}</p> : null}
          {x.cancelReason ? <p className="text-ink-2">Reason: {x.cancelReason}</p> : null}
          {!['DONE', 'CANCELLED'].includes(x.status) ? (
            <div className="flex flex-wrap items-center gap-2 border-t border-line pt-2">
              <input aria-label={`Reason ${x.dealNumber}`} placeholder="Reason (both see it)" className={`${inputCls} max-w-80`} value={reason[x.dealNumber] ?? ''} onChange={(e) => setReason({ ...reason, [x.dealNumber]: e.target.value })} maxLength={255} />
              <button type="button" disabled={busy || (reason[x.dealNumber] ?? '').trim().length < 3} onClick={() => void cancel(x.dealNumber)} className={`${buttonClass('ghost')} text-danger`}>
                Cancel + full refund
              </button>
              {x.status === 'STARTED' ? (
                <button type="button" disabled={busy || (reason[x.dealNumber] ?? '').trim().length < 3} onClick={() => void finish(x.dealNumber)} className={buttonClass('secondary')}>
                  Mark finished + pay the provider
                </button>
              ) : null}
            </div>
          ) : null}
        </section>
      ))}
    </div>
  );
}
