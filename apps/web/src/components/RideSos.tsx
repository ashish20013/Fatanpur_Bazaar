'use client';

import { useState } from 'react';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { rides as nsRides } from '@/lib/i18n/ns/rides';
import { buttonClass } from './ui';

/** v2 P10c (C164) — SOS during a ride (customer or rider): asks once, sends the note + the phone's position if it has one. */
export function RideSos({ lang, rideNumber }: { lang: Lang; rideNumber: string }): React.ReactNode {
  const r = pickNs(lang, { r: nsRides }).r;
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function send(): Promise<void> {
    setBusy(true);
    setMsg(null);
    // the position is a help, never a condition: 5 s at most, then send without it
    const here = await new Promise<{ lat: number; lng: number } | null>((res) => {
      if (!('geolocation' in navigator)) return res(null);
      const t = setTimeout(() => res(null), 5000);
      navigator.geolocation.getCurrentPosition(
        (p) => {
          clearTimeout(t);
          res({ lat: p.coords.latitude, lng: p.coords.longitude });
        },
        () => {
          clearTimeout(t);
          res(null);
        },
        { enableHighAccuracy: true, maximumAge: 30_000, timeout: 5000 },
      );
    });
    try {
      await call(`/rides/${rideNumber}/sos`, { method: 'POST', body: { note: note.trim() || undefined, ...(here ?? {}) } });
      setMsg({ ok: true, text: r.sosSent });
      setOpen(false);
    } catch (e) {
      setMsg({ ok: false, text: errText(e, lang) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-2 rounded border border-danger bg-card p-3" aria-label="SOS">
      {open ? (
        <>
          <label className="block text-base">
            {r.sosNote}
            <input className="mt-1 h-12 w-full rounded border border-line-2 bg-card px-3 text-body" value={note} onChange={(e) => setNote(e.target.value)} maxLength={255} />
          </label>
          <button type="button" disabled={busy} onClick={() => void send()} className={`${buttonClass('primary', 'lg', true)} !bg-danger`}>
            {r.sosSend}
          </button>
        </>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className={`${buttonClass('secondary', 'md', true)} border-danger text-danger`}>
          {r.sos}
        </button>
      )}
      <p className="text-sm text-ink-2">{r.sos112}</p>
      {msg ? (
        <p role={msg.ok ? 'status' : 'alert'} className={`text-base font-semibold ${msg.ok ? 'text-em-700' : 'text-danger'}`}>
          {msg.text}
        </p>
      ) : null}
    </section>
  );
}
