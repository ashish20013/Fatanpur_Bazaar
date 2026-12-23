'use client';

import { useCallback, useEffect, useState } from 'react';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { doctorPanel } from '@/lib/i18n/ns/doctorPanel';
import { buttonClass } from './ui';

type MySlot = { id: number; date: string; start: string; end: string; status: string; consultNumber: string | null };
type DocConsult = { number: string; status: string; date: string; start: string; end: string; patientName: string; patientAge: number; patientGender: string; problem: string; fee: string; share: string; canFinish: boolean };

/** v2 P9d-2 (C158) — the doctor's slots (make / remove free ones) and his consultations (finish / cancel with reason). */
export function DoctorWork({ lang, slotMinutes, today }: { lang: Lang; slotMinutes: number; today: string }): React.ReactNode {
  const t = pickNs(lang, { doctorPanel }).doctorPanel;
  const [slots, setSlots] = useState<MySlot[]>([]);
  const [consults, setConsults] = useState<DocConsult[]>([]);
  const [date, setDate] = useState(today);
  const [from, setFrom] = useState('10:00');
  const [to, setTo] = useState('12:00');
  const [why, setWhy] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const field = 'h-12 w-full rounded-xl border border-line bg-white px-3 text-base';

  const load = useCallback(async (): Promise<void> => {
    try {
      const [s, c] = await Promise.all([call<MySlot[]>('/doctor/slots'), call<DocConsult[]>('/doctor/consultations')]);
      setSlots(s);
      setConsults(c);
    } catch (e) {
      setErr(errText(e, lang));
    }
  }, [lang]);
  useEffect(() => {
    void load();
  }, [load]);
  const run = async (fn: () => Promise<unknown>): Promise<void> => {
    setBusy(true);
    setErr(null);
    try {
      await fn();
      await load();
    } catch (e) {
      setErr(errText(e, lang));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      {err ? <p role="alert" className="text-base text-danger">{err}</p> : null}
      <section className="fb-card space-y-3 p-4">
        <h2 className="text-lg font-bold">{t.consults}</h2>
        {consults.length === 0 ? <p className="text-base text-ink-2">{t.noConsults}</p> : null}
        <ul className="space-y-2">
          {consults.map((c) => (
            <li key={c.number} className="space-y-1 rounded-xl border border-line p-3">
              <p className="flex flex-wrap justify-between gap-2 text-base font-semibold tabular-nums">
                <span>
                  {c.date} · {c.start}–{c.end}
                </span>
                <span className={c.status === 'CONFIRMED' ? 'text-em-700' : 'text-ink-3'}>{t.cStatus[c.status] ?? c.status}</span>
              </p>
              <p className="text-base">{t.patient(c.patientName, c.patientAge, c.patientGender)}</p>
              <p className="text-base text-ink-2">{c.problem}</p>
              <p className="text-sm text-ink-3">
                {c.number} · {t.share(c.share)}
              </p>
              {c.status === 'CONFIRMED' ? (
                <div className="flex flex-wrap items-end gap-2 pt-1">
                  {c.canFinish ? (
                    <button type="button" disabled={busy} className={buttonClass('primary', 'md')} onClick={() => void run(() => call(`/doctor/consultations/${c.number}/complete`, { method: 'POST', body: {} }))}>
                      {t.finish}
                    </button>
                  ) : null}
                  <label className="block min-w-48 flex-1 text-sm">
                    {t.cancelWhy}
                    <input className={`mt-1 ${field}`} maxLength={255} value={why[c.number] ?? ''} onChange={(e) => setWhy({ ...why, [c.number]: e.target.value })} />
                  </label>
                  <button type="button" disabled={busy || (why[c.number] ?? '').trim().length < 3} className={buttonClass('ghost', 'md')} onClick={() => void run(() => call(`/doctor/consultations/${c.number}/cancel`, { method: 'POST', body: { reason: why[c.number] } }))}>
                    {t.cancel}
                  </button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      </section>
      <section className="fb-card space-y-3 p-4">
        <h2 className="text-lg font-bold">{t.slotsTitle}</h2>
        <p className="text-sm text-ink-3">{t.slotsHelp(slotMinutes)}</p>
        <div className="grid grid-cols-3 gap-2">
          <label className="block text-sm">
            {t.date}
            <input type="date" className={`mt-1 ${field}`} min={today} value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <label className="block text-sm">
            {t.from}
            <input type="time" className={`mt-1 ${field}`} value={from} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="block text-sm">
            {t.to}
            <input type="time" className={`mt-1 ${field}`} value={to} onChange={(e) => setTo(e.target.value)} />
          </label>
        </div>
        <button type="button" disabled={busy} className={buttonClass('secondary', 'md', true)} onClick={() => void run(() => call('/doctor/slots', { method: 'POST', body: { date, from, to } }))}>
          {t.addSlots}
        </button>
        {slots.length === 0 ? <p className="text-base text-ink-2">{t.noSlots}</p> : null}
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {slots.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-1 rounded-xl border border-line px-2 py-1 text-sm tabular-nums">
              <span>
                {s.date.slice(5)} {s.start}
                <span className="block text-ink-3">{t.slotStatus[s.status] ?? s.status}</span>
              </span>
              {s.status === 'OPEN' ? (
                <button type="button" disabled={busy} className="min-h-12 px-2 text-sm text-danger underline" onClick={() => void run(() => call(`/doctor/slots/${s.id}`, { method: 'DELETE' }))}>
                  {t.remove}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
