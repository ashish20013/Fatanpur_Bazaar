'use client';

import { useState } from 'react';
import { call, errText } from '@/lib/client';
import { formatDate } from '@/lib/format';
import { buttonClass } from '../ui';
import { Notice, inputCls } from './form-kit';
import type { FeeChange } from '../DoctorPanel';

export type AdminDoctor = { id: number; name: string; qualification: string; speciality: string; regNo: string; council: string; fee: string; available: boolean; listed: boolean; accountActive: boolean; verifiedAt: string | null };

/** v2 P9d-1 (C157) — doctors.verify: every doctor, change fee / listing with a reason; fee history (doctor's and admin's). */
export function DoctorsAdmin({ rows: initial }: { rows: AdminDoctor[] }): React.ReactNode {
  const [rows, setRows] = useState(initial);
  const [open, setOpen] = useState<number | null>(null);
  const [fee, setFee] = useState('');
  const [reason, setReason] = useState('');
  const [hist, setHist] = useState<FeeChange[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const openRow = async (d: AdminDoctor): Promise<void> => {
    setOpen(d.id);
    setFee(String(Math.round(Number(d.fee))));
    setReason('');
    setMsg(null);
    try {
      setHist(await call<FeeChange[]>(`/admin/doctors/${d.id}/fee-history`));
    } catch {
      setHist([]);
    }
  };
  const save = async (d: AdminDoctor, body: Record<string, unknown>): Promise<void> => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await call<{ history: FeeChange[] }>(`/admin/doctors/${d.id}`, { method: 'PUT', body: { ...body, reason: reason.trim() } });
      setHist(r.history);
      setRows(await call<AdminDoctor[]>('/admin/doctors'));
      setMsg({ ok: true, text: 'Saved — the doctor is told about a fee change.' });
    } catch (e) {
      setMsg({ ok: false, text: errText(e, 'en') });
    } finally {
      setBusy(false);
    }
  };

  if (!rows.length) return <p className="fb-card p-4 text-base text-ink-2">No doctors yet. They join from a category marked “Doctor consultation”, and you approve them in Partner applications.</p>;
  return (
    <ul className="space-y-2">
      {rows.map((d) => (
        <li key={d.id} className="fb-card space-y-2 p-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="font-semibold">
              {d.name} <span className="text-sm font-normal text-ink-3">· {d.qualification} · {d.speciality}</span>
            </p>
            <p className="tabular-nums font-semibold">₹{d.fee}</p>
          </div>
          <p className="text-sm text-ink-3">
            {d.council} · Reg. {d.regNo} · {d.listed ? 'Shown to patients' : 'Hidden'} · {d.available ? 'Available today' : 'Not available'}
            {!d.accountActive ? ' · account not active' : ''}
          </p>
          {open === d.id ? (
            <div className="space-y-2 rounded bg-paper p-3">
              <Notice err={msg && !msg.ok ? msg.text : null} ok={msg?.ok ? msg.text : null} />
              <div className="grid gap-2 sm:grid-cols-2">
                <label className="block text-sm">
                  Fee (₹)
                  <input className={inputCls} inputMode="numeric" value={fee} onChange={(e) => setFee(e.target.value.replace(/\D/g, ''))} />
                </label>
                <label className="block text-sm">
                  Reason (required, the doctor sees it)
                  <input className={inputCls} maxLength={255} value={reason} onChange={(e) => setReason(e.target.value)} />
                </label>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={buttonClass('primary', 'md')} disabled={busy || reason.trim().length < 3 || !fee} onClick={() => void save(d, { fee: Number(fee) })}>
                  Change fee
                </button>
                <button type="button" className={buttonClass('secondary', 'md')} disabled={busy || reason.trim().length < 3} onClick={() => void save(d, { listed: !d.listed })}>
                  {d.listed ? 'Hide from patients' : 'Show to patients'}
                </button>
              </div>
              <p className="text-sm font-semibold">Fee history</p>
              <ul className="space-y-1 text-sm text-ink-2">
                {hist.map((h, i) => (
                  <li key={i}>
                    <span className="tabular-nums">{h.oldFee === null ? '' : `₹${h.oldFee} → `}₹{h.newFee}</span> · {h.byRole === 'DOCTOR' ? 'by the doctor' : `by ${h.byName ?? h.byRole}`} · {formatDate(h.at, 'en')}
                    {h.reason ? ` · ${h.reason}` : ''}
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <button type="button" className={buttonClass('ghost', 'md')} onClick={() => void openRow(d)}>
              Edit fee / listing
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}
