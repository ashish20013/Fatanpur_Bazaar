'use client';

import { useEffect, useState } from 'react';
import { PAPERS_WITH_NUMBER, RIDE_DOC_KINDS, RIDE_DOCS_WITH_EXPIRY, RIDE_MAX_SEATS, RIDE_VEHICLE_KINDS, paperNumberError, type RideDocKind, type RideVehicle, type RideVehicleKind } from '@fb/shared-types';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { rideVehicles as nsRide } from '@/lib/i18n/ns/rideVehicles';
import { bffFile } from '../KycDocs';
import { PhotoPick } from '../service/PhotoPick';
import { buttonClass } from '../ui';
import { inputCls } from '../admin/form-kit';

const OK_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
const todayIst = (): string => new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10);

/** v2 P10a (C162) — the rider's ride vehicles: add one, upload its papers, see what is missing. The server decides "ready". */
export function RideVehicles({ lang, initial }: { lang: Lang; initial: RideVehicle[] }): React.ReactNode {
  const t = pickNs(lang, { r: nsRide }).r;
  const [list, setList] = useState(initial);
  const [adding, setAdding] = useState(initial.length === 0);
  const [f, setF] = useState({ kind: 'BIKE' as RideVehicleKind, regNo: '', model: '', colour: '', seats: 1 });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const reload = (): void => void call<RideVehicle[]>('/rider/ride-vehicles').then(setList).catch(() => undefined);
  useEffect(() => setF((x) => ({ ...x, seats: Math.min(x.seats, RIDE_MAX_SEATS[x.kind]) })), [f.kind]);

  async function add(): Promise<void> {
    setErr(null);
    setBusy(true);
    try {
      await call('/rider/ride-vehicles', { method: 'POST', body: { kind: f.kind, regNo: f.regNo, model: f.model, colour: f.colour || undefined, seats: f.seats } });
      setAdding(false);
      setF({ kind: 'BIKE', regNo: '', model: '', colour: '', seats: 1 });
      reload();
    } catch (e) {
      setErr(errText(e, lang));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-base text-ink-2">{t.intro}</p>
      {list.length === 0 && !adding ? <p className="rounded border border-line bg-card p-4 text-base">{t.none}</p> : null}
      {list.map((v) => (
        <Vehicle key={v.id} v={v} lang={lang} onChange={reload} />
      ))}
      {adding ? (
        <form
          className="space-y-3 rounded border border-line bg-card p-4"
          onSubmit={(e) => {
            e.preventDefault();
            void add();
          }}
        >
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t.add}>
            {RIDE_VEHICLE_KINDS.map((k) => (
              <button key={k} type="button" role="radio" aria-checked={f.kind === k} onClick={() => setF({ ...f, kind: k })} className={`min-h-12 rounded border px-4 text-base font-semibold ${f.kind === k ? 'border-em-700 bg-em-50 text-em-800' : 'border-line-2 bg-card'}`}>
                {t.kind[k]}
              </button>
            ))}
          </div>
          <label className="block text-base">
            {t.regNo}
            <input className={`${inputCls} mt-1 uppercase`} value={f.regNo} onChange={(e) => setF({ ...f, regNo: e.target.value })} maxLength={16} autoCapitalize="characters" required />
          </label>
          <label className="block text-base">
            {t.model}
            <input className={`${inputCls} mt-1`} value={f.model} onChange={(e) => setF({ ...f, model: e.target.value })} maxLength={60} required />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-base">
              {t.colour}
              <input className={`${inputCls} mt-1`} value={f.colour} onChange={(e) => setF({ ...f, colour: e.target.value })} maxLength={30} />
            </label>
            <label className="block text-base">
              {t.seats}
              <input className={`${inputCls} mt-1`} type="number" inputMode="numeric" min={1} max={RIDE_MAX_SEATS[f.kind]} value={f.seats} disabled={RIDE_MAX_SEATS[f.kind] === 1} onChange={(e) => setF({ ...f, seats: Math.max(1, Math.min(RIDE_MAX_SEATS[f.kind], Number(e.target.value) || 1)) })} />
            </label>
          </div>
          {err ? <p role="alert" className="text-base text-danger">{err}</p> : null}
          <button type="submit" disabled={busy} className={buttonClass('primary', 'lg', true)}>
            {t.save}
          </button>
        </form>
      ) : list.length < 3 ? (
        <button type="button" onClick={() => setAdding(true)} className={buttonClass('secondary', 'lg', true)}>
          + {t.add}
        </button>
      ) : null}
    </div>
  );
}

function Vehicle({ v, lang, onChange }: { v: RideVehicle; lang: Lang; onChange: () => void }): React.ReactNode {
  const t = pickNs(lang, { r: nsRide }).r;
  const [kind, setKind] = useState<RideDocKind>(v.missing[0] ?? 'RC');
  const [docNo, setDocNo] = useState('');
  const [exp, setExp] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const needsExp = RIDE_DOCS_WITH_EXPIRY.includes(kind);

  async function upload(file: File): Promise<void> {
    setMsg(null);
    const wrong = PAPERS_WITH_NUMBER.includes(kind) ? paperNumberError(kind, docNo, v.regNo) : null;
    if (wrong) return setMsg({ ok: false, text: wrong[lang] });
    if (!OK_TYPES.includes(file.type)) return setMsg({ ok: false, text: t.upTypes });
    if (file.size > 5 * 1024 * 1024) return setMsg({ ok: false, text: t.upTooBig });
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('kind', kind);
      if (docNo.trim()) fd.append('docNo', docNo.trim());
      if (needsExp && exp) fd.append('expiresOn', exp);
      fd.append('file', file);
      const res = await fetch(`/api/bff/rider/ride-vehicles/${v.id}/docs`, { method: 'POST', body: fd, headers: { 'x-requested-with': 'fb-web' }, credentials: 'same-origin' });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: { message: string; messageEn?: string } } | null;
      if (!res.ok || !json?.ok) throw new Error((lang === 'en' ? json?.error?.messageEn : undefined) ?? json?.error?.message ?? '—');
      setMsg({ ok: true, text: t.sent });
      setDocNo('');
      setExp('');
      onChange();
    } catch (e) {
      setMsg({ ok: false, text: e instanceof Error ? e.message : errText(e, lang) });
    } finally {
      setBusy(false);
    }
  }

  const tone = v.ready ? 'border-em-600 bg-em-50 text-em-800' : 'border-warn bg-paper text-ink';
  return (
    <section className="space-y-3 rounded border border-line bg-card p-4" aria-label={v.regNo}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-lg font-bold">
          {t.kind[v.kind]} · <span className="tabular-nums">{v.regNo}</span>
        </h2>
        <span className="text-base text-ink-2">{t.status[v.status]}</span>
      </div>
      <p className="text-base text-ink-2">
        {v.model}
        {v.colour ? ` · ${v.colour}` : ''}
      </p>
      <PhotoPick lang={lang} subject="VEHICLE" id={v.id} name={`${t.kind[v.kind]} ${v.model}`} />
      {v.reviewNote && v.status !== 'APPROVED' ? <p className="text-base text-danger">{t.note(v.reviewNote)}</p> : null}
      <p className={`rounded border p-3 text-base font-semibold ${tone}`}>
        {v.ready ? t.ready : v.missing.length ? t.notReady(v.missing.map((k) => t.doc[k]).join(', ')) : t.waitApproval}
      </p>
      {v.expiringSoon.map((e) => (
        <p key={e.kind} className="text-base text-danger">
          {t.expiring(t.doc[e.kind], e.expiresOn)}
        </p>
      ))}
      {v.docs.length ? (
        <ul className="divide-y divide-line">
          {v.docs.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-base">
              <span>
                {t.doc[d.kind]}
                {d.expiresOn ? <span className="text-ink-2"> · {t.until(d.expiresOn)}</span> : null}
                <span className={d.status === 'REJECTED' ? 'text-danger' : 'text-ink-2'}> · {t.docStatus[d.status]}</span>
                {d.status === 'REJECTED' && d.reviewNote ? <span className="block text-danger">{t.note(d.reviewNote)}</span> : null}
              </span>
              <a href={bffFile(d.fileUrl)} className="inline-flex min-h-12 items-center font-semibold text-em-700">
                {t.view}
              </a>
            </li>
          ))}
        </ul>
      ) : null}
      {v.status !== 'ARCHIVED' ? (
        <div className="space-y-2 border-t border-line pt-3">
          <p className="font-semibold">{t.addDoc}</p>
          <label className="block text-base">
            {t.docKind}
            <select className={`${inputCls} mt-1`} value={kind} onChange={(e) => setKind(e.target.value as RideDocKind)}>
              {RIDE_DOC_KINDS.map((k) => (
                <option key={k} value={k}>
                  {t.doc[k]}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-base">
            {kind === 'AADHAAR' ? t.docNo4 : t.docNo}
            <input className={`${inputCls} mt-1 uppercase`} value={docNo} onChange={(e) => setDocNo(e.target.value)} maxLength={kind === 'AADHAAR' ? 4 : 40} inputMode={kind === 'AADHAAR' ? 'numeric' : undefined} />
          </label>
          {kind === 'AADHAAR' ? <p className="text-sm text-ink-3">{t.aadhaarHelp}</p> : null}
          {needsExp ? (
            <label className="block text-base">
              {t.expiresOn}
              <input className={`${inputCls} mt-1`} type="date" min={todayIst()} value={exp} onChange={(e) => setExp(e.target.value)} required />
            </label>
          ) : null}
          <label className={`${buttonClass('secondary', 'lg', true)} ${busy || (needsExp && !exp) ? 'pointer-events-none opacity-60' : 'cursor-pointer'}`}>
            {t.pickFile}
            <input
              type="file"
              className="sr-only"
              accept={OK_TYPES.join(',')}
              disabled={busy || (needsExp && !exp)}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void upload(file);
              }}
            />
          </label>
          {msg ? (
            <p role={msg.ok ? 'status' : 'alert'} className={`text-base ${msg.ok ? 'text-em-700' : 'text-danger'}`}>
              {msg.text}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
