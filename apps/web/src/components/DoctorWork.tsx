'use client';

import { sayWhen } from '@fb/shared-types';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { doctorPanel } from '@/lib/i18n/ns/doctorPanel';
import Link from 'next/link';
import { startCall } from '@/lib/call-bus';
import { support as nsSupport } from '@/lib/i18n/ns/support';
import { OpenOrderChat } from './chat/OpenOrderChat';
import { useContact } from './ContactContext';
import { buttonClass } from './ui';

type MySlot = { id: number; date: string; start: string; end: string; status: string; consultNumber: string | null };
type DocConsult = { number: string; status: string; date: string; start: string; end: string; patientName: string; patientAge: number; patientGender: string; problem: string; fee: string; share: string; canFinish: boolean; hasRx?: boolean };
type Med = { name: string; dose: string; when: string; days: string };
type RxForm = { diagnosis: string; meds: Med[]; investigations: string; advice: string; followUp: string; check: boolean };
const emptyMed = (): Med => ({ name: '', dose: '', when: '', days: '' });

/** v2 P9d-2 (C158) — the doctor's slots (make / remove free ones) and his consultations (finish / cancel with reason). */
export function DoctorWork({ lang, slotMinutes, today }: { lang: Lang; slotMinutes: number; today: string }): React.ReactNode {
  const t = pickNs(lang, { doctorPanel }).doctorPanel;
  const router = useRouter();
  const contact = useContact();
  const [slots, setSlots] = useState<MySlot[]>([]);
  const [consults, setConsults] = useState<DocConsult[]>([]);
  const [date, setDate] = useState(today);
  const [from, setFrom] = useState('10:00');
  const [to, setTo] = useState('12:00');
  const [why, setWhy] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [rxFor, setRxFor] = useState<string | null>(null);
  const [rx, setRx] = useState<RxForm>({ diagnosis: '', meds: [emptyMed()], investigations: '', advice: '', followUp: '', check: false });
  const [hasRx, setHasRx] = useState<Record<string, boolean>>({});
  const field = 'h-12 w-full rounded-lg border border-line bg-white px-3 text-base';

  /** Open the prescription form — filled with what was saved before, if any. */
  const openRx = async (no: string): Promise<void> => {
    setRxFor(no);
    setOk(null);
    const r = await call<{ diagnosis: string; medicines: { name: string; dose: string; when: string; days: number }[]; investigations: string | null; advice: string | null; followUpDays: number | null } | null>(`/consultations/${no}/prescription`).catch(() => null);
    setRx(
      r
        ? { diagnosis: r.diagnosis, meds: r.medicines.length ? r.medicines.map((m) => ({ name: m.name, dose: m.dose, when: m.when, days: m.days ? String(m.days) : '' })) : [emptyMed()], investigations: r.investigations ?? '', advice: r.advice ?? '', followUp: r.followUpDays ? String(r.followUpDays) : '', check: false }
        : { diagnosis: '', meds: [emptyMed()], investigations: '', advice: '', followUp: '', check: false },
    );
  };
  const saveRx = async (no: string): Promise<void> => {
    setBusy(true);
    setErr(null);
    try {
      await call(`/doctor/consultations/${no}/prescription`, {
        method: 'PUT',
        body: {
          diagnosis: rx.diagnosis.trim(),
          medicines: rx.meds.filter((m) => m.name.trim()).map((m) => ({ name: m.name.trim(), dose: m.dose.trim(), when: m.when.trim(), days: Number(m.days) || 0 })),
          investigations: rx.investigations.trim() || undefined,
          advice: rx.advice.trim() || undefined,
          followUpDays: Number(rx.followUp) || undefined,
          noRestrictedDrugs: true,
        },
      });
      setHasRx({ ...hasRx, [no]: true });
      setRxFor(null);
      setOk(t.rxSaved);
    } catch (e) {
      setErr(errText(e, lang));
    } finally {
      setBusy(false);
    }
  };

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
      {ok ? <p role="status" className="fb-card bg-em-50 p-3 text-base text-em-700">{ok}</p> : null}
      <section className="fb-card space-y-3 p-4">
        <h2 className="text-lg font-bold">{t.consults}</h2>
        <p className="text-sm text-ink-3">{t.soon}</p>
        {consults.length === 0 ? <p className="text-base text-ink-2">{t.noConsults}</p> : null}
        <ul className="space-y-2">
          {consults.map((c) => (
            <li key={c.number} className="space-y-1 rounded-lg border border-line p-3">
              <p className="flex flex-wrap justify-between gap-2 text-base font-semibold tabular-nums">
                <span>
                  {sayWhen(c.date, c.start, lang)}
                </span>
                <span className={c.status === 'CONFIRMED' ? 'text-em-700' : 'text-ink-3'}>{t.cStatus[c.status] ?? c.status}</span>
              </p>
              <p className="text-base">{t.patient(c.patientName, c.patientAge, c.patientGender)}</p>
              <p className="text-base text-ink-2">{c.problem}</p>
              <p className="text-sm text-ink-3">
                {c.number} · {t.share(c.share)}
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                {c.status === 'CONFIRMED' ? (
                  <button type="button" className={buttonClass('primary', 'md')} onClick={() => startCall({ consultNumber: c.number })}>
                    {t.video}
                  </button>
                ) : null}
                {c.status === 'CONFIRMED' && contact.chat ? <OpenOrderChat lang={lang} orderNumber={c.number} endpoint={`/chats/consult/${c.number}`} base="/doctor-panel/chat" label={pickNs(lang, { s: nsSupport }).s.talkPatient} /> : null}
                {(c.canFinish || c.status === 'COMPLETED') && rxFor !== c.number ? (
                  <button type="button" className={buttonClass('secondary', 'md')} onClick={() => void openRx(c.number)}>
                    {c.hasRx || hasRx[c.number] ? t.rxEdit : t.rxWrite}
                  </button>
                ) : null}
                {c.hasRx || hasRx[c.number] ? (
                  <Link href={`/mera/consultations/${c.number}/parchi`} prefetch={false} className={buttonClass('ghost', 'md')}>
                    {t.rxSee}
                  </Link>
                ) : null}
              </div>
              {rxFor === c.number ? (
                <form
                  className="space-y-2 rounded-lg bg-paper p-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void saveRx(c.number);
                  }}
                >
                  <label className="block text-sm font-semibold">
                    {t.rxDiag}
                    <input required minLength={2} maxLength={500} className={`mt-1 ${field}`} value={rx.diagnosis} onChange={(e) => setRx({ ...rx, diagnosis: e.target.value })} />
                  </label>
                  {rx.meds.map((m, i) => (
                    <fieldset key={i} className="grid grid-cols-2 gap-2 rounded-lg border border-line p-2 sm:grid-cols-4">
                      <legend className="px-1 text-sm font-semibold">
                        {t.rxMed} {i + 1}
                      </legend>
                      {(['name', 'dose', 'when', 'days'] as const).map((k) => (
                        <label key={k} className={`block text-sm ${k === 'when' ? 'col-span-2 sm:col-span-1' : ''}`}>
                          {k === 'name' ? t.rxMed : k === 'dose' ? t.rxDose : k === 'when' ? t.rxWhen : t.rxDays}
                          <input
                            className={`mt-1 ${field}`}
                            maxLength={k === 'name' ? 80 : k === 'dose' ? 40 : k === 'when' ? 60 : 2}
                            inputMode={k === 'days' ? 'numeric' : undefined}
                            value={m[k]}
                            onChange={(e) => setRx({ ...rx, meds: rx.meds.map((x, j) => (j === i ? { ...x, [k]: k === 'days' ? e.target.value.replace(/\D/g, '') : e.target.value } : x)) })}
                          />
                        </label>
                      ))}
                    </fieldset>
                  ))}
                  {rx.meds.length < 15 ? (
                    <button type="button" className="min-h-12 text-base font-semibold text-em-700 underline" onClick={() => setRx({ ...rx, meds: [...rx.meds, emptyMed()] })}>
                      {t.rxAdd}
                    </button>
                  ) : null}
                  <label className="block text-sm">
                    {t.rxTests}
                    <input maxLength={500} className={`mt-1 ${field}`} value={rx.investigations} onChange={(e) => setRx({ ...rx, investigations: e.target.value })} />
                  </label>
                  <label className="block text-sm">
                    {t.rxAdvice}
                    <textarea maxLength={1000} rows={2} className="mt-1 w-full rounded-lg border border-line bg-white px-3 py-2 text-base" value={rx.advice} onChange={(e) => setRx({ ...rx, advice: e.target.value })} />
                  </label>
                  <label className="block text-sm">
                    {t.rxFollow}
                    <input inputMode="numeric" maxLength={2} className={`mt-1 ${field} w-24`} value={rx.followUp} onChange={(e) => setRx({ ...rx, followUp: e.target.value.replace(/\D/g, '') })} />
                  </label>
                  <label className="flex items-start gap-2 text-sm">
                    <input type="checkbox" required className="mt-1 h-5 w-5 shrink-0" checked={rx.check} onChange={(e) => setRx({ ...rx, check: e.target.checked })} />
                    {t.rxCheck}
                  </label>
                  <button type="submit" disabled={busy || !rx.check || rx.diagnosis.trim().length < 2} className={buttonClass('primary', 'md', true)}>
                    {t.rxSave}
                  </button>
                </form>
              ) : null}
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
        <button type="button" disabled={busy} className={buttonClass('secondary', 'md', true)} onClick={() => void run(() => call('/doctor/slots', { method: 'POST', body: { date, from, to } })).then(() => router.refresh())}>
          {t.addSlots}
        </button>
        {slots.length === 0 ? <p className="text-base text-ink-2">{t.noSlots}</p> : null}
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {slots.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-1 rounded-lg border border-line px-2 py-1 text-sm tabular-nums">
              <span>
                {sayWhen(s.date, s.start, lang)}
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
