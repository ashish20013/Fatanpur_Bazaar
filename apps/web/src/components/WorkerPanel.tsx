'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { call, errText } from '@/lib/client';
import { bell } from '@/lib/bell';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { workerPanel } from '@/lib/i18n/ns/workerPanel';
import type { WorkMine } from '@fb/shared-types';
import { support as nsSupport } from '@/lib/i18n/ns/support';
import { OpenOrderChat } from './chat/OpenOrderChat';
import { WorkerAds } from './work/WorkerAds';
import { buttonClass } from './ui';

type Home = { available: boolean; skills: { id: number; name: string; nameHi: string | null }[]; skillChoices: { id: number; name: string; nameHi: string | null }[]; walletBalance: string };
type Offer = { orderNumber: string; job: string; jobEn: string; pack: string | null; quantity: number; village: string | null; date: string; slotStart: string; slotEnd: string; note: string | null; earning: string };
type Job = { orderNumber: string; status: string; done: boolean; customerName: string | null; address: string; date: string; slotStart: string; slotEnd: string; note: string | null; earning: string; items: { name: string; pack: string | null; quantity: number }[] };

/** v2 P9c-2 (C156, A49) — the worker's panel: available toggle, skills, new jobs (bell), my jobs (start / code / give back). */
export function WorkerPanel({ lang, initial, chatOn = false, mine = null, bookings = null }: { lang: Lang; initial: Home; chatOn?: boolean; mine?: WorkMine | null; bookings?: React.ReactNode }): React.ReactNode {
  const t = pickNs(lang, { workerPanel }).workerPanel;
  const [home, setHome] = useState(initial);
  const [skills, setSkills] = useState<number[]>(initial.skills.map((s) => s.id));
  const [offers, setOffers] = useState<Offer[]>([]);
  const [jobs, setJobs] = useState<Job[]>([]);
  const [otp, setOtp] = useState<Record<string, string>>({});
  const [why, setWhy] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const audio = useRef<AudioContext | null>(null);
  const seen = useRef<Set<string>>(new Set());
  // the older way (a job of the shop, first to take it) shows only where the shop has such categories
  const pool = home.skillChoices.length > 0;
  const name = (n: string, h: string | null): string => (lang === 'hi' ? (h ?? n) : n);

  const load = useCallback(async (): Promise<void> => {
    try {
      const [h, o, j] = await Promise.all([call<Home>('/worker/home'), call<Offer[]>('/worker/offers'), call<Job[]>('/worker/jobs')]);
      setHome(h);
      setJobs(j);
      setOffers(o);
      const fresh = o.filter((x) => !seen.current.has(x.orderNumber));
      if (fresh.length && seen.current.size && h.available && audio.current) bell(audio.current);
      for (const x of o) seen.current.add(x.orderNumber);
      if (!seen.current.size) seen.current.add('');
    } catch (e) {
      setErr(errText(e, lang));
    }
  }, [lang]);
  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), 20_000);
    return () => clearInterval(id);
  }, [load]);

  const run = async (key: string, fn: () => Promise<unknown>, msg: string): Promise<void> => {
    setBusy(key);
    setErr(null);
    setOk(null);
    try {
      await fn();
      setOk(msg);
      await load();
    } catch (e) {
      setErr(errText(e, lang));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-4">
      <h1 className="text-xl font-bold">{t.title}</h1>
      {!audio.current ? (
        <button type="button" className="text-sm text-em-700 underline" onClick={() => (audio.current = new AudioContext())}>
          {t.bellOn}
        </button>
      ) : null}
      {err ? <p role="alert" className="text-base text-danger">{err}</p> : null}
      {ok ? <p role="status" className="fb-card bg-em-50 p-3 text-base text-em-700">{ok}</p> : null}
      <section className="fb-card space-y-2 p-4">
        <label className="flex min-h-12 items-center justify-between gap-3 text-base font-semibold">
          {t.available}
          <input
            type="checkbox"
            className="h-6 w-6"
            checked={home.available}
            disabled={busy !== null}
            onChange={(e) => {
              const on = e.target.checked;
              if (on && !audio.current) audio.current = new AudioContext();
              void run('avail', () => call('/worker/available', { method: 'POST', body: { on } }), t.saved);
            }}
          />
        </label>
        <p className="text-sm text-ink-3">{t.availableHint}</p>
        <p className="text-sm text-ink-2">{t.wallet(home.walletBalance)}</p>
      </section>
      {bookings}
      {mine ? <WorkerAds lang={lang} initial={mine} available={home.available} onAvailable={(on) => setHome((h) => ({ ...h, available: on }))} /> : null}
      {pool ? (
      <section className="fb-card space-y-2 p-4">
        <h2 className="text-lg font-bold">{t.skills}</h2>
        {!skills.length ? <p className="text-sm text-danger">{t.skillsNone}</p> : null}
        <div className="flex flex-wrap gap-2">
          {home.skillChoices.map((c) => (
            <label key={c.id} className={`inline-flex min-h-12 items-center gap-2 rounded-full border px-4 ${skills.includes(c.id) ? 'border-em-700 bg-em-50' : 'border-line'}`}>
              <input type="checkbox" checked={skills.includes(c.id)} onChange={(e) => setSkills(e.target.checked ? [...skills, c.id] : skills.filter((x) => x !== c.id))} />
              {name(c.name, c.nameHi)}
            </label>
          ))}
        </div>
        <button type="button" className={buttonClass('secondary', 'md')} disabled={busy !== null} onClick={() => void run('skills', () => call('/worker/skills', { method: 'PUT', body: { categoryIds: skills } }), t.saved)}>
          {t.skillsSave}
        </button>
      </section>
      ) : null}
      {pool ? (
      <section className="space-y-2">
        <h2 className="text-lg font-bold">{t.offers}</h2>
        {offers.length === 0 ? <p className="fb-card p-4 text-base text-ink-2">{t.noOffers}</p> : null}
        {offers.map((o) => (
          <div key={o.orderNumber} className="fb-card space-y-1 p-3">
            <p className="font-semibold">
              {lang === 'hi' ? o.job : o.jobEn}
              {o.pack ? ` · ${o.pack}` : ''}
              {o.quantity > 1 ? ` × ${o.quantity}` : ''}
            </p>
            <p className="text-sm text-ink-3">
              {t.when(o.date, o.slotStart, o.slotEnd)}
              {o.village ? ` · ${o.village}` : ''}
            </p>
            {o.note ? <p className="text-sm text-ink-2">“{o.note}”</p> : null}
            <p className="text-base font-semibold tabular-nums text-em-700">{t.earn(o.earning)}</p>
            <button type="button" className={buttonClass('primary', 'md')} disabled={busy !== null || !home.available} onClick={() => void run(`a${o.orderNumber}`, () => call(`/worker/offers/${o.orderNumber}/accept`, { method: 'POST' }), t.taken)}>
              {t.take}
            </button>
          </div>
        ))}
      </section>
      ) : null}
      {pool || jobs.length ? (
      <section className="space-y-2">
        <h2 className="text-lg font-bold">{t.jobs}</h2>
        {jobs.length === 0 ? <p className="fb-card p-4 text-base text-ink-2">{t.noJobs}</p> : null}
        {jobs.map((j) => (
          <div key={j.orderNumber} className="fb-card space-y-2 p-3">
            <p className="font-semibold">
              {j.items.map((i) => `${i.name}${i.pack ? ` (${i.pack})` : ''}${i.quantity > 1 ? ` × ${i.quantity}` : ''}`).join(', ')}
            </p>
            <p className="text-sm text-ink-3">
              {j.orderNumber} · {t.when(j.date, j.slotStart, j.slotEnd)}
            </p>
            <p className="text-sm text-ink-2">
              {j.customerName ? `${j.customerName} · ` : ''}
              {j.address}
            </p>
            {j.note ? <p className="text-sm text-ink-2">“{j.note}”</p> : null}
            <p className="text-sm tabular-nums">{t.earn(j.earning)}</p>
            {j.done ? (
              <p className="text-base font-semibold text-em-700">{t.done}</p>
            ) : (
              <div className="flex flex-wrap items-end gap-2">
                {chatOn ? <OpenOrderChat lang={lang} orderNumber={j.orderNumber} base="/worker/chat" label={pickNs(lang, { s: nsSupport }).s.talkCustomer} /> : null}
                {j.status === 'ASSIGNED' ? (
                  <button type="button" className={buttonClass('secondary', 'md')} disabled={busy !== null} onClick={() => void run(`s${j.orderNumber}`, () => call(`/worker/jobs/${j.orderNumber}/start`, { method: 'POST' }), t.saved)}>
                    {t.start}
                  </button>
                ) : null}
                <label className="block text-sm">
                  {t.otp}
                  <input className="mt-1 h-12 w-28 rounded-xl border border-line bg-white px-3 text-base tabular-nums" inputMode="numeric" maxLength={4} value={otp[j.orderNumber] ?? ''} onChange={(e) => setOtp({ ...otp, [j.orderNumber]: e.target.value.replace(/\D/g, '') })} />
                </label>
                <button
                  type="button"
                  className={buttonClass('primary', 'md')}
                  disabled={busy !== null || (otp[j.orderNumber] ?? '').length !== 4}
                  onClick={() => void run(`c${j.orderNumber}`, () => call(`/worker/jobs/${j.orderNumber}/complete`, { method: 'POST', body: { otp: otp[j.orderNumber] } }), t.done)}
                >
                  {t.finish}
                </button>
                {j.status === 'ASSIGNED' ? (
                  <>
                    <label className="block min-w-40 flex-1 text-sm">
                      {t.giveBackReason}
                      <input className="mt-1 h-12 w-full rounded-xl border border-line bg-white px-3 text-base" maxLength={200} value={why[j.orderNumber] ?? ''} onChange={(e) => setWhy({ ...why, [j.orderNumber]: e.target.value })} />
                    </label>
                    <button
                      type="button"
                      className={buttonClass('ghost', 'md')}
                      disabled={busy !== null || (why[j.orderNumber] ?? '').trim().length < 3}
                      onClick={() => void run(`g${j.orderNumber}`, () => call(`/worker/jobs/${j.orderNumber}/give-back`, { method: 'POST', body: { reason: why[j.orderNumber] } }), t.saved)}
                    >
                      {t.giveBack}
                    </button>
                  </>
                ) : null}
              </div>
            )}
          </div>
        ))}
      </section>
      ) : null}
    </div>
  );
}
