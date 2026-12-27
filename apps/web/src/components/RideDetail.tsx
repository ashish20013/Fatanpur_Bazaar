'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { RideView } from '@fb/shared-types';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { rides as nsRides } from '@/lib/i18n/ns/rides';
import { RateService } from './service/RateService';
import { buttonClass } from './ui';
import { OpenOrderChat } from './chat/OpenOrderChat';
import { PinPreview } from './PinPreview';
import { RideSos } from './RideSos';

const LIVE = ['PENDING_PAYMENT', 'SEARCHING', 'ACCEPTED', 'ARRIVED', 'STARTED'];
const ON = ['ACCEPTED', 'ARRIVED', 'STARTED'];
/** straight distance for a hint only (never stored, never used for money) */
const km = (a: { lat: string; lng: string }, b: { lat: string; lng: string }): string => {
  const R = 6371;
  const [la1, la2] = [Number(a.lat), Number(b.lat)].map((x) => (x * Math.PI) / 180);
  const dLa = la2! - la1!;
  const dLo = ((Number(b.lng) - Number(a.lng)) * Math.PI) / 180;
  const h = Math.sin(dLa / 2) ** 2 + Math.cos(la1!) * Math.cos(la2!) * Math.sin(dLo / 2) ** 2;
  return (2 * R * Math.asin(Math.sqrt(h))).toFixed(1);
};

/** v2 P10b (C163) — one ride for the customer: status, the 4-digit code, the rider, cancel with the fee shown first. */
export function RideDetail({ lang, initial, check, chatOn = false }: { lang: Lang; initial: RideView; check: boolean; chatOn?: boolean }): React.ReactNode {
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

  return (
    <div className="mx-auto max-w-lg space-y-3 px-4 py-4">
      <p className="text-sm text-ink-3 tabular-nums">{v.rideNumber}</p>
      <h1 className="text-xl font-bold">{r.status[v.status]}</h1>
      {v.status === 'COMPLETED' ? <RateService lang={lang} refNo={v.rideNumber} /> : null}
      <section className="space-y-1 rounded border border-line bg-card p-4 text-base">
        <p>
          <b>{r.kind[v.kind]}</b> · {(v.distanceM / 1000).toFixed(1)} km · <b className="tabular-nums">₹{v.fare}</b>
        </p>
        <p>
          {r.pickup}: {v.pickup.label}
        </p>
        <p>
          {r.drop}: {v.drop.label}
        </p>
        {v.distanceKind === 'STRAIGHT' ? <p className="text-sm text-ink-3">{r.straight}</p> : null}
        {Number(v.amountPaid) > 0 ? <p className="text-ink-2">{r.paid(v.amountPaid)}</p> : null}
        {Number(v.refunded) > 0 ? <p className="font-semibold text-em-700">{r.refunded(v.refunded)}</p> : null}
        {v.cancelReason ? <p className="text-ink-2">{v.cancelReason}</p> : null}
      </section>
      {v.otp ? (
        <section className="rounded border border-em-600 bg-em-50 p-4 text-center" aria-live="polite">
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
      {ON.includes(v.status) ? (
        <section className="space-y-2 rounded border border-line bg-card p-4" aria-labelledby="rd-where" aria-live="polite">
          <h2 id="rd-where" className="text-lg font-bold">
            {r.where}
          </h2>
          {v.riderAt ? (
            <>
              <p suppressHydrationWarning className={`text-base ${v.riderAt.stale ? 'font-semibold text-ink-3' : 'text-em-700'}`}>{v.riderAt.stale ? r.whereStale : r.whereAgo(Math.floor((Date.now() - Date.parse(v.riderAt.at)) / 60_000))}</p>
              {v.status !== 'STARTED' ? <p className="text-base">{r.whereFromPickup(km(v.riderAt, v.pickup))}</p> : null}
              <div className={v.riderAt.stale ? 'opacity-50 grayscale' : ''}>
                <PinPreview lat={Number(v.riderAt.lat)} lng={Number(v.riderAt.lng)} label={r.where} />
              </div>
            </>
          ) : (
            <p className="text-base text-ink-2">{r.whereNone}</p>
          )}
          {chatOn ? <OpenOrderChat lang={lang} orderNumber={v.rideNumber} endpoint={`/chats/ride/${v.rideNumber}`} base="/mera/chats" label={r.talkRider} /> : null}
        </section>
      ) : null}
      {ON.includes(v.status) ? <RideSos lang={lang} rideNumber={v.rideNumber} /> : null}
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
