'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { call, errText } from '@/lib/client';
import { buttonClass } from '../ui';
import { Notice, inputCls } from './form-kit';

export type AdminConsult = { number: string; status: string; date: string; start: string; doctorName: string; patientName: string; fee: string; share: string; payMethod: string; amountPaid: string; refunded: string; cancelReason: string | null; overdue: boolean };

/** v2 P9d-2 (C158) — doctors.verify: every consultation (no problem text), cancel with the whole fee back to the patient. */
export function ConsultsAdmin({ rows }: { rows: AdminConsult[] }): React.ReactNode {
  const router = useRouter();
  const [why, setWhy] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  if (!rows.length) return <p className="fb-card p-4 text-base text-ink-2">No consultations here.</p>;
  return (
    <div className="space-y-2">
      <Notice err={err} ok={ok} />
      <ul className="space-y-2">
        {rows.map((c) => (
          <li key={c.number} className={`fb-card space-y-1 p-3 ${c.overdue ? 'border-2 border-danger' : ''}`}>
            <p className="flex flex-wrap justify-between gap-2 font-semibold">
              <span className="tabular-nums">
                {c.number} · {c.date} {c.start}
              </span>
              <span>{c.status}{c.overdue ? ' · not finished — overdue' : ''}</span>
            </p>
            <p className="text-base text-ink-2">
              {c.doctorName} ← {c.patientName}
            </p>
            <p className="text-sm tabular-nums text-ink-3">
              Fee ₹{c.fee} · doctor ₹{c.share} · paid ₹{c.amountPaid} ({c.payMethod}){Number(c.refunded) > 0 ? ` · refunded ₹${c.refunded}` : ''}
              {c.cancelReason ? ` · ${c.cancelReason}` : ''}
            </p>
            {c.status === 'CONFIRMED' || c.status === 'PENDING_PAYMENT' ? (
              <div className="flex flex-wrap items-end gap-2">
                <label className="block min-w-56 flex-1 text-sm">
                  Reason (the patient gets the whole fee back to the wallet)
                  <input className={inputCls} maxLength={255} value={why[c.number] ?? ''} onChange={(e) => setWhy({ ...why, [c.number]: e.target.value })} />
                </label>
                <button
                  type="button"
                  disabled={busy || (why[c.number] ?? '').trim().length < 3}
                  className={buttonClass('secondary', 'md')}
                  onClick={async () => {
                    setBusy(true);
                    setErr(null);
                    setOk(null);
                    try {
                      await call(`/admin/consultations/${c.number}/cancel`, { method: 'POST', body: { reason: why[c.number] } });
                      setOk(`${c.number} cancelled — refund sent to the patient's wallet`);
                      router.refresh();
                    } catch (e) {
                      setErr(errText(e, 'en'));
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Cancel &amp; refund
                </button>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
