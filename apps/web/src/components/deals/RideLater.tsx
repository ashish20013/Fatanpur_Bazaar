'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { ChatView, DealView, RideVehicleCard, RideVehicleKind } from '@fb/shared-types';
import { talkWords } from '@fb/shared-types/dist/talk';
import { startCall } from '@/lib/call-bus';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { deals as nsDeals } from '@/lib/i18n/ns/deals';
import { rides as nsRides } from '@/lib/i18n/ns/rides';
import { CardPhoto } from '../service/CardPhoto';
import { ServiceReviews } from '../service/ServiceReviews';
import { buttonClass } from '../ui';

/** v2 P14d (C192) — vehicles that can be booked for a later time; one tap opens the talk with that rider. */
export function RideLater({ lang, cards, loggedIn }: { lang: Lang; cards: RideVehicleCard[]; loggedIn: boolean }): React.ReactNode {
  const { d, r } = pickNs(lang, { d: nsDeals, r: nsRides });
  const router = useRouter();
  const [kind, setKind] = useState<RideVehicleKind | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const kinds = [...new Set(cards.map((c) => c.kind))];
  const shown = cards.filter((c) => !kind || c.kind === kind);

  async function talk(id: number, ring = false): Promise<void> {
    if (!loggedIn) return router.push(`/login?next=${encodeURIComponent('/sawari')}`);
    setErr(null);
    setBusy(id);
    try {
      const v = await call<DealView>('/deals', { method: 'POST', body: { vehicleId: id } });
      if (ring) {
        startCall({ conversationId: (await call<ChatView>(`/chats/deal/${v.dealNumber}`, { method: 'POST', body: {} })).id });
        setBusy(null);
      } else router.push(`/mera/deals/${v.dealNumber}`);
    } catch (e) {
      setErr(errText(e, lang));
      setBusy(null);
    }
  }

  return (
    <section className="space-y-3 border-t border-line pt-5" aria-labelledby="later-h">
      <div>
        <h2 id="later-h" className="text-xl font-bold">
          {d.later}
        </h2>
        <p className="text-base text-ink-2">{d.laterLead}</p>
      </div>
      {kinds.length > 1 ? (
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={d.later}>
          {[null, ...kinds].map((k) => (
            <button key={k ?? 'all'} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)} className={`min-h-11 rounded border px-4 text-base ${kind === k ? 'border-em-700 bg-em-700 font-semibold text-white' : 'border-line-2 bg-card'}`}>
              {k ? r.kind[k] : d.all}
            </button>
          ))}
        </div>
      ) : null}
      {shown.length === 0 ? <p className="rounded border border-line bg-card p-4 text-base">{d.none}</p> : null}
      {err ? (
        <p role="alert" className="text-base text-danger">
          {err}
        </p>
      ) : null}
      <ul className="space-y-2">
        {shown.map((c) => (
          <li key={c.vehicleId} className="space-y-2 rounded border border-line bg-card p-3">
            <div className="flex gap-3">
              <CardPhoto photo={c.photo} alt={`${r.kind[c.kind]} ${c.model}`} />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-baseline justify-between gap-2 text-base">
                  <b>
                    {r.kind[c.kind]} · {c.model}
                  </b>
                  {c.onDuty ? <span className="text-sm font-semibold text-em-700">{d.onDuty}</span> : null}
                </p>
                <p className="text-base text-ink-2">
                  {c.riderName} · {d.seats(c.seats)}
                  {c.colour ? ` · ${c.colour}` : ''} · {d.trips(c.trips)}
                </p>
              </div>
            </div>
            <ServiceReviews lang={lang} subject="RIDER" id={c.riderId} rating={c.rating} />
            <button type="button" disabled={busy !== null} onClick={() => void talk(c.vehicleId)} className={buttonClass('secondary', 'md', true)}>
              {d.talk}
            </button>
            {c.talk?.call ? <button type="button" disabled={busy !== null} onClick={() => void talk(c.vehicleId, true)} className={buttonClass('secondary', 'md', true)}>{talkWords[lang].callBtn}</button> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
