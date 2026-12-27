'use client';

import { sayTime } from '@fb/shared-types';
import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { consult as nsConsult } from '@/lib/i18n/ns/consult';
import { buttonClass } from './ui';

export type OpenSlot = { id: number; date: string; start: string; end: string };

/** v2 P9d-2 (C158) — pick a free time, patient details, consent (TPG 2020), pay first (wallet now or online). */
export function ConsultBook({ lang, doctorId, fee, slots, signedIn, defaultName }: { lang: Lang; doctorId: number; fee: string; slots: OpenSlot[]; signedIn: boolean; defaultName: string }): React.ReactNode {
  const t = pickNs(lang, { consult: nsConsult }).consult;
  const router = useRouter();
  const days = useMemo(() => [...new Set(slots.map((s) => s.date))], [slots]);
  const [day, setDay] = useState(days[0] ?? '');
  const [slot, setSlot] = useState<number | null>(null);
  const [name, setName] = useState(defaultName);
  const [age, setAge] = useState('');
  const [gender, setGender] = useState<'F' | 'M' | 'O' | ''>('');
  const [problem, setProblem] = useState('');
  const [consent, setConsent] = useState(false);
  const [pay, setPay] = useState<'WALLET' | 'ONLINE'>('WALLET');
  const [wallet, setWallet] = useState<string | null>(null);
  const [online, setOnline] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const field = 'h-12 w-full rounded-xl border border-line bg-white px-3 text-base';

  useEffect(() => {
    if (!signedIn) return;
    void call<{ balance: string }>('/users/me/wallet?perPage=1').then((w) => setWallet(w.balance), () => undefined);
    void call<{ gateway: boolean }>('/payments/methods').then((m) => setOnline(Boolean(m.gateway)), () => undefined);
  }, [signedIn]);
  useEffect(() => {
    if (wallet !== null && Number(wallet) < Number(fee) && online) setPay('ONLINE');
  }, [wallet, fee, online]);

  if (!slots.length) return <p className="fb-card p-4 text-base text-ink-2">{t.noSlots}</p>;

  const submit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (!slot || !gender) return;
    setBusy(true);
    setErr(null);
    try {
      const c = await call<{ number: string; status: string }>('/consultations', { method: 'POST', body: { doctorId, slotId: slot, patientName: name.trim(), patientAge: Number(age), patientGender: gender, problem: problem.trim(), consent: true, payMethod: pay } });
      if (c.status === 'PENDING_PAYMENT') {
        const s = await call<{ paymentSessionId: string; mode: string }>(`/consultations/${c.number}/pay`, { method: 'POST', body: {} });
        router.push(`/pay/s?sid=${encodeURIComponent(s.paymentSessionId)}&m=${s.mode === 'PROD' ? 'p' : 't'}&o=${encodeURIComponent(c.number)}`);
        return;
      }
      router.push(`/mera/consultations/${c.number}`);
    } catch (e2) {
      setErr(errText(e2, lang));
      setBusy(false);
    }
  };

  return (
    <form onSubmit={(e) => void submit(e)} className="space-y-4">
      <section className="fb-card space-y-3 p-4">
        <h2 className="text-lg font-bold">{t.slots}</h2>
        <div className="flex gap-2 overflow-x-auto pb-1">
          {days.map((d) => (
            <button key={d} type="button" onClick={() => { setDay(d); setSlot(null); }} aria-pressed={day === d} className={`min-h-12 shrink-0 rounded-full border px-4 text-base font-semibold ${day === d ? 'border-em-700 bg-em-700 text-white' : 'border-line bg-card text-ink-2'}`}>
              {d}
            </button>
          ))}
        </div>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {slots.filter((s) => s.date === day).map((s) => (
            <label key={s.id} className={`flex min-h-12 cursor-pointer items-center justify-center rounded-xl border text-base tabular-nums ${slot === s.id ? 'border-em-700 bg-em-50 font-bold text-em-700' : 'border-line'}`}>
              <input type="radio" name="slot" className="sr-only" checked={slot === s.id} onChange={() => setSlot(s.id)} />
              {sayTime(s.start, lang)}
            </label>
          ))}
        </div>
      </section>
      {!signedIn ? (
        <a href={`/login?next=${encodeURIComponent(`/doctors/${doctorId}`)}`} className={buttonClass('primary', 'md', true)}>
          {t.loginFirst}
        </a>
      ) : (
        <section className="fb-card space-y-3 p-4">
          <h2 className="text-lg font-bold">{t.who}</h2>
          <div>
            <label htmlFor="cb-name" className="mb-1 block text-base font-semibold">{t.name} *</label>
            <input id="cb-name" required minLength={2} maxLength={100} value={name} onChange={(e) => setName(e.target.value)} className={field} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="cb-age" className="mb-1 block text-base font-semibold">{t.age} *</label>
              <input id="cb-age" required inputMode="numeric" pattern="[0-9]{1,3}" maxLength={3} value={age} onChange={(e) => setAge(e.target.value.replace(/\D/g, ''))} className={`${field} tabular-nums`} />
            </div>
            <fieldset>
              <legend className="mb-1 text-base font-semibold">{t.gender} *</legend>
              <div className="flex gap-1">
                {(['F', 'M', 'O'] as const).map((g) => (
                  <label key={g} className={`flex min-h-12 flex-1 cursor-pointer items-center justify-center rounded-xl border text-sm ${gender === g ? 'border-em-700 bg-em-50 font-bold text-em-700' : 'border-line'}`}>
                    <input type="radio" name="gender" className="sr-only" required checked={gender === g} onChange={() => setGender(g)} />
                    {t[g]}
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
          <div>
            <label htmlFor="cb-problem" className="mb-1 block text-base font-semibold">{t.problem} *</label>
            <textarea id="cb-problem" required minLength={5} maxLength={1000} rows={3} value={problem} onChange={(e) => setProblem(e.target.value)} className="w-full rounded-xl border border-line bg-white px-3 py-2 text-base" />
          </div>
          <label className="flex items-start gap-3 text-sm text-ink-2">
            <input type="checkbox" required className="mt-1 h-5 w-5 shrink-0" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            <span>{t.consent}</span>
          </label>
          <fieldset className="space-y-2">
            <label className={`flex min-h-12 items-center gap-3 rounded-xl border px-3 ${pay === 'WALLET' ? 'border-em-700 bg-em-50' : 'border-line'}`}>
              <input type="radio" name="pay" checked={pay === 'WALLET'} onChange={() => setPay('WALLET')} />
              <span className="text-base">{t.payWallet(wallet ?? '0.00')}</span>
            </label>
            {online ? (
              <label className={`flex min-h-12 items-center gap-3 rounded-xl border px-3 ${pay === 'ONLINE' ? 'border-em-700 bg-em-50' : 'border-line'}`}>
                <input type="radio" name="pay" checked={pay === 'ONLINE'} onChange={() => setPay('ONLINE')} />
                <span className="text-base">{t.payOnline}</span>
              </label>
            ) : null}
          </fieldset>
          {err ? <p role="alert" className="text-base text-danger">{err}</p> : null}
          <button type="submit" disabled={busy || !slot || !consent || !gender} className={buttonClass('primary', 'md', true)}>
            {t.book(fee)}
          </button>
        </section>
      )}
    </form>
  );
}
