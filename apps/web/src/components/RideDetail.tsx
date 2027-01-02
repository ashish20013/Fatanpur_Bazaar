'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { RideView } from '@fb/shared-types';
import { rideKm } from '@fb/shared-types/dist/map-mode';
import { metresApart } from '@fb/shared-types/dist/map-view';
import { call, errText } from '@/lib/client';
import { useLive } from '@/lib/use-live';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { rides as nsRides } from '@/lib/i18n/ns/rides';
import { RateService } from './service/RateService';
import { buttonClass } from './ui';
import { TalkButtons } from './chat/TalkButtons';
import { rideWhen, sayStamp } from '@fb/shared-types/dist/when';
import { LiveMap, type MapMarker, type Tiles } from './map/LiveMap';
import { RideSos } from './RideSos';

const LIVE = ['PENDING_PAYMENT', 'SEARCHING', 'ACCEPTED', 'ARRIVED', 'STARTED'];
const ON = ['ACCEPTED', 'ARRIVED', 'STARTED'];
const pt = (p: { lat: string; lng: string }): { lat: number; lng: number } => ({ lat: Number(p.lat), lng: Number(p.lng) });
/** v2 P10b (C163) — one ride for the customer: status, the 4-digit code, the rider, cancel with the fee shown first. */
export function RideDetail({ lang, initial, check, chatOn = false, map }: { lang: Lang; initial: RideView; check: boolean; chatOn?: boolean; map?: Tiles }): React.ReactNode {
  const r = pickNs(lang, { r: nsRides }).r;
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [sure, setSure] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (check && initial.status === 'PENDING_PAYMENT') void call<RideView>(`/rides/${initial.rideNumber}/check`, { method: 'POST', body: {} }).then(setV, () => undefined);
  }, [check, initial.rideNumber, initial.status]);
  useEffect(() => {
    if (!LIVE.includes(v.status)) return;
    const i = setInterval(() => void call<RideView>(`/rides/${v.rideNumber}`).then(setV, () => undefined), 10_000);
    return () => clearInterval(i);
  }, [v.rideNumber, v.status]);
  // he moves on the map as he drives; the question every 10 s is only for a weak connection
  useLive(
    {
      'ride.location': (p) => {
        const x = p as { rideNumber: string; lat: number; lng: number };
        if (x.rideNumber === v.rideNumber) setV((o) => ({ ...o, riderAt: { lat: String(x.lat), lng: String(x.lng), at: new Date().toISOString(), accuracyM: null, stale: false } }));
      },
      'ride.update': () => void call<RideView>(`/rides/${v.rideNumber}`).then(setV, () => undefined),
    },
    () => undefined,
  );

  async function run(fn: () => Promise<void>): Promise<void> {
    setErr(null);
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setErr(errText(e, lang));
    } finally {
      setBusy(false);
    }
  }

  // booked for later: nobody is on the way yet, there is nothing to watch on a map
  const ahead = v.status === 'ACCEPTED' && v.startsAt !== null && Date.parse(v.startsAt) - Date.now() > 45 * 60_000;
  // before the start he is coming to the pickup; afterwards only the way to the drop matters
  const marks: MapMarker[] = [
    ...(v.status === 'STARTED' ? [] : [{ ...v.pickup, kind: 'pickup' as const, label: r.pickup }]),
    { ...v.drop, kind: 'pin', label: r.drop },
    ...(v.riderAt ? [{ lat: v.riderAt.lat, lng: v.riderAt.lng, kind: 'rider' as const, label: r.rider, stale: v.riderAt.stale }] : []),
  ];

  return (
    <div className="mx-auto max-w-lg space-y-3 px-4 py-4">
      <p className="text-sm text-ink-3 tabular-nums">{v.rideNumber}</p>
      <h1 className="text-xl font-bold">{ahead ? rideWhen(lang).booked : r.status[v.status]}</h1>
      {v.status === 'COMPLETED' ? <RateService lang={lang} refNo={v.rideNumber} /> : null}
      <section className="space-y-1 rounded border border-line bg-card p-4 text-base">
        <p>
          <b>{r.kind[v.kind]}</b> · {rideKm(v)} km · <b className="tabular-nums">₹{v.fare}</b>
        </p>
        {v.startsAt ? (
          <p>
            {rideWhen(lang).at}: <b>{sayStamp(v.startsAt, lang)}</b>
          </p>
        ) : null}
        <p>
          {r.pickup}: {v.pickup.label}
        </p>
        <p>
          {r.drop}: {v.drop.label}
        </p>
        {Number(v.amountPaid) > 0 ? <p className="text-ink-2">{r.paid(v.amountPaid)}</p> : null}
        {Number(v.refunded) > 0 ? <p className="font-semibold text-em-700">{r.refunded(v.refunded)}</p> : null}
        {v.cancelReason ? <p className="text-ink-2">{v.cancelReason}</p> : null}
      </section>
      {v.otp ? (
        <section className="rounded border border-em-600 bg-em-50 p-4" aria-live="polite">
          <p className="text-base">{r.code}</p>
          <p className="mt-1 text-4xl font-bold tracking-[0.3em] tabular-nums">{v.otp}</p>
        </section>
      ) : null}
      {v.rider ? (
        <section className="space-y-1 rounded border border-line bg-card p-4 text-base">
          <p>
            {r.rider}: <b>{v.rider.name}</b>
          </p>
          <p>
            {r.vehicle}: <b className="tabular-nums">{v.rider.vehicleNo}</b> · {v.rider.vehicleModel}
            {v.rider.colour ? ` · ${v.rider.colour}` : ''}
          </p>
        </section>
      ) : null}
      {ahead && chatOn ? <TalkButtons lang={lang} what="ride" refNo={v.rideNumber} base="/mera/chats" label={r.talkRider} /> : null}
      {ON.includes(v.status) && !ahead ? (
        <section className="space-y-2 rounded border border-line bg-card p-4" aria-labelledby="rd-where" aria-live="polite">
          <h2 id="rd-where" className="text-lg font-bold">
            {r.where}
          </h2>
          {v.riderAt ? (
            <>
              <p suppressHydrationWarning className={`text-base ${v.riderAt.stale ? 'font-semibold text-ink-3' : 'text-em-700'}`}>{v.riderAt.stale ? r.whereStale : r.whereAgo(Math.floor((Date.now() - Date.parse(v.riderAt.at)) / 60_000))}</p>
              {v.status !== 'STARTED' ? <p className="text-base">{r.whereFromPickup((metresApart(pt(v.riderAt), pt(v.pickup)) / 1000).toFixed(1))}</p> : null}
            </>
          ) : (
            <p className="text-base text-ink-2">{r.whereNone}</p>
          )}
          <LiveMap lang={lang} map={map} label={r.where} height={260} markers={marks} trip={{ kind: 'RIDE', no: v.rideNumber, leg: v.status }} />
          {chatOn ? <TalkButtons lang={lang} what="ride" refNo={v.rideNumber} base="/mera/chats" label={r.talkRider} /> : null}
        </section>
      ) : null}
      {ON.includes(v.status) && !ahead ? <RideSos lang={lang} rideNumber={v.rideNumber} /> : null}
      {v.status === 'PENDING_PAYMENT' ? (
        <button
          type="button"
          disabled={busy}
          className={buttonClass('primary', 'lg', true)}
          onClick={() =>
            void run(async () => {
              const s = await call<{ paymentSessionId: string; mode: string }>(`/rides/${v.rideNumber}/pay`, { method: 'POST', body: {} });
              router.push(`/pay/s?sid=${encodeURIComponent(s.paymentSessionId)}&m=${s.mode === 'PROD' ? 'p' : 't'}&o=${encodeURIComponent(v.rideNumber)}`);
            })
          }
        >
          {r.payNow}
        </button>
      ) : null}
      {v.canCancel ? (
        sure ? (
          <div className="space-y-2 rounded border border-danger p-4">
            <p className="text-base">{Number(v.cancelFeeNow) > 0 ? r.cancelFee(v.cancelFeeNow) : r.cancelFree}</p>
            <button type="button" disabled={busy} className={`${buttonClass('secondary', 'md', true)} text-danger`} onClick={() => void run(async () => setV(await call<RideView>(`/rides/${v.rideNumber}/cancel`, { method: 'POST', body: {} })))}>
              {r.cancelSure}
            </button>
          </div>
        ) : (
          <button type="button" className={buttonClass('ghost', 'md', true)} onClick={() => setSure(true)}>
            {r.cancel}
          </button>
        )
      ) : null}
      {err ? (
        <p role="alert" className="text-base text-danger">
          {err}
        </p>
      ) : null}
    </div>
  );
}
