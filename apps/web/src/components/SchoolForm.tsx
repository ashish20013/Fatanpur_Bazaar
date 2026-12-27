'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { LISTING_KINDS, type ListingView, type VillageOption } from '@fb/shared-types';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { schools as nsSchools } from '@/lib/i18n/ns/schools';
import { PhotoPick } from './service/PhotoPick';
import { buttonClass } from './ui';

const field = 'h-12 w-full rounded-xl border border-line bg-white px-3 text-base';

/** v2 P9b-2 (C154) — "अपना स्कूल / कोचिंग जोड़ें": goes to the admin for review; the sender sees the status. */
export function SchoolForm({ lang, villages, mine }: { lang: Lang; villages: VillageOption[]; mine: ListingView[] }): React.ReactNode {
  const t = pickNs(lang, { schools: nsSchools }).schools;
  const router = useRouter();
  const [f, setF] = useState({ kind: 'SCHOOL', name: '', villageId: '', villageText: '', address: '', classes: '', medium: '', feesText: '', timings: '', about: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const set = (k: keyof typeof f, v: string): void => setF({ ...f, [k]: v });
  const picked = villages.find((v) => String(v.id) === f.villageId);

  async function submit(e: React.FormEvent): Promise<void> {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    setOk(null);
    try {
      await call('/listings', {
        method: 'POST',
        body: {
          kind: f.kind,
          name: f.name.trim(),
          villageId: picked ? picked.id : null,
          villageText: picked ? (picked.nameHi ?? picked.name) : f.villageText.trim(),
          address: f.address.trim(),
          classes: f.classes.trim(),
          medium: f.medium.trim() || null,
          feesText: f.feesText.trim() || null,
          timings: f.timings.trim() || null,
          about: f.about.trim() || null,
        },
      });
      setOk(t.sent);
      setF({ kind: 'SCHOOL', name: '', villageId: '', villageText: '', address: '', classes: '', medium: '', feesText: '', timings: '', about: '' });
      router.refresh();
    } catch (e2) {
      setErr(errText(e2, lang));
    } finally {
      setBusy(false);
    }
  }

  const input = (k: keyof typeof f, label: string, ph?: string, max = 120, required = false) => (
    <label className="block text-base">
      {label}
      <input className={`${field} mt-1`} value={f[k]} onChange={(e) => set(k, e.target.value)} placeholder={ph} maxLength={max} required={required} />
    </label>
  );

  return (
    <div className="space-y-4">
      <form onSubmit={(e) => void submit(e)} className="fb-card space-y-3 p-4">
        <fieldset className="flex flex-wrap gap-2">
          <legend className="mb-1 text-base font-semibold">{t.kind}</legend>
          {LISTING_KINDS.map((k) => (
            <label key={k} className={`inline-flex min-h-12 items-center gap-2 rounded-full border px-4 ${f.kind === k ? 'border-em-700 bg-em-50' : 'border-line'}`}>
              <input type="radio" name="kind" value={k} checked={f.kind === k} onChange={() => set('kind', k)} />
              {t[k]}
            </label>
          ))}
        </fieldset>
        {input('name', t.name, undefined, 150, true)}
        <label className="block text-base">
          {t.villagePick}
          <select className={`${field} mt-1`} value={f.villageId} onChange={(e) => set('villageId', e.target.value)}>
            <option value="">{t.villageOther}</option>
            {villages.map((v) => (
              <option key={v.id} value={v.id}>
                {lang === 'hi' ? (v.nameHi ?? v.name) : v.name}
              </option>
            ))}
          </select>
        </label>
        {!picked ? input('villageText', t.villageText, undefined, 120, true) : null}
        {input('address', t.address, undefined, 300, true)}
        {input('classes', t.classes, t.classesPh, 120, true)}
        {input('medium', t.medium, t.mediumPh, 60)}
        {input('feesText', t.fees, t.feesPh, 120)}
        {input('timings', t.timings, t.timingsPh, 120)}
        <label className="block text-base">
          {t.about}
          <textarea className="mt-1 min-h-24 w-full rounded-xl border border-line bg-white p-3 text-base" value={f.about} onChange={(e) => set('about', e.target.value)} maxLength={1000} />
        </label>
        {err ? <p role="alert" className="text-base text-danger">{err}</p> : null}
        {ok ? <p role="status" className="rounded bg-em-50 p-3 text-base text-em-700">{ok}</p> : null}
        <button type="submit" className={buttonClass('primary', 'lg')} disabled={busy}>
          {t.send}
        </button>
      </form>
      {mine.length ? (
        <section className="space-y-2">
          <h2 className="text-lg font-bold">{t.mine}</h2>
          <ul className="space-y-1">
            {mine.map((m) => (
              <li key={m.id} className="fb-card p-3 text-base">
                {m.name} · {m.villageText} — <span className="text-ink-2">{t.status[m.status ?? ''] ?? m.status}</span>
                {m.reason ? <span className="block text-sm text-danger">{m.reason}</span> : null}
                {m.status === 'PENDING' || m.status === 'APPROVED' ? (
                  <div className="pt-2">
                    <PhotoPick lang={lang} subject="LISTING" id={m.id} name={m.name} />
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
