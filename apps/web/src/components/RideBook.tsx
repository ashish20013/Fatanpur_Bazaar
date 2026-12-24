'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { AddressView, RideOptionsView, RideQuote, RideVehicleKind, RideView } from '@fb/shared-types';
import { acquireFix, registerFix } from '@/lib/gps';
import { BRAND } from '@/lib/env';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { loc as nsLoc } from '@/lib/i18n/ns/loc';
import { rides as nsRides } from '@/lib/i18n/ns/rides';
import { MapPicker } from './MapPicker';
import { buttonClass } from './ui';

type Pt = { lat: number; lng: number; fixId?: number | null; villageId?: number | null; label: string };
const km = (m: number): string => (m / 1000).toFixed(1);

/**
 * v2 P10b (C163) — book a ride: vehicle → pickup (a saved address, or a pin confirmed on the map — GPS only
 * suggests, §11.3) → drop (pin + a name) → the server's fare → pay first (wallet or online). The fare shown is
 * the server's; if it changed by the time of booking the server refuses and the new fare is shown again.
 */
export function RideBook({ lang, options, addresses, loggedIn }: { lang: Lang; options: RideOptionsView; addresses: AddressView[]; loggedIn: boolean }): React.ReactNode {
  const t = pickNs(lang, { r: nsRides, loc: nsLoc });
  const r = t.r;
  const router = useRouter();
  const pinned = addresses.filter((a) => a.lat !== null && a.lng !== null && a.isServiceable);
  const [kind, setKind] = useState<RideVehicleKind>(options.kinds[0]?.kind ?? 'BIKE');
  const [from, setFrom] = useState<'saved' | 'other'>(pinned.length ? 'saved' : 'other');
  const [addrId, setAddrId] = useState<number | null>(pinned.find((a) => a.isDefault)?.id ?? pinned[0]?.id ?? null);
  const [pickup, setPickup] = useState<Pt | null>(null);
  const [drop, setDrop] = useState<Pt | null>(null);
  const [dropName, setDropName] = useState('');
  const [pickupName, setPickupName] = useState('');
  const [note, setNote] = useState('');
  const [mapFor, setMapFor] = useState<'pickup' | 'drop' | null>(null);
  const [mapStart, setMapStart] = useState<{ lat: number; lng: number }>({ lat: BRAND.lat, lng: BRAND.lng });
  const [mapNote, setMapNote] = useState<string | null>(null);
  const [suggestFix, setSuggestFix] = useState<{ lat: number; lng: number; fixId: number | null } | null>(null);
  const [quote, setQuote] = useState<RideQuote | null>(null);
  const [pay, setPay] = useState<'WALLET' | 'ONLINE'>('WALLET');
  const [wallet, setWallet] = useState<string | null>(null);
  const [online, setOnline] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!loggedIn) return;
    void call<{ balance: string }>('/users/me/wallet?perPage=1').then((w) => setWallet(w.balance), () => undefined);
    void call<{ gateway: boolean }>('/payments/methods').then((m) => setOnline(Boolean(m.gateway)), () => undefined);
  }, [loggedIn]);
  useEffect(() => {
    if (quote && wallet !== null && Number(wallet) < Number(quote.fare) && online) setPay('ONLINE');
  }, [quote, wallet, online]);
  // anything changed → the old fare no longer applies
  useEffect(() => setQuote(null), [kind, from, addrId, pickup, drop]);

  const savedPt = (): Pt | null => {
    const a = pinned.find((x) => x.id === addrId);
    return a ? { lat: a.lat!, lng: a.lng!, villageId: a.villageId, label: [a.line1, a.villageNameHi ?? a.villageName].filter(Boolean).join(', ').slice(0, 200) } : null;
  };
  const thePickup = (): Pt | null => (from === 'saved' ? savedPt() : pickup ? { ...pickup, label: pickupName.trim() || pickup.label } : null);

  async function openPickupMap(): Promise<void> {
    setBusy(true);
    setMapNote(null);
    const g = await acquireFix({ readings: 3, timeoutMs: 15_000, maxAgeMs: 120_000, thresholdM: 500 });
    setBusy(false);
    if (g.ok) {
      const fixId = await registerFix(g.fix, 'OTHER');
      setSuggestFix({ lat: g.fix.lat, lng: g.fix.lng, fixId });
      setMapStart({ lat: g.fix.lat, lng: g.fix.lng });
      setMapNote(t.loc.gpsSuggest(g.fix.accuracyM));
    } else {
      setSuggestFix(null);
      setMapStart(pickup ?? { lat: BRAND.lat, lng: BRAND.lng });
      setMapNote(g.reason === 'TOO_INACCURATE' && g.accuracyM !== null ? t.loc.weak(g.accuracyM) : t.loc.denied);
    }
    setMapFor('pickup');
  }
  function openDropMap(): void {
    const p = thePickup();
    setMapStart(drop ?? (p ? { lat: p.lat, lng: p.lng } : { lat: BRAND.lat, lng: BRAND.lng }));
    setMapNote(null);
    setMapFor('drop');
  }

  function body(): Record<string, unknown> | null {
    const p = thePickup();
    if (!p || !drop || dropName.trim().length < 2) return null;
    return {
      kind,
      pickup: { lat: p.lat, lng: p.lng, label: p.label, villageId: p.villageId ?? null },
      drop: { lat: drop.lat, lng: drop.lng, label: dropName.trim() },
    };
  }

  async function getQuote(): Promise<void> {
    const b = body();
    if (!b) return;
    setErr(null);
    setBusy(true);
    try {
      setQuote(await call<RideQuote>('/rides/quote', { method: 'POST', body: b }));
    } catch (e) {
      setErr(errText(e, lang));
    } finally {
      setBusy(false);
    }
  }

  async function book(): Promise<void> {
    const b = body();
    if (!b || !quote) return;
    if (!loggedIn) return router.push(`/login?next=${encodeURIComponent('/sawari')}`);
    setErr(null);
    setBusy(true);
    try {
      const p = thePickup();
      const v = await call<RideView>('/rides', { method: 'POST', body: { ...b, pickupFixId: from === 'other' ? (p?.fixId ?? null) : null, payMethod: pay, quotedFare: quote.fare, note: note.trim() || undefined } });
      if (v.status === 'PENDING_PAYMENT') {
        const s = await call<{ paymentSessionId: string; mode: string }>(`/rides/${v.rideNumber}/pay`, { method: 'POST', body: {} });
        router.push(`/pay/s?sid=${encodeURIComponent(s.paymentSessionId)}&m=${s.mode === 'PROD' ? 'p' : 't'}&o=${encodeURIComponent(v.rideNumber)}`);
        return;
      }
      router.push(`/mera/rides/${v.rideNumber}`);
    } catch (e) {
      setErr(errText(e, lang));
      // the fare may have changed: show the new one
      void getQuote();
    } finally {
      setBusy(false);
    }
  }

  const p = thePickup();
  const ready = !!body();
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={r.title}>
        {options.kinds.map((k) => (
          <button key={k.kind} type="button" role="radio" aria-checked={kind === k.kind} onClick={() => setKind(k.kind)} className={`min-h-12 rounded border px-4 text-left ${kind === k.kind ? 'border-em-700 bg-em-50' : 'border-line-2 bg-card'}`}>
            <span className="block text-base font-semibold">{r.kind[k.kind]}</span>
            <span className="block text-sm text-ink-3">{r.perKm(k.ratePerKm)}</span>
          </button>
        ))}
      </div>
      <p className="text-sm text-ink-3">{r.minFare(options.minFare)}</p>

      <section className="space-y-2 rounded border border-line bg-card p-4" aria-labelledby="rb-from">
        <h2 id="rb-from" className="text-lg font-bold">
          {r.pickup}
        </h2>
        {pinned.length ? (
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={r.pickup}>
            <button type="button" role="radio" aria-checked={from === 'saved'} onClick={() => setFrom('saved')} className={`min-h-12 rounded border px-3 text-base ${from === 'saved' ? 'border-em-700 bg-em-50 font-semibold' : 'border-line-2'}`}>
              {r.pickupSaved}
            </button>
            <button type="button" role="radio" aria-checked={from === 'other'} onClick={() => setFrom('other')} className={`min-h-12 rounded border px-3 text-base ${from === 'other' ? 'border-em-700 bg-em-50 font-semibold' : 'border-line-2'}`}>
              {r.pickupOther}
            </button>
          </div>
        ) : null}
        {from === 'saved' && pinned.length ? (
          <select aria-label={r.pickupSaved} className="h-12 w-full rounded border border-line-2 bg-card px-3 text-body" value={addrId ?? ''} onChange={(e) => setAddrId(Number(e.target.value))}>
            {pinned.map((a) => (
              <option key={a.id} value={a.id}>
                {a.label} — {a.line1}
                {a.villageNameHi || a.villageName ? `, ${a.villageNameHi ?? a.villageName}` : ''}
              </option>
            ))}
          </select>
        ) : (
          <>
            {pickup ? <p className="text-base font-semibold text-em-700">{r.pickupDone}</p> : null}
            <button type="button" disabled={busy} onClick={() => void openPickupMap()} className={buttonClass(pickup ? 'secondary' : 'primary', 'md')}>
              {pickup ? r.pickupChange : r.pickupPick}
            </button>
            <label className="block text-base">
              {r.pickupName}
              <input className="mt-1 h-12 w-full rounded border border-line-2 bg-card px-3 text-body" value={pickupName} onChange={(e) => setPickupName(e.target.value)} maxLength={200} />
            </label>
          </>
        )}
      </section>

      <section className="space-y-2 rounded border border-line bg-card p-4" aria-labelledby="rb-to">
        <h2 id="rb-to" className="text-lg font-bold">
          {r.drop}
        </h2>
        {drop ? <p className="text-base font-semibold text-em-700">{r.dropDone}</p> : null}
        <button type="button" disabled={!p} onClick={openDropMap} className={buttonClass(drop ? 'secondary' : 'primary', 'md')}>
          {drop ? r.dropChange : r.dropPick}
        </button>
        <label className="block text-base">
          {r.dropName}
          <input className="mt-1 h-12 w-full rounded border border-line-2 bg-card px-3 text-body" value={dropName} onChange={(e) => setDropName(e.target.value)} maxLength={200} />
        </label>
        <label className="block text-base">
          {r.note}
          <input className="mt-1 h-12 w-full rounded border border-line-2 bg-card px-3 text-body" value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
        </label>
      </section>

      {!quote ? (
        <button type="button" disabled={!ready || busy} onClick={() => void getQuote()} className={buttonClass('primary', 'lg', true)}>
          {r.getFare}
        </button>
      ) : (
        <section className="space-y-3 rounded border border-em-600 bg-card p-4" aria-live="polite">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-base">
              {r.fare} · {r.dist(km(quote.distanceM))}
            </span>
            <span className="text-2xl font-bold tabular-nums">₹{quote.fare}</span>
          </div>
          {quote.distanceKind === 'STRAIGHT' ? <p className="text-sm text-ink-3">{r.straight}</p> : null}
          <p className={`text-base ${quote.ridersOnline ? 'text-em-700' : 'font-semibold text-danger'}`}>{quote.ridersOnline ? r.ridersOn(quote.ridersOnline) : r.noRiders}</p>
          {loggedIn ? (
            <div className="space-y-2" role="radiogroup" aria-label="Payment">
              <label className={`flex min-h-12 items-center gap-3 rounded border px-3 ${pay === 'WALLET' ? 'border-em-700 bg-em-50' : 'border-line'}`}>
                <input type="radio" name="ridepay" checked={pay === 'WALLET'} onChange={() => setPay('WALLET')} />
                <span className="text-base">{r.payWallet(wallet ?? '0.00')}</span>
              </label>
              {online ? (
                <label className={`flex min-h-12 items-center gap-3 rounded border px-3 ${pay === 'ONLINE' ? 'border-em-700 bg-em-50' : 'border-line'}`}>
                  <input type="radio" name="ridepay" checked={pay === 'ONLINE'} onChange={() => setPay('ONLINE')} />
                  <span className="text-base">{r.payOnline}</span>
                </label>
              ) : null}
            </div>
          ) : null}
          <button type="button" disabled={busy || !quote.ridersOnline} onClick={() => void book()} className={buttonClass('primary', 'lg', true)}>
            {loggedIn ? r.book(quote.fare) : r.login}
          </button>
        </section>
      )}
      {err ? (
        <p role="alert" className="text-base text-danger">
          {err}
        </p>
      ) : null}

      <MapPicker
        lang={lang}
        open={mapFor !== null}
        onClose={() => setMapFor(null)}
        start={mapStart}
        note={mapNote}
        onPick={(x) => {
          if (mapFor === 'pickup') {
            const gps = suggestFix !== null && !x.moved;
            setPickup({ lat: x.lat, lng: x.lng, fixId: gps || suggestFix ? (suggestFix?.fixId ?? null) : null, label: lang === 'en' ? 'Pin on the map' : 'नक्शे पर लगाई जगह' });
          } else setDrop({ lat: x.lat, lng: x.lng, label: dropName });
          setMapFor(null);
        }}
      />
    </div>
  );
}
