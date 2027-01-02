'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import type { RideVehicleKind, RiderRideView } from '@fb/shared-types';
import { rideKm } from '@fb/shared-types/dist/map-mode';
import { bell } from '@/lib/bell';
import { call, errText } from '@/lib/client';
import { useLive } from '@/lib/use-live';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { rides as nsRides } from '@/lib/i18n/ns/rides';
import { buttonClass } from '../ui';
import { TalkButtons } from '../chat/TalkButtons';
import { rideWhen, sayStamp } from '@fb/shared-types/dist/when';
import { jobChanged, useMyPlace } from '@/lib/my-place';
import { LiveMap, type Tiles } from '../map/LiveMap';
import { PlaceLink } from '../map/PlaceLink';
import { RideSos } from '../RideSos';

export type RiderBoard = { upcoming: RiderRideView[]; offers: RiderRideView[]; active: RiderRideView | null; history: RiderRideView[]; ready: { kind: RideVehicleKind; vehicleId: number }[]; onDuty: boolean };

/** v2 P10b (C163) — the rider's ride board: offers (first to take wins), the current ride step by step, history. */
export function RiderRides({ lang, initial, chatOn = false, map }: { lang: Lang; initial: RiderBoard; chatOn?: boolean; map?: Tiles }): React.ReactNode {
  const r = pickNs(lang, { r: nsRides }).r;
  const [b, setB] = useState(initial);
  const [otp, setOtp] = useState('');
  const [reason, setReason] = useState('');
  const [back, setBack] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const audio = useRef<AudioContext | null>(null);
  const [bellOn, setBellOn] = useState(false);
  const seen = useRef(new Set(initial.offers.map((o) => o.rideNumber)));
  const reload = (): Promise<void> =>
    call<RiderBoard>('/rider/rides').then(
      (nb) => {
        setB(nb);
        const fresh = nb.offers.some((o) => !seen.current.has(o.rideNumber));
        for (const o of nb.offers) seen.current.add(o.rideNumber);
        if (fresh && audio.current) bell(audio.current);
      },
      () => undefined,
    );
  const here = useMyPlace(Boolean(b.active));
  // live: a new ride shows (and rings) at once; the 15 s poll stays as the safety net
  useLive({ 'ride.offer': () => void reload(), 'ride.update': () => void reload() }, () => void reload());
  useEffect(() => {
    const i = setInterval(() => void reload(), 15_000);
    return () => clearInterval(i);
  }, []);

  async function act(path: string, body: Record<string, unknown>, ok?: string): Promise<void> {
    setBusy(true);
    setMsg(null);
    try {
      await call(path, { method: 'POST', body });
      jobChanged();
      await reload();
      if (ok) setMsg({ ok: true, text: ok });
      setOtp('');
      setBack(false);
      setReason('');
    } catch (e) {
      setMsg({ ok: false, text: errText(e, lang) });
      await reload();
    } finally {
      setBusy(false);
    }
  }

  const a = b.active;
  const w = rideWhen(lang);
  const offers = b.offers.map((o) => (
    <div key={o.rideNumber} className="space-y-2 rounded border border-line bg-card p-4">
      {o.startsAt ? <p className="text-lg font-bold">{sayStamp(o.startsAt, lang)}</p> : null}
      <p className="text-base">
        <b>{r.kind[o.kind]}</b> · {rideKm(o)} km · <b className="text-em-700">{r.earn(o.earning)}</b>
      </p>
      <p className="text-base">
        {o.pickup.label} → {o.drop.label}
      </p>
      <button type="button" disabled={busy} className={buttonClass('primary', 'lg', true)} onClick={() => void act(`/rider/rides/${o.rideNumber}/accept`, {}, r.taken)}>
        {r.take}
      </button>
      <button type="button" disabled={busy} className={buttonClass('ghost', 'md', true)} onClick={() => void act(`/rider/rides/${o.rideNumber}/decline`, {}, w.busyDone)}>
        {w.busy}
      </button>
    </div>
  ));
  return (
    <div className="space-y-4">
      {msg ? (
        <p role={msg.ok ? 'status' : 'alert'} className={`rounded border p-3 text-base ${msg.ok ? 'border-em-600 text-em-700' : 'border-danger text-danger'}`}>
          {msg.text}
        </p>
      ) : null}
      {!bellOn ? (
        <button
          type="button"
          className={buttonClass('secondary', 'lg', true)}
          onClick={() => {
            audio.current = new AudioContext(); // a browser allows sound only after a tap
            bell(audio.current);
            setBellOn(true);
          }}
        >
          {r.bellOn}
        </button>
      ) : null}
      {!b.ready.length ? (
        <p className="rounded border border-warn bg-card p-4 text-base">
          {r.notReady}{' '}
          <Link href="/delivery/vehicles" className="font-semibold text-em-700">
            {r.goVehicles}
          </Link>
        </p>
      ) : !b.onDuty ? (
        <p className="rounded border border-warn bg-card p-4 text-base">{r.offDuty}</p>
      ) : null}

      {a ? (
        <section className="space-y-3 rounded border border-em-600 bg-card p-4" aria-labelledby="rr-cur">
          <h2 id="rr-cur" className="text-lg font-bold">
            {r.current} · {r.status[a.status]}
          </h2>
          <p className="text-base">
            {r.kind[a.kind]} · {rideKm(a)} km · <b>{r.earn(a.earning)}</b>
          </p>
          {a.customerName ? (
            <p className="text-base">
              {r.customer}: <b>{a.customerName}</b>
            </p>
          ) : null}
          <LiveMap
            lang={lang}
            map={map}
            label={r.mapTitle}
            height={240}
            trip={{ kind: 'RIDE', no: a.rideNumber, leg: a.status, me: true }}
            markers={[{ ...a.pickup, kind: 'pickup', label: r.pickup }, { ...a.drop, kind: 'pin', label: r.drop }, ...(here ? [{ lat: here.lat, lng: here.lng, kind: 'rider' as const, label: r.you }] : [])]}
          />
          <p className="text-base">
            {r.pickup}: {a.pickup.label}{' '}
            <PlaceLink way to={a.pickup} className="inline-flex min-h-12 items-center font-semibold text-em-700">
              {r.openMap}
            </PlaceLink>
          </p>
          <p className="text-base">
            {r.drop}: {a.drop.label}{' '}
            <PlaceLink way to={a.drop} className="inline-flex min-h-12 items-center font-semibold text-em-700">
              {r.openMap}
            </PlaceLink>
          </p>
          {a.note ? <p className="text-base text-ink-2">“{a.note}”</p> : null}
          {chatOn ? <TalkButtons lang={lang} what="ride" refNo={a.rideNumber} base="/delivery/chat" label={r.talkCustomer} /> : null}
          {a.status === 'ACCEPTED' ? (
            <button type="button" disabled={busy} className={buttonClass('primary', 'lg', true)} onClick={() => void act(`/rider/rides/${a.rideNumber}/arrived`, {})}>
              {r.arrived}
            </button>
          ) : null}
          {a.status === 'ACCEPTED' || a.status === 'ARRIVED' ? (
            <div className="space-y-2">
              <label className="block text-base">
                {r.otp}
                <input className="mt-1 h-12 w-full rounded border border-line-2 bg-card px-3 text-center text-2xl tracking-[0.3em] tabular-nums" inputMode="numeric" maxLength={4} value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 4))} />
              </label>
              <button type="button" disabled={busy || otp.length !== 4} className={buttonClass('primary', 'lg', true)} onClick={() => void act(`/rider/rides/${a.rideNumber}/start`, { otp })}>
                {r.start}
              </button>
              {back ? (
                <div className="space-y-2">
                  <label className="block text-base">
                    {r.giveBackReason}
                    <input className="mt-1 h-12 w-full rounded border border-line-2 bg-card px-3 text-body" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={255} />
                  </label>
                  <button type="button" disabled={busy || reason.trim().length < 3} className={`${buttonClass('secondary', 'md', true)} text-danger`} onClick={() => void act(`/rider/rides/${a.rideNumber}/give-back`, { reason: reason.trim() })}>
                    {r.giveBack}
                  </button>
                </div>
              ) : (
                <button type="button" className={buttonClass('ghost', 'md', true)} onClick={() => setBack(true)}>
                  {r.giveBack}
                </button>
              )}
            </div>
          ) : null}
          {a.status === 'STARTED' ? (
            <button type="button" disabled={busy} className={buttonClass('primary', 'lg', true)} onClick={() => void act(`/rider/rides/${a.rideNumber}/complete`, {}, r.done)}>
              {r.finish}
            </button>
          ) : null}
          <RideSos lang={lang} rideNumber={a.rideNumber} />
        </section>
      ) : (
        <section className="space-y-2" aria-labelledby="rr-new">
          <h2 id="rr-new" className="text-lg font-bold">
            {r.offers}
          </h2>
          {b.offers.length === 0 ? <p className="rounded border border-line bg-card p-4 text-base">{r.noOffers}</p> : null}
          {offers}
        </section>
      )}
      {a && offers.length ? <section className="space-y-2" aria-label={r.offers}>{offers}</section> : null}

      {b.upcoming.length ? (
        <section className="space-y-2" aria-labelledby="rr-up">
          <h2 id="rr-up" className="text-lg font-bold">{w.upcoming}</h2>
          {b.upcoming.map((x) => (
            <Upcoming key={x.rideNumber} x={x} lang={lang} chatOn={chatOn} busy={busy} onLeave={(why) => void act(`/rider/rides/${x.rideNumber}/give-back`, { reason: why })} />
          ))}
        </section>
      ) : null}

      {b.history.length ? (
        <section className="space-y-2" aria-labelledby="rr-old">
          <h2 id="rr-old" className="text-lg font-bold">
            {r.history}
          </h2>
          <ul className="divide-y divide-line rounded border border-line bg-card">
            {b.history.map((h) => (
              <li key={h.rideNumber} className="flex justify-between gap-2 p-3 text-base">
                <span className="truncate">
                  {r.kind[h.kind]} · {h.drop.label}
                </span>
                <span className="shrink-0">
                  {r.status[h.status]} · ₹{h.earning}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

/** A ride he has taken for later: when, where, a word with the customer, or giving it back in time. */
function Upcoming({ x, lang, chatOn, busy, onLeave }: { x: RiderRideView; lang: Lang; chatOn: boolean; busy: boolean; onLeave: (why: string) => void }): React.ReactNode {
  const r = pickNs(lang, { r: nsRides }).r;
  const [why, setWhy] = useState<string | null>(null);
  return (
    <div className="space-y-2 rounded border border-line bg-card p-4 text-base">
      <p className="text-lg font-bold">{x.startsAt ? sayStamp(x.startsAt, lang) : ''}</p>
      <p>
        {r.kind[x.kind]} · {x.pickup.label} → {x.drop.label} · <b className="text-em-700">{r.earn(x.earning)}</b>
      </p>
      {x.customerName ? <p>{r.customer}: <b>{x.customerName}</b></p> : null}
      {x.note ? <p className="text-ink-2">“{x.note}”</p> : null}
      {chatOn ? <TalkButtons lang={lang} what="ride" refNo={x.rideNumber} base="/delivery/chat" label={r.talkCustomer} /> : null}
      {why === null ? (
        <button type="button" className={buttonClass('ghost', 'md', true)} onClick={() => setWhy('')}>{rideWhen(lang).leave}</button>
      ) : (
        <>
          <label className="block">
            {r.giveBackReason}
            <input className="mt-1 h-12 w-full rounded border border-line-2 bg-card px-3 text-body" value={why} onChange={(e) => setWhy(e.target.value)} maxLength={255} />
          </label>
          <button type="button" disabled={busy || why.trim().length < 3} className={`${buttonClass('secondary', 'md', true)} text-danger`} onClick={() => onLeave(why.trim())}>{rideWhen(lang).leave}</button>
        </>
      )}
    </div>
  );
}
