'use client';

import { useRef, useState } from 'react';
import type { MedTripView } from '@fb/shared-types';
import { medTripWords } from '@fb/shared-types/dist/med-trip-words';
import { bell } from '@/lib/bell';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { jobChanged, useMyPlace } from '@/lib/my-place';
import { useLive } from '@/lib/use-live';
import { TalkButtons } from '../chat/TalkButtons';
import { rideWhen } from '@fb/shared-types/dist/when';
import { LiveMap, type MapMarker, type Tiles } from '../map/LiveMap';
import { PlaceLink } from '../map/PlaceLink';
import { buttonClass } from '../ui';

export type MedBoard = { offers: MedTripView[]; active: MedTripView[] };
const place = (...x: (string | null | undefined)[]): string => x.filter(Boolean).join(', ');

/** C245 — medicine parcels for the rider: the ones waiting (first to take wins) and the ones he carries, step by step. */
export function RiderMedTrips({ lang, initial, map, chatOn }: { lang: Lang; initial: MedBoard; map?: Tiles; chatOn: boolean }): React.ReactNode {
  const m = medTripWords[lang === 'en' ? 'en' : 'hi'];
  const [b, setB] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const seen = useRef(new Set(initial.offers.map((o) => o.id)));
  const here = useMyPlace(b.active.length > 0);

  const load = async (): Promise<void> => {
    const n = await call<MedBoard>('/rider/med/trips').catch(() => null);
    if (!n) return;
    if (n.offers.some((o) => !seen.current.has(o.id))) {
      try {
        bell(new AudioContext());
      } catch {
        /* the browser plays sound only after a tap */
      }
    }
    for (const o of n.offers) seen.current.add(o.id);
    setB(n);
  };
  useLive({ 'med.update': () => void load() }, () => void load(), 20_000);

  async function act(id: number, what: string, body: Record<string, unknown>, ok?: string): Promise<void> {
    setBusy(true);
    setMsg(null);
    try {
      await call(`/rider/med/trips/${id}/${what}`, { method: 'POST', body });
      if (ok) setMsg({ ok: true, text: ok });
    } catch (e) {
      setMsg({ ok: false, text: errText(e, lang) });
    } finally {
      jobChanged();
      await load();
      setBusy(false);
    }
  }
  if (!b.offers.length && !b.active.length && !msg) return null;

  return (
    <section className="space-y-3" aria-labelledby="rm-t">
      <h2 id="rm-t" className="text-lg font-bold">{b.active.length ? m.mine : m.title}</h2>
      {msg ? <p role={msg.ok ? 'status' : 'alert'} className={`rounded border p-3 text-base ${msg.ok ? 'border-em-600 text-em-700' : 'border-danger text-danger'}`}>{msg.text}</p> : null}
      {b.active.map((t) => (
        <Trip key={t.id} t={t} m={m} lang={lang} map={map} busy={busy} chatOn={chatOn} here={here} act={act} />
      ))}
      {b.offers.map((t) => (
        <article key={t.id} className="fb-card space-y-2 border-em-600 p-4 text-base">
          <p className="flex justify-between gap-2"><b>{m.kind[t.kind]}</b><b className="shrink-0 text-em-700">{m.earn(String(Number(t.earning)))}</b></p>
          <p>{place(t.store.name, t.store.address)} → {t.drop.village ?? '—'}</p>
          <button type="button" disabled={busy} onClick={() => void act(t.id, 'take', {}, t.kind === 'RETURN' ? m.takenBack : m.taken)} className={buttonClass('primary', 'lg', true)}>{m.take}</button>
          <button type="button" disabled={busy} onClick={() => void act(t.id, 'decline', {}, rideWhen(lang).busyDone)} className={buttonClass('ghost', 'md', true)}>{rideWhen(lang).busy}</button>
        </article>
      ))}
    </section>
  );
}

type Words = (typeof medTripWords)['hi'];
function Trip({ t, m, lang, map, busy, chatOn, here, act }: { t: MedTripView; m: Words; lang: Lang; map?: Tiles; busy: boolean; chatOn: boolean; here: { lat: number; lng: number } | null; act: (id: number, what: string, body: Record<string, unknown>, ok?: string) => Promise<void> }): React.ReactNode {
  const [otp, setOtp] = useState('');
  const [why, setWhy] = useState<string | null>(null);
  const marks: MapMarker[] = [
    ...(t.store.lat && t.store.lng ? [{ lat: t.store.lat, lng: t.store.lng, kind: 'pickup' as const, label: m.from }] : []),
    ...(t.drop.lat && t.drop.lng ? [{ lat: t.drop.lat, lng: t.drop.lng, kind: 'pin' as const, label: m.to }] : []),
    ...(here ? [{ lat: here.lat, lng: here.lng, kind: 'rider' as const, label: m.you }] : []),
  ];
  const stop = (label: string, name: string | undefined, text: string, p: { lat?: string | null; lng?: string | null }): React.ReactNode => (
    <div className="flex items-center justify-between gap-3">
      <p className="min-w-0"><span className="text-ink-3">{label}: </span><b>{name}</b><span className="block text-ink-2">{text}</span></p>
      <PlaceLink way to={p} className={`${buttonClass('secondary', 'sm')} shrink-0`}>{m.way}</PlaceLink>
    </div>
  );
  return (
    <article className="fb-card space-y-3 border-em-600 p-4 text-base" data-trip={t.medNumber}>
      <p className="flex justify-between gap-2"><b>{m.kind[t.kind]}</b><b className="shrink-0 text-em-700">{m.earn(String(Number(t.earning)))}</b></p>
      <p className="text-sm tabular-nums text-ink-3">{t.medNumber}</p>
      <LiveMap lang={lang} map={map} markers={marks} label={m.map} height={230} trip={{ kind: 'MED', no: t.medNumber, leg: t.status, me: true }} />
      {stop(m.from, t.store.name, t.store.address ?? '', t.store)}
      {stop(m.to, t.drop.name, place(t.drop.line1, t.drop.landmark, t.drop.village), t.drop)}
      <p className="rounded bg-g-100 px-3 py-2">{m.noCash}</p>
      {chatOn ? <TalkButtons lang={lang} what="med-rider" refNo={t.medNumber} base="/delivery/chat" label={m.talk} /> : null}
      {t.status === 'TAKEN' ? (
        <>
          <button type="button" disabled={busy} onClick={() => void act(t.id, 'picked', {})} className={buttonClass('primary', 'lg', true)}>{t.kind === 'DELIVER' ? m.got : t.kind === 'RETURN' ? m.gotBack : m.gotNew}</button>
          {why === null ? (
            <button type="button" onClick={() => setWhy('')} className={buttonClass('ghost', 'md', true)}>{m.leave}</button>
          ) : (
            <div className="space-y-2">
              <label className="block">{m.why}<input className="mt-1 h-12 w-full rounded border border-line-2 bg-card px-3 text-body" maxLength={255} value={why} onChange={(e) => setWhy(e.target.value)} /></label>
              <button type="button" disabled={busy || why.trim().length < 3} onClick={() => void act(t.id, 'give-back', { reason: why.trim() })} className={`${buttonClass('secondary', 'md', true)} text-danger`}>{m.leave}</button>
            </div>
          )}
        </>
      ) : t.kind === 'DELIVER' ? (
        <>
          <label className="block">
            {m.code}
            <input className="mt-1 h-14 w-full rounded border border-line-2 bg-card px-3 text-center text-2xl tabular-nums tracking-[0.3em]" inputMode="numeric" maxLength={4} value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} />
          </label>
          <button type="button" disabled={busy || otp.length !== 4} onClick={() => void act(t.id, 'deliver', { otp }, m.done)} className={buttonClass('primary', 'lg', true)}>{m.deliver}</button>
        </>
      ) : (
        <p className="font-semibold">{t.kind === 'RETURN' ? m.bringBack : m.swapBack}</p>
      )}
    </article>
  );
}
