'use client';

import { useState } from 'react';
import { WORK_GROUPS, WORK_UNITS, type WorkAdMine, type WorkMine, type WorkUnit } from '@fb/shared-types';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { work as nsWork } from '@/lib/i18n/ns/work';
import { KycDocs } from '../KycDocs';
import { PhotoPick } from '../service/PhotoPick';
import { buttonClass } from '../ui';
import { updatedText } from './WorkList';

const input = 'mt-1 h-12 w-full rounded border border-line-2 bg-card px-3 text-body';
type Form = { id: number | null; typeId: string; title: string; mode: 'FIXED' | 'TALK'; price: string; unit: WorkUnit; about: string };
const empty: Form = { id: null, typeId: '', title: '', mode: 'FIXED', price: '', unit: 'JOB', about: '' };

/** v2 P14e (C195) — what he does and for how much: his own list, the papers it waits for, and why customers do not see it (if so). */
export function WorkerAds({ lang, initial, available, onAvailable }: { lang: Lang; initial: WorkMine; available: boolean; onAvailable: (on: boolean) => void }): React.ReactNode {
  const w = pickNs(lang, { w: nsWork }).w;
  const [m, setM] = useState(initial);
  const [f, setF] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function run(fn: () => Promise<WorkMine>): Promise<void> {
    setErr(null);
    setBusy(true);
    try {
      const x = await fn();
      setM(x);
      onAvailable(x.available); // the first job turns it on
      setF(null);
    } catch (e) {
      setErr(errText(e, lang));
    } finally {
      setBusy(false);
    }
  }
  const change = (id: number, what: string): void => void run(() => call<WorkMine>(`/worker/ads/${id}/change`, { method: 'POST', body: { do: what } }));
  const edit = (a: WorkAdMine): void => setF({ id: a.id, typeId: String(a.typeId), title: a.title, mode: a.priceMode, price: a.price ? String(Number(a.price)) : '', unit: a.unit, about: a.about ?? '' });
  const ok = f && f.typeId && f.title.trim().length >= 3 && (f.mode === 'TALK' || Number(f.price) >= 10);

  return (
    <section className="space-y-2" aria-labelledby="my-work">
      <h2 id="my-work" className="text-lg font-bold">{w.myWork}</h2>
      {m.missing.length ? (
        <>
          <p className="rounded border border-danger bg-card p-3 text-base">{w.missing}</p>
          <KycDocs lang={lang} kinds={m.missing} />
        </>
      ) : m.ads.length && !available ? (
        <p className="rounded border border-danger bg-card p-3 text-base">{w.away}</p>
      ) : null}
      {!m.ads.length ? <p className="fb-card p-4 text-base text-ink-2">{w.noAds}</p> : null}
      {m.ads.map((a) => (
        <div key={a.id} className="fb-card space-y-2 p-3 text-base">
          <p className="flex flex-wrap justify-between gap-2">
            <b className="text-body">{a.title}</b>
            <b className="tabular-nums">{a.price ? `₹${Number(a.price)} ${w.unit[a.unit]}` : w.talkPrice}</b>
          </p>
          {a.about ? <p className="text-ink-2">{a.about}</p> : null}
          <p className={a.hiddenReason || !a.on ? 'font-semibold text-danger' : 'text-sm text-ink-3'}>{a.hiddenReason ? w.hidden(a.hiddenReason) : a.on ? updatedText(w, a.updatedAt, lang) : w.isOff}</p>
          <PhotoPick lang={lang} subject="WORK_AD" id={a.id} name={a.title} />
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => change(a.id, a.on ? 'REFRESH' : 'ON')} className={buttonClass('secondary', 'md')}>
              {a.on ? w.fresh : w.on}
            </button>
            <button type="button" disabled={busy} onClick={() => edit(a)} className={buttonClass('ghost', 'md')}>
              {w.edit}
            </button>
            {a.on ? (
              <button type="button" disabled={busy} onClick={() => change(a.id, 'OFF')} className={buttonClass('ghost', 'md')}>
                {w.off}
              </button>
            ) : (
              <button type="button" disabled={busy} onClick={() => change(a.id, 'REMOVE')} className={`${buttonClass('ghost', 'md')} text-danger`}>
                {w.remove}
              </button>
            )}
          </div>
        </div>
      ))}
      {f ? (
        <form
          className="fb-card space-y-3 p-4 text-base"
          onSubmit={(e) => {
            e.preventDefault();
            if (!ok) return;
            const body = { typeId: Number(f.typeId), title: f.title.trim(), about: f.about.trim() || undefined, priceMode: f.mode, price: f.mode === 'FIXED' ? Number(f.price) : undefined, unit: f.unit };
            void run(() => call<WorkMine>(f.id ? `/worker/ads/${f.id}` : '/worker/ads', { method: f.id ? 'PUT' : 'POST', body }));
          }}
        >
          <label className="block">
            {w.kind}
            <select className={input} value={f.typeId} onChange={(e) => setF({ ...f, typeId: e.target.value })}>
              <option value="">{w.pickKind}</option>
              {WORK_GROUPS.map((g) => (
                <optgroup key={g} label={w.group[g]}>
                  {m.types.filter((t) => t.group === g).map((t) => (
                    <option key={t.id} value={t.id}>
                      {lang === 'hi' ? t.nameHi : t.nameEn}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </label>
          <label className="block">
            {w.jobName}
            <input className={input} value={f.title} placeholder={w.jobHint} maxLength={80} onChange={(e) => setF({ ...f, title: e.target.value })} />
          </label>
          <fieldset>
            <legend>{w.priceHow}</legend>
            <div className="mt-1 grid grid-cols-2 gap-2">
              {(['FIXED', 'TALK'] as const).map((k) => (
                <label key={k} className={`flex min-h-12 items-center gap-2 rounded border px-3 ${f.mode === k ? 'border-em-700 bg-em-50 font-semibold' : 'border-line-2'}`}>
                  <input type="radio" name="wmode" className="h-5 w-5" checked={f.mode === k} onChange={() => setF({ ...f, mode: k })} />
                  {k === 'FIXED' ? w.fixed : w.talkMode}
                </label>
              ))}
            </div>
          </fieldset>
          {f.mode === 'FIXED' ? (
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                {w.price}
                <input inputMode="numeric" className={`${input} tabular-nums`} value={f.price} onChange={(e) => setF({ ...f, price: e.target.value.replace(/\D/g, '').slice(0, 6) })} />
              </label>
              <label className="block">
                {w.per}
                <select className={input} value={f.unit} onChange={(e) => setF({ ...f, unit: e.target.value as WorkUnit })}>
                  {WORK_UNITS.map((x) => (
                    <option key={x} value={x}>
                      {w.unit[x]}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          ) : null}
          <label className="block">
            {w.about}
            <textarea className="mt-1 w-full rounded border border-line-2 bg-card px-3 py-2 text-body" rows={2} maxLength={300} value={f.about} onChange={(e) => setF({ ...f, about: e.target.value })} />
          </label>
          <button type="submit" disabled={busy || !ok} className={buttonClass('primary', 'lg', true)}>
            {w.save}
          </button>
          <button type="button" onClick={() => setF(null)} className={buttonClass('ghost', 'md', true)}>
            {w.close}
          </button>
        </form>
      ) : (
        <button type="button" onClick={() => setF(empty)} className={buttonClass('primary', 'md', true)}>
          {w.add}
        </button>
      )}
      {err ? <p role="alert" className="text-base text-danger">{err}</p> : null}
    </section>
  );
}
