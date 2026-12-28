'use client';

import { useEffect, useState } from 'react';
import { usePathname } from 'next/navigation';
import { call } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { JOB_CHANGED } from '@/lib/my-place';

const TEXT = {
  hi: { on: 'आपकी जगह ग्राहक को नक्शे पर दिख रही है। काम पूरा होते ही बंद हो जाएगी।', off: 'लोकेशन बंद है। ग्राहक आपको नक्शे पर नहीं देख पा रहे, फ़ोन की लोकेशन चालू करें।' },
  en: { on: 'The customer can see you on the map. It stops when the job is done.', off: 'Location is off. The customer cannot see you on the map; turn on the phone’s location.' },
};
const EVERY = 12_000;

/** C246 — on every page of the rider's panel: while any job of his is on, his position goes to the server (which decides who sees it). */
export function RiderBeacon({ lang }: { lang: Lang }): React.ReactNode {
  const path = usePathname();
  const [active, setActive] = useState(0);
  const [lost, setLost] = useState(false);
  useEffect(() => {
    const ask = (): void => void call<{ active: number }>('/rider/position').then((x) => setActive(x.active), () => undefined);
    ask();
    const i = setInterval(ask, 30_000); // a job the admin gave him
    window.addEventListener(JOB_CHANGED, ask);
    return () => {
      clearInterval(i);
      window.removeEventListener(JOB_CHANGED, ask);
    };
  }, [path]);
  const on = active > 0;
  useEffect(() => {
    if (!on) return;
    if (!('geolocation' in navigator)) return setLost(true);
    // asked again each time, not watched: a rider who stands still must not look lost
    const send = (): void =>
      navigator.geolocation.getCurrentPosition(
        (p) => {
          setLost(false);
          void call<{ active: number }>('/rider/position', { method: 'POST', body: { lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy, ts: Math.round(p.timestamp) } }).then((x) => setActive(x.active), () => undefined);
        },
        (e) => setLost(e.code !== e.TIMEOUT), // slow is not lost: it is asked again in a moment
        { enableHighAccuracy: true, maximumAge: 20_000, timeout: 10_000 },
      );
    send();
    const i = setInterval(send, EVERY);
    return () => clearInterval(i);
  }, [on]);
  if (!on) return null;
  const t = TEXT[lang === 'en' ? 'en' : 'hi'];
  return (
    <p role="status" className={`mb-3 rounded border px-3 py-2 text-base ${lost ? 'border-danger font-semibold text-danger' : 'border-em-600 bg-em-50 text-em-800'}`}>
      {lost ? t.off : t.on}
    </p>
  );
}
