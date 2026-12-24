'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { RideView } from '@fb/shared-types';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { rides as nsRides } from '@/lib/i18n/ns/rides';
import { buttonClass } from './ui';

const LIVE = ['PENDING_PAYMENT', 'SEARCHING', 'ACCEPTED', 'ARRIVED', 'STARTED'];

/** v2 P10b (C163) — one ride for the customer: status, the 4-digit code, the rider, cancel with the fee shown first. */
export function RideDetail({ lang, initial, check }: { lang: Lang; initial: RideView; check: boolean }): React.ReactNode {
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
