'use client';

import { plainCode } from '@fb/shared-types/dist/plain-code';
import { useState } from 'react';
import type { RideLegalCheck, RideVehicle } from '@fb/shared-types';
import { call, errText } from '@/lib/client';
import { formatDate } from '@/lib/format';
import { bffFile } from '../KycDocs';
import { buttonClass } from '../ui';
import { Notice, inputCls, textareaCls } from './form-kit';

const STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'ARCHIVED'] as const;
const todayIst = (): string => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);

/**
 * v2 P10a (C162) — rides.verify: every ride vehicle with its papers; accept / reject each paper, approve / reject the
 * vehicle (reason required, the rider sees it). "Ready" is the server's verdict. Below: the owner's legal-check record —
 * rides cannot be switched on without a current one; only the global admin adds it.
 */
export function RideVehiclesAdmin({ rows: initial, legal: initialLegal, isOwner }: { rows: RideVehicle[]; legal: RideLegalCheck[]; isOwner: boolean }): React.ReactNode {
  const [rows, setRows] = useState(initial);
  const [filter, setFilter] = useState<(typeof STATUSES)[number] | ''>('PENDING');
  const [note, setNote] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [legal, setLegal] = useState(initialLegal);
  const [lf, setLf] = useState({ checkedOn: todayIst(), validUntil: '', summary: '' });

  const reload = async (): Promise<void> => setRows(await call<RideVehicle[]>('/admin/ride-vehicles'));
  async function act(path: string, body: Record<string, string | boolean | undefined>, done: string): Promise<void> {
    setBusy(true);
    setMsg(null);
    try {
      await call(path, { method: 'POST', body });
      await reload();
      setMsg({ ok: true, text: done });
    } catch (e) {
      setMsg({ ok: false, text: errText(e, 'en') });
    } finally {
      setBusy(false);
    }
  }
  async function addLegal(): Promise<void> {
    setBusy(true);
    setMsg(null);
    try {
      setLegal(await call<RideLegalCheck[]>('/admin/ride-legal-checks', { method: 'POST', body: lf }));
      setLf({ checkedOn: todayIst(), validUntil: '', summary: '' });
      setMsg({ ok: true, text: 'Legal check saved. Rides can now be switched on in Features.' });
    } catch (e) {
      setMsg({ ok: false, text: errText(e, 'en') });
    } finally {
      setBusy(false);
    }
  }

  const shown = rows.filter((r) => !filter || r.status === filter);
  const current = legal.find((l) => l.validUntil >= todayIst());
  return (
    <div className="space-y-4">
      <Notice err={msg && !msg.ok ? msg.text : null} ok={msg?.ok ? msg.text : null} />
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Status">
        {(['', ...STATUSES] as const).map((s) => (
          <button key={s || 'all'} type="button" role="tab" aria-selected={filter === s} onClick={() => setFilter(s)} className={`min-h-11 rounded border px-3 text-base ${filter === s ? 'border-em-700 bg-em-50 font-semibold' : 'border-line-2 bg-card'}`}>
            {s || 'All'} ({s ? rows.filter((r) => r.status === s).length : rows.length})
          </button>
        ))}
      </div>
      {shown.length === 0 ? <p className="rounded border border-line bg-card p-4 text-base">No vehicles here.</p> : null}
      {shown.map((v) => (
        <section key={v.id} className="space-y-2 rounded border border-line bg-card p-4" aria-label={v.regNo}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-lg font-bold">
              {v.kind} · <span className="tabular-nums">{v.regNo}</span> · {v.model}
              {v.colour ? ` · ${v.colour}` : ''} · {v.seats} seat{v.seats > 1 ? 's' : ''}
            </h2>
            <span className="text-base">{plainCode(v.status)}</span>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-base text-ink-2">
            <span>Rider: {v.riderName ?? `#${v.riderId}`}</span>
            <label className="inline-flex min-h-11 items-center gap-2">
              <input type="checkbox" checked={v.rideOnly ?? false} disabled={busy} onChange={(e) => void act(`/admin/ride-vehicles/riders/${v.riderId}/work`, { rideOnly: e.target.checked }, e.target.checked ? 'Only rides from now on' : 'Deliveries and rides')} />
              Rider (part time): rides first, no deliveries of ours
            </label>
          </div>
          <p className={`text-base font-semibold ${v.ready ? 'text-em-700' : 'text-danger'}`}>
            {v.ready ? 'Ready for rides' : v.missing.length ? `Missing / out of date: ${v.missing.join(', ')}` : 'Papers OK — approve the vehicle'}
          </p>
          {v.expiringSoon.map((e) => (
            <p key={e.kind} className="text-base text-danger">
              {e.kind} runs out {formatDate(e.expiresOn)}
            </p>
          ))}
          <ul className="divide-y divide-line">
            {v.docs.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center gap-2 py-2 text-base">
                <span className="min-w-40 flex-1">
                  <b>{plainCode(d.kind)}</b>
                  {d.docNo ? ` · ${d.docNo}` : ''}
                  {d.expiresOn ? ` · until ${formatDate(d.expiresOn)}` : ''} · {plainCode(d.status)}
                  {d.reviewNote ? <span className="block text-ink-2">Note: {d.reviewNote}</span> : null}
                </span>
                <a href={bffFile(d.fileUrl)} className="inline-flex min-h-11 items-center font-semibold text-em-700">
                  Open
                </a>
                {d.status !== 'ACCEPTED' ? (
                  <button type="button" disabled={busy} onClick={() => void act(`/admin/ride-vehicles/docs/${d.id}/review`, { status: 'ACCEPTED' }, `${d.kind} accepted`)} className={buttonClass('secondary')}>
                    Accept
                  </button>
                ) : null}
                {d.status !== 'REJECTED' ? (
                  <>
                    <input aria-label={`Reason to reject ${d.kind}`} placeholder="Reason to reject" className={`${inputCls} max-w-56`} value={note[`d${d.id}`] ?? ''} onChange={(e) => setNote({ ...note, [`d${d.id}`]: e.target.value })} maxLength={255} />
                    <button type="button" disabled={busy} onClick={() => void act(`/admin/ride-vehicles/docs/${d.id}/review`, { status: 'REJECTED', note: note[`d${d.id}`] }, `${d.kind} rejected`)} className={`${buttonClass('ghost')} text-danger`}>
                      Reject
                    </button>
                  </>
                ) : null}
              </li>
            ))}
            {v.docs.length === 0 ? <li className="py-2 text-base text-ink-2">No papers uploaded yet.</li> : null}
          </ul>
          <div className="flex flex-wrap items-center gap-2 border-t border-line pt-2">
            {v.status !== 'APPROVED' ? (
              <button type="button" disabled={busy} onClick={() => void act(`/admin/ride-vehicles/${v.id}/review`, { status: 'APPROVED' }, `${v.regNo} approved`)} className={buttonClass('primary')}>
                Approve vehicle
              </button>
            ) : null}
            <input aria-label={`Reason for ${v.regNo}`} placeholder="Reason (reject / remove)" className={`${inputCls} max-w-64`} value={note[`v${v.id}`] ?? ''} onChange={(e) => setNote({ ...note, [`v${v.id}`]: e.target.value })} maxLength={255} />
            {v.status !== 'REJECTED' ? (
              <button type="button" disabled={busy} onClick={() => void act(`/admin/ride-vehicles/${v.id}/review`, { status: 'REJECTED', note: note[`v${v.id}`] }, `${v.regNo} rejected`)} className={`${buttonClass('ghost')} text-danger`}>
                Reject
              </button>
            ) : null}
            {v.status !== 'ARCHIVED' ? (
              <button type="button" disabled={busy} onClick={() => void act(`/admin/ride-vehicles/${v.id}/review`, { status: 'ARCHIVED', note: note[`v${v.id}`] }, `${v.regNo} removed`)} className={buttonClass('ghost')}>
                Remove
              </button>
            ) : null}
          </div>
        </section>
      ))}

      <section className="space-y-3 rounded border border-line bg-card p-4" aria-labelledby="legal-h">
        <h2 id="legal-h" className="text-lg font-bold">
          Legal check (owner)
        </h2>
        <p className="text-base text-ink-2">
          Your own record that bike / auto / taxi rides are allowed here (permit, insurance, RTO). The software only keeps the record — it gives no legal opinion. Rides cannot be switched on without a current one.
        </p>
        <p className={`text-base font-semibold ${current ? 'text-em-700' : 'text-danger'}`}>{current ? `Current: valid until ${formatDate(current.validUntil)}` : 'No current record — rides cannot be switched on.'}</p>
        <ul className="divide-y divide-line">
          {legal.map((l) => (
            <li key={l.id} className="py-2 text-base">
              <b>
                {formatDate(l.checkedOn)} → {formatDate(l.validUntil)}
              </b>{' '}
              · {l.byName ?? '—'}
              <span className="block whitespace-pre-line text-ink-2">{l.summary}</span>
            </li>
          ))}
        </ul>
        {isOwner ? (
          <form
            className="grid gap-3 sm:grid-cols-2"
            onSubmit={(e) => {
              e.preventDefault();
              void addLegal();
            }}
          >
            <label className="block text-base">
              Checked on
              <input type="date" max={todayIst()} className={`${inputCls} mt-1`} value={lf.checkedOn} onChange={(e) => setLf({ ...lf, checkedOn: e.target.value })} required />
            </label>
            <label className="block text-base">
              Valid until
              <input type="date" min={todayIst()} className={`${inputCls} mt-1`} value={lf.validUntil} onChange={(e) => setLf({ ...lf, validUntil: e.target.value })} required />
            </label>
            <label className="block text-base sm:col-span-2">
              What was checked (who, which permit / insurance, reference)
              <textarea className={`${textareaCls} mt-1`} value={lf.summary} onChange={(e) => setLf({ ...lf, summary: e.target.value })} minLength={10} maxLength={600} required />
            </label>
            <button type="submit" disabled={busy} className={`${buttonClass('primary')} sm:col-span-2`}>
              Save legal check
            </button>
          </form>
        ) : (
          <p className="text-base text-ink-2">Only the owner (global admin) can add a legal check.</p>
        )}
      </section>
    </div>
  );
}
