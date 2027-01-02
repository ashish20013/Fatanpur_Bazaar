'use client';

import { useState } from 'react';
import type { DoctorDept } from '@fb/shared-types';
import { call, errText } from '@/lib/client';
import { formatDate } from '@/lib/format';
import { buttonClass } from '../ui';
import { useAdminAction } from './admin-client';
import { Notice, inputCls } from './form-kit';
import { DeptPicker } from '../DeptPicker';
import type { FeeChange } from '../DoctorPanel';

export type AdminDoctor = { id: number; name: string; qualification: string; speciality: string; depts: { id: number; nameHi: string; nameEn: string }[]; regNo: string; council: string; fee: string; available: boolean; listed: boolean; accountActive: boolean; verifiedAt: string | null };

/** v2 P9d-1 (C157) — doctors.verify: every doctor, change fee / listing with a reason; fee history (doctor's and admin's). */
export type AdminDept = DoctorDept & { active: boolean; sortOrder: number };

/** Two tabs: the doctors, and the departments patients choose from. */
export function DoctorsAdmin({ rows, depts }: { rows: AdminDoctor[]; depts: AdminDept[] }): React.ReactNode {
  const [tab, setTab] = useState<'doctors' | 'depts'>('doctors');
  return (
    <div className="space-y-3">
      <div role="tablist" className="flex gap-2">
        {(['doctors', 'depts'] as const).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`min-h-11 rounded border px-4 text-base ${tab === k ? 'border-em-700 bg-em-50 font-semibold' : 'border-line-2 bg-card'}`}>
            {k === 'doctors' ? `Doctors (${rows.length})` : `Departments (${depts.length})`}
          </button>
        ))}
      </div>
      {tab === 'doctors' ? <Doctors rows={rows} depts={depts} /> : <Depts depts={depts} />}
    </div>
  );
}

function Doctors({ rows: initial, depts }: { rows: AdminDoctor[]; depts: AdminDept[] }): React.ReactNode {
  const [rows, setRows] = useState(initial);
  const [open, setOpen] = useState<number | null>(null);
  const [fee, setFee] = useState('');
  const [ids, setIds] = useState<number[]>([]);
  const [reason, setReason] = useState('');
  const [hist, setHist] = useState<FeeChange[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const openRow = async (d: AdminDoctor): Promise<void> => {
    setOpen(d.id);
    setFee(String(Math.round(Number(d.fee))));
    setReason('');
    setIds(d.depts.map((x) => x.id));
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
              {d.name} <span className="text-sm font-normal text-ink-3">· {d.qualification} · {d.depts.map((x) => x.nameEn).join(', ') || d.speciality}</span>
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
              <DeptPicker lang="en" label="Departments (first = main, up to 5)" first="Choose the broad department" value={ids} onChange={setIds} depts={depts} />
              <div className="flex flex-wrap gap-2">
                <button type="button" className={buttonClass('secondary', 'md')} disabled={busy || reason.trim().length < 3 || !ids.length} onClick={() => void save(d, { deptIds: ids })}>
                  Save departments
                </button>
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
              Edit fee / departments / listing
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

const NEW: AdminDept = { id: 0, parentId: null, slug: '', nameHi: '', nameEn: '', hintHi: null, hintEn: null, doctors: 0, active: true, sortOrder: 500 };

function Depts({ depts }: { depts: AdminDept[] }): React.ReactNode {
  const a = useAdminAction();
  const [f, setF] = useState<AdminDept | null>(null);
  const tops = depts.filter((d) => d.parentId === null);
  const save = (d: AdminDept, msg: string): void => {
    const body = { parentId: d.parentId, name: d.nameEn.trim(), nameHi: d.nameHi.trim(), hint: d.hintEn?.trim() || undefined, hintHi: d.hintHi?.trim() || undefined, active: d.active, sortOrder: d.sortOrder };
    void a.run(`d${d.id}`, () => call(d.id ? `/admin/doctors/depts/${d.id}` : '/admin/doctors/depts', { method: d.id ? 'PUT' : 'POST', body }), msg).then(() => setF(null));
  };
  const row = (d: AdminDept): React.ReactNode => (
    <li key={d.id} className={`flex flex-wrap items-center justify-between gap-2 border-t border-line py-2 text-base ${d.parentId ? 'pl-4' : 'font-semibold'}`}>
      <span>
        {d.nameHi} · {d.nameEn} · {d.doctors} doctors{d.active ? '' : ' · OFF'}
      </span>
      <span className="flex gap-2">
        <button type="button" onClick={() => setF(d)} className={buttonClass('ghost', 'sm')}>Edit</button>
        <button type="button" disabled={a.busy !== null} onClick={() => save({ ...d, active: !d.active }, d.active ? 'Turned off.' : 'Turned on.')} className={buttonClass('secondary', 'sm')}>{d.active ? 'Turn off' : 'Turn on'}</button>
      </span>
    </li>
  );
  return (
    <div className="space-y-3">
      <Notice err={a.err} ok={a.ok} />
      {f ? (
        <form
          className="fb-card grid gap-3 p-4 text-base sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            save(f, 'Saved.');
          }}
        >
          <label>Name (Hindi)<input className={inputCls} required minLength={2} maxLength={80} value={f.nameHi} onChange={(e) => setF({ ...f, nameHi: e.target.value })} /></label>
          <label>Name (English)<input className={inputCls} required minLength={2} maxLength={80} value={f.nameEn} onChange={(e) => setF({ ...f, nameEn: e.target.value })} /></label>
          <label>Troubles, in simple Hindi<input className={inputCls} maxLength={160} value={f.hintHi ?? ''} onChange={(e) => setF({ ...f, hintHi: e.target.value })} /></label>
          <label>Troubles, in English<input className={inputCls} maxLength={160} value={f.hintEn ?? ''} onChange={(e) => setF({ ...f, hintEn: e.target.value })} /></label>
          <label>
            Inside
            <select className={inputCls} value={f.parentId ?? 0} onChange={(e) => setF({ ...f, parentId: Number(e.target.value) || null })}>
              <option value={0}>It is a broad department</option>
              {tops.filter((x) => x.id !== f.id).map((x) => (
                <option key={x.id} value={x.id}>{x.nameEn}</option>
              ))}
            </select>
          </label>
          <label>Order<input className={inputCls} type="number" min={0} max={9999} value={f.sortOrder} onChange={(e) => setF({ ...f, sortOrder: Number(e.target.value) })} /></label>
          <div className="flex gap-2 sm:col-span-2">
            <button type="submit" disabled={a.busy !== null} className={buttonClass('primary', 'sm')}>Save</button>
            <button type="button" onClick={() => setF(null)} className={buttonClass('ghost', 'sm')}>Close</button>
          </div>
        </form>
      ) : (
        <button type="button" onClick={() => setF(NEW)} className={buttonClass('primary', 'sm')}>Add a department</button>
      )}
      <ul className="fb-card px-4 py-2">{tops.flatMap((x) => [row(x), ...depts.filter((y) => y.parentId === x.id).map(row)])}</ul>
    </div>
  );
}
