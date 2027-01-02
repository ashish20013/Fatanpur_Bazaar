'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { OrderStatus, TrackingSnapshot } from '@fb/shared-types';
import { call } from '@/lib/client';
import { minutesAgo } from '@/lib/format';
import { useLive } from '@/lib/use-live';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { checkout as nsCheckout } from '@/lib/i18n/ns/checkout';
import { common as nsCommon } from '@/lib/i18n/ns/common';
import { order as nsOrder } from '@/lib/i18n/ns/order';
import { Icon } from './icons';
import { LiveMap, type Tiles } from './map/LiveMap';
import { Badge } from './ui';

/**
 * A19/A20 — live tracking. Niyam:
 *  • Client kabhi room nahi maangta; server hi join karata hai.
 *  • 90 s se purani location KABHI "live" nahi — marker grey + "आखिरी अपडेट N मिनट पहले".
 *  • Socket na chale (purana Android, kharab network) to 20 s ka polling fallback.
 */
const STALE_MS = 90_000;

interface Live {
  lat: number | null;
  lng: number | null;
  at: string | null;
  status: OrderStatus;
  labelHi: string;
  rider: { name: string | null; phone: string | null } | null;
  etaMinutes: number | null;
  to: TrackingSnapshot['destination'];
}

export function OrderTracking({ lang, orderNumber, initial, map }: { lang: Lang; orderNumber: string; initial: TrackingSnapshot | null; map?: Tiles }): React.ReactNode {
  const t = pickNs(lang, { checkout: nsCheckout, common: nsCommon, order: nsOrder });
  const router = useRouter();
  const [live, setLive] = useState<Live | null>(
    initial ? { lat: initial.lat, lng: initial.lng, at: initial.lastPingAt, status: initial.status, labelHi: initial.labelHi, rider: initial.rider, etaMinutes: initial.etaMinutes, to: initial.destination } : null,
  );
  const [now, setNow] = useState(() => Date.now());

  // Har 15 s pe sirf "kitna purana" dobara ginte hain (koi network call nahi).
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(id);
  }, []);

  const show = (s: TrackingSnapshot): void => {
    if (s.orderNumber !== orderNumber) return;
    setLive({ lat: s.lat, lng: s.lng, at: s.lastPingAt, status: s.status, labelHi: s.labelHi, rider: s.rider, etaMinutes: s.etaMinutes, to: s.destination });
    setNow(Date.now());
  };
  const ask = (): void => void call<TrackingSnapshot>(`/orders/${orderNumber}/track`).then(show, () => undefined);
  useLive(
    {
      'tracking.snapshot': (p) => show(p as TrackingSnapshot),
      'delivery.location.updated': (p) => {
        const e = p as { orderNumber: string; lat: number; lng: number; at: string };
        if (e.orderNumber !== orderNumber) return;
        setLive((o) => (o ? { ...o, lat: e.lat, lng: e.lng, at: e.at } : o));
        setNow(Date.now());
      },
      'order.status.updated': (p) => {
        const e = p as { orderNumber: string; status: OrderStatus; labelHi: string };
        if (e.orderNumber !== orderNumber) return;
        setLive((o) => (o ? { ...o, status: e.status, labelHi: e.labelHi } : o));
        ask(); // a rider who has just taken it
        router.refresh();
      },
    },
    ask,
    20_000,
  );

  if (!live) return null;
  const ageMs = live.at ? now - new Date(live.at).getTime() : Number.POSITIVE_INFINITY;
  const stale = !live.at || ageMs > STALE_MS;
  const mins = minutesAgo(live.at);

  return (
    <section className="fb-card space-y-2 p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="fb-display text-xl">{live.labelHi}</h2>
        {/* ⚠️ Purani location kabhi "live" nahi dikhti */}
        {stale ? <Badge tone="muted">{mins !== null ? t.order.stale(mins) : t.common.loading}</Badge> : <Badge tone="ok">● {t.order.live}</Badge>}
      </div>

      {live.rider && live.lat !== null && live.lng !== null ? (
        <LiveMap
          lang={lang}
          map={map}
          label={t.order.track}
          height={260}
          trip={{ kind: 'ORDER', no: orderNumber, leg: live.status }}
          markers={[
            ...(live.to.lat !== null && live.to.lng !== null ? [{ lat: live.to.lat, lng: live.to.lng, kind: 'pin' as const, label: t.order.yourPlace }] : []),
            { lat: live.lat, lng: live.lng, kind: 'rider', label: live.rider.name ?? t.order.rider, stale },
          ]}
        />
      ) : null}

      {live.rider ? (
        <p className="text-base">
          {t.order.rider}: <span className="font-semibold">{live.rider.name ?? '—'}</span>{' '}
          {/* C75 — the API sends the rider's number only while the owner allows it */}
          {live.rider.phone ? (
            <a className="font-semibold text-em-700" href={`tel:+91${live.rider.phone}`}>
              <Icon name="phone" size={15} className="inline" /> {t.order.callRider}
            </a>
          ) : null}
        </p>
      ) : null}
      {live.etaMinutes !== null ? <p className="text-base text-ink-2">{t.checkout.eta(live.etaMinutes)}</p> : null}
    </section>
  );
}
