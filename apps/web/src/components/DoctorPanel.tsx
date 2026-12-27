'use client';

import { useState } from 'react';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { doctorPanel } from '@/lib/i18n/ns/doctorPanel';
import { formatDate } from '@/lib/format';
import { PhotoPick } from './service/PhotoPick';
import { buttonClass } from './ui';

export type FeeChange = { oldFee: string | null; newFee: string; byRole: string; byName: string | null; reason: string | null; at: string };
export type DoctorMe = {
  id: number;
  name: string;
  qualification: string;
  speciality: string;
  regNo: string;
  council: string;
  experienceYears: number | null;
  languages: string | null;
  about: string | null;
  fee: string;
  available: boolean;
  listed: boolean;
  feeMax: number;
  commissionPct: string;
  feeHistory: FeeChange[];
};

/** v2 P9d-1 (C157) — the doctor's own profile: fee (his own, audited, with history), available today, languages, about. */
export function DoctorPanel({ lang, initial, children }: { lang: Lang; initial: DoctorMe; children?: React.ReactNode }): React.ReactNode {
  const t = pickNs(lang, { doctorPanel }).doctorPanel;
  const [me, setMe] = useState(initial);
  const [fee, setFee] = useState(String(Math.round(Number(initial.fee))));
  const [reason, setReason] = useState('');
  const [languages, setLanguages] = useState(initial.languages ?? '');
  const [about, setAbout] = useState(initial.about ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const field = 'h-12 w-full rounded-xl border border-line bg-white px-3 text-base';

  const save = async (body: Record<string, unknown>): Promise<void> => {
    setBusy(true);
    setErr(null);
    setOk(null);
    try {
      setMe(await call<DoctorMe>('/doctor/me', { method: 'PUT', body }));
      setOk(t.saved);
      setReason('');
    } catch (e) {
      setErr(errText(e, lang));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold">{t.title}</h1>
        <p className="text-base font-semibold">{me.name}</p>
        <p className="text-sm text-ink-3">
          {me.qualification} · {me.speciality}
        </p>
        <p className="text-sm text-ink-3">{t.verified(me.council, me.regNo)}</p>
      </div>
      <div className="fb-card p-4">
        <PhotoPick lang={lang} subject="DOCTOR" id={me.id} name={me.name} />
      </div>
      {!me.listed ? <p className="fb-card bg-au-50 p-3 text-base">{t.hidden}</p> : null}
      {err ? <p role="alert" className="text-base text-danger">{err}</p> : null}
      {ok ? <p role="status" className="fb-card bg-em-50 p-3 text-base text-em-700">{ok}</p> : null}
      <section className="fb-card space-y-2 p-4">
        <label className="flex min-h-12 items-center justify-between gap-3 text-base font-semibold">
          {t.available}
          <input type="checkbox" className="h-6 w-6" checked={me.available} disabled={busy} onChange={(e) => void save({ available: e.target.checked })} />
        </label>
        <p className="text-sm text-ink-3">{t.availableHint}</p>
      </section>
      {children}
      <form
        className="fb-card space-y-3 p-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save({ fee: Number(fee), reason: reason.trim() || undefined, languages: languages.trim() || null, about: about.trim() || null });
        }}
      >
        <div>
          <label htmlFor="dp-fee" className="mb-1 block text-base font-semibold">{t.fee}</label>
          <input id="dp-fee" required inputMode="numeric" pattern="[0-9]{1,5}" maxLength={5} value={fee} onChange={(e) => setFee(e.target.value.replace(/\D/g, ''))} className={`${field} tabular-nums`} />
          <p className="mt-1 text-sm text-ink-3">{t.feeHelp(me.feeMax, me.commissionPct)}</p>
        </div>
        {fee !== String(Math.round(Number(me.fee))) ? (
          <div>
            <label htmlFor="dp-why" className="mb-1 block text-base">{t.feeReason}</label>
            <input id="dp-why" maxLength={255} value={reason} onChange={(e) => setReason(e.target.value)} className={field} />
          </div>
        ) : null}
        <div>
          <label htmlFor="dp-lang" className="mb-1 block text-base font-semibold">{t.languages}</label>
          <input id="dp-lang" maxLength={120} value={languages} onChange={(e) => setLanguages(e.target.value)} className={field} />
        </div>
        <div>
          <label htmlFor="dp-about" className="mb-1 block text-base font-semibold">{t.about}</label>
          <textarea id="dp-about" maxLength={1000} rows={3} value={about} onChange={(e) => setAbout(e.target.value)} className="w-full rounded-xl border border-line bg-white px-3 py-2 text-base" />
          <p className="mt-1 text-sm text-ink-3">{t.aboutHelp}</p>
        </div>
        <button type="submit" disabled={busy} className={buttonClass('primary', 'md', true)}>
          {t.save}
        </button>
      </form>
      <section className="fb-card space-y-2 p-4">
        <h2 className="text-lg font-bold">{t.history}</h2>
        <ul className="space-y-1">
          {me.feeHistory.map((h, i) => (
            <li key={i} className="text-sm text-ink-2">
              <span className="tabular-nums">{h.oldFee === null ? '' : `₹${h.oldFee} → `}₹{h.newFee}</span> · {h.byRole === 'DOCTOR' ? t.byYou : t.byAdmin(h.byName)} · {formatDate(h.at, lang)}
              {h.reason && h.reason !== 'registration' ? ` · ${h.reason}` : h.oldFee === null ? ` · ${t.first}` : ''}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
