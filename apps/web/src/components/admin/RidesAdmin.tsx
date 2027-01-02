'use client';

import { useState } from 'react';
import { call, errText } from '@/lib/client';
import { formatDate } from '@/lib/format';
import { buttonClass } from '../ui';
import { Notice, inputCls } from './form-kit';

export type AdminRide = {
  rideNumber: string;
  status: string;
  kind: string;
  pickupLabel: string;
  dropLabel: string;
  distanceM: number;
  distanceKind: string;
  fare: string;
  riderShare: string;
  payMethod: string;
  amountPaid: string;
  refunded: string;
  customerName: string | null;
  riderName: string | null;
  searchingSince: string | null;
  escalated: boolean;
  createdAt: string;
  cancelReason: string | null;
};
const FILTERS = ['', 'SEARCHING', 'ACCEPTED', 'ARRIVED', 'STARTED', 'COMPLETED', 'CANCELLED', 'PENDING_PAYMENT', 'EXPIRED'] as const;

/** v2 P10b (C163) — rides.verify: every ride; a waiting one (escalated) → hand to a ready rider, or cancel with a full refund. */
export function RidesAdmin({ initial }: { initial: { items: AdminRide[]; total: number } }): React.ReactNode {
  const [data, setData] = useState(initial);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('');
  const [open, setOpen] = useState<string | null>(null);
  const [riders, setRiders] = useState<{ riderId: number; name: string | null; onDuty: boolean }[]>([]);
  const [pick, setPick] = useState<number | ''>('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = async (f = filter): Promise<void> => setData(await call<{ items: AdminRide[]; total: number }>(`/admin/rides${f ? `?status=${f}` : ''}`));
  async function openRow(no: string): Promise<void> {
    setOpen(no);
    setPick('');
    setReason('');
    setRiders(await call<{ riderId: number; name: string | null; onDuty: boolean }[]>(`/admin/rides/${no}/riders`).catch(() => []));
  }
  async function act(path: string, body: Record<string, unknown>, ok: string): Promise<void> {
    setBusy(true);
    setMsg(null);
    try {
      await call(path, { method: 'POST', body });
      await load();
      setOpen(null);
      setMsg({ ok: true, text: ok });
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
        {FILTERS.map((f) => (
          <button
            key={f || 'all'}
            type="button"
            role="tab"
            aria-selected={filter === f}
            onClick={() => {
              setFilter(f);
              void load(f);
            }}
            className={`min-h-11 rounded border px-3 text-base ${filter === f ? 'border-em-700 bg-em-50 font-semibold' : 'border-line-2 bg-card'}`}
          >
            {f || 'All'}
          </button>
        ))}
      </div>
      <p className="text-sm text-ink-3">{data.total} rides</p>
      {data.items.length === 0 ? <p className="rounded border border-line bg-card p-4 text-base">No rides here.</p> : null}
      {data.items.map((x) => (
        <section key={x.rideNumber} className={`space-y-1 rounded border bg-card p-4 text-base ${x.escalated && x.status === 'SEARCHING' ? 'border-danger' : 'border-line'}`} aria-label={x.rideNumber}>
          <div className="flex flex-wrap justify-between gap-2">
            <b className="tabular-nums">{x.rideNumber}</b>
            <span className={x.escalated && x.status === 'SEARCHING' ? 'font-semibold text-danger' : ''}>
              {x.status}
              {x.escalated && x.status === 'SEARCHING' ? ' · no rider — escalated' : ''}
            </span>
          </div>
          <p>
            {x.kind} · {(x.distanceM / 1000).toFixed(1)} km{x.distanceKind === 'STRAIGHT' ? ' (straight-line estimate)' : ''} · ₹{x.fare} ({x.payMethod}) · rider gets ₹{x.riderShare}
          </p>
          <p className="text-ink-2">
            {x.pickupLabel} → {x.dropLabel}
          </p>
          <p className="text-ink-2">
            Customer: {x.customerName ?? '—'} · Rider: {x.riderName ?? '—'} · {formatDate(x.createdAt)}
          </p>
          {Number(x.refunded) > 0 ? <p className="text-ink-2">Refunded ₹{x.refunded}</p> : null}
          {x.cancelReason ? <p className="text-ink-2">Reason: {x.cancelReason}</p> : null}
          {!['COMPLETED', 'CANCELLED', 'EXPIRED'].includes(x.status) ? (
            open === x.rideNumber ? (
              <div className="space-y-2 border-t border-line pt-2">
                {x.status === 'SEARCHING' ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <select aria-label="Rider" className={`${inputCls} max-w-64`} value={pick} onChange={(e) => setPick(e.target.value ? Number(e.target.value) : '')}>
                      <option value="">{riders.length ? 'Choose a rider' : 'No rider with a ready vehicle'}</option>
                      {riders.map((r) => (
                        <option key={r.riderId} value={r.riderId}>
                          {r.name ?? `#${r.riderId}`}
                          {r.onDuty ? '' : ' (off duty — call first)'}
                        </option>
                      ))}
                    </select>
                    <button type="button" disabled={busy || pick === ''} onClick={() => void act(`/admin/rides/${x.rideNumber}/assign`, { riderId: pick }, `${x.rideNumber} given to the rider`)} className={buttonClass('primary')}>
                      Assign
                    </button>
                    <button type="button" disabled={busy} onClick={() => void act(`/admin/rides/${x.rideNumber}/cancel`, { reason: 'अभी सभी राइडर व्यस्त हैं' }, `${x.rideNumber} closed — customer told "all riders are busy", full refund`)} className={buttonClass('danger')}>
                      All riders busy
                    </button>
                  </div>
                ) : null}
                <div className="flex flex-wrap items-center gap-2">
                  <input aria-label="Reason to cancel" placeholder="Reason to cancel (customer sees it)" className={`${inputCls} max-w-80`} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={255} />
                  <button type="button" disabled={busy || reason.trim().length < 3} onClick={() => void act(`/admin/rides/${x.rideNumber}/cancel`, { reason: reason.trim() }, `${x.rideNumber} cancelled — full refund to the wallet`)} className={`${buttonClass('ghost')} text-danger`}>
                    Cancel + full refund
                  </button>
                </div>
              </div>
            ) : (
              <button type="button" onClick={() => void openRow(x.rideNumber)} className={buttonClass('secondary')}>
                Assign / cancel
              </button>
            )
          ) : null}
        </section>
      ))}
    </div>
  );
}
