'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { SellerHome, SellerMoney, SellerTask } from '@fb/shared-types';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { shopPanel } from '@/lib/i18n/ns/shopPanel';
import { useLive } from '@/lib/use-live';
import { buttonClass } from '../ui';
import { ShopPinField, type ShopPin } from '../ShopPinField';
import { KycDocs } from '../KycDocs';
import { shopKyc as nsShopKyc } from '@/lib/i18n/ns/shopKyc';
import { SellerItems } from './SellerItems';

/** A short two-tone bell from the browser itself (no sound file to download). */
function bell(ctx: AudioContext): void {
  const now = ctx.currentTime;
  for (const [i, f] of [880, 660, 880, 660].entries()) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, now + i * 0.25);
    g.gain.exponentialRampToValueAtTime(0.35, now + i * 0.25 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.25 + 0.22);
    o.connect(g).connect(ctx.destination);
    o.start(now + i * 0.25);
    o.stop(now + i * 0.25 + 0.24);
  }
}

/**
 * v2 P7a — the shop's panel: new orders ring (sound + browser notification once allowed), "पैक करना शुरू करें",
 * "पिकअप के लिए तैयार". The shop sees items and order numbers only — never the customer's number or address.
 */
export function SellerPanel({ lang, initialHome, initialOpen, initialTab = 'open' }: { lang: Lang; initialHome: SellerHome; initialOpen: SellerTask[]; initialTab?: 'open' | 'done' | 'money' | 'items' }): React.ReactNode {
  const t = pickNs(lang, { shopPanel }).shopPanel;
  const [tab, setTab] = useState<'open' | 'done' | 'money' | 'items'>(initialTab);
  const [money, setMoney] = useState<SellerMoney | null>(null);
  const k = pickNs(lang, { shopKyc: nsShopKyc }).shopKyc;
  const [pin, setPin] = useState<ShopPin | null>(null);
  const [pinMsg, setPinMsg] = useState<string | null>(null);
  const savePin = async (): Promise<void> => {
    if (!pin) return;
    setErr(null);
    try {
      await call('/seller/pin', { method: 'PUT', body: { lat: pin.lat, lng: pin.lng, deviceFixId: pin.deviceFixId } });
      setPin(null);
      setPinMsg(k.pinSaved);
      setHome(await call<SellerHome>('/seller/home'));
    } catch (e) {
      setErr(errText(e, lang));
    }
  };
  const [home, setHome] = useState(initialHome);
  const [rows, setRows] = useState(initialOpen);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [soundOn, setSoundOn] = useState(false);
  const audio = useRef<AudioContext | null>(null);
  const seen = useRef(new Set(initialOpen.filter((r) => r.status === 'NEW').map((r) => r.orderNumber)));

  const load = useCallback(
    async (which = tab): Promise<void> => {
      try {
        if (which === 'items') return; // v2 P9b — the items tab loads its own lists
        if (which === 'money') {
          const [h, m] = await Promise.all([call<SellerHome>('/seller/home'), call<SellerMoney>('/seller/money')]);
          setHome(h);
          setMoney(m);
          return;
        }
        const [h, list] = await Promise.all([call<SellerHome>('/seller/home'), call<SellerTask[]>(`/seller/orders?scope=${which}`)]);
        setHome(h);
        setRows(list);
        if (which === 'open') {
          const fresh = list.filter((r) => r.status === 'NEW' && !seen.current.has(r.orderNumber));
          for (const r of fresh) seen.current.add(r.orderNumber);
          if (fresh.length) {
            if (audio.current) bell(audio.current);
            if (typeof Notification !== 'undefined' && Notification.permission === 'granted') new Notification(t.newOrder, { body: fresh.map((r) => r.orderNumber).join(', ') });
          }
        }
      } catch (e) {
        setErr(errText(e, lang));
      }
    },
    [tab, t, lang],
  );

  useLive({ 'seller.order': () => void load('open') }, () => void load(), 20_000);
  useEffect(() => {
    void load(tab);
  }, [tab, load]);

  const enableSound = (): void => {
    // Browsers play sound only after a tap; one tap here keeps the bell on for this page.
    audio.current ??= new AudioContext();
    void audio.current.resume();
    bell(audio.current);
    setSoundOn(true);
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') void Notification.requestPermission();
  };

  const act = async (no: string, what: 'start' | 'ready'): Promise<void> => {
    setBusy(no + what);
    setErr(null);
    try {
      await call(`/seller/orders/${no}/${what}`, { method: 'POST', body: {} });
      await load('open');
    } catch (e) {
      setErr(errText(e, lang));
    } finally {
      setBusy(null);
    }
  };

  const label = (s: SellerTask['status']): string => (s === 'NEW' ? t.statusNew : s === 'ACCEPTED' ? t.statusAccepted : s === 'READY' ? t.statusReady : t.statusCancelled);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold">{t.title}</h1>
          <p className="text-base text-ink-2">{home.shop.name}</p>
        </div>
        <button type="button" onClick={enableSound} className={buttonClass(soundOn ? 'ghost' : 'primary', 'sm')} aria-pressed={soundOn}>
          🔔 {soundOn ? t.soundOn : t.enableSound}
        </button>
      </div>
      <div className="flex flex-wrap gap-2 text-sm">
        <span className="rounded-full bg-au-50 px-3 py-1 font-semibold text-au-700">{t.newCount(home.counts.new)}</span>
        <span className="rounded-full bg-paper-2 px-3 py-1">{t.packingCount(home.counts.packing)}</span>
        <span className="rounded-full bg-paper-2 px-3 py-1">{t.readyToday(home.counts.readyToday)}</span>
        <span className="rounded-full bg-em-50 px-3 py-1 font-semibold text-em-700 tabular-nums">{t.grossToday(home.grossToday)}</span>
        <button type="button" onClick={() => setTab('money')} className="rounded-full bg-paper-2 px-3 py-1 font-semibold tabular-nums underline-offset-2 hover:underline">
          {t.due(home.due)}
        </button>
      </div>
      <div role="tablist" className="flex flex-wrap gap-2">
        {(['open', 'done', 'money', 'items'] as const).map((k) => (
          <button key={k} role="tab" type="button" aria-selected={tab === k} onClick={() => setTab(k)} className={buttonClass(tab === k ? 'primary' : 'ghost', 'sm')}>
            {k === 'open' ? t.open : k === 'done' ? t.done : k === 'money' ? t.money : t.myItems}
          </button>
        ))}
      </div>
      {err ? <p role="alert" className="text-base text-danger">{err}</p> : null}
      {tab === 'items' ? (
        <SellerItems lang={lang} />
      ) : tab === 'money' ? (
        money ? (
          <div className="space-y-3">
            <div className="fb-card space-y-2 p-4">
              <p className="text-base font-semibold">
                {k.shopPlace}: <span className="font-normal text-ink-2">{home.pin ? `${home.pin.lat}, ${home.pin.lng}` : k.notSet}</span>
              </p>
              <ShopPinField lang={lang} value={pin} onChange={setPin} start={home.pin ? { lat: Number(home.pin.lat), lng: Number(home.pin.lng) } : null} />
              {pin ? (
                <button type="button" onClick={() => void savePin()} className={buttonClass('primary', 'md')}>
                  {k.pinSave}
                </button>
              ) : null}
              {pinMsg ? <p role="status" className="text-base text-em-700">{pinMsg}</p> : null}
            </div>
            <KycDocs lang={lang} />
            <div className="fb-card space-y-1 p-4">
              <p className="text-lg font-bold tabular-nums">{t.due(money.due)}</p>
              <p className="text-sm text-ink-2">
                {t.paidTotal(money.paidTotal)} · {t.commission(money.commissionPct)}
              </p>
              <p className="text-sm text-ink-3">{t.dueHelp}</p>
            </div>
            {money.rows.length === 0 ? (
              <p className="fb-card p-4 text-base text-ink-2">{t.noMoney}</p>
            ) : (
              <ul className="fb-card divide-y divide-line">
                {money.rows.map((r, i) => (
                  <li key={i} className="flex flex-wrap items-baseline justify-between gap-2 p-3 text-base">
                    <span className="min-w-0">
                      <span className="font-semibold">{r.kind === 'PAYOUT' ? t.payout : r.kind === 'ADJUST' ? t.adjust : t.sale(r.orderNumber ?? '')}</span>
                      <span className="block text-sm text-ink-3">
                        {new Date(r.at).toLocaleString(lang === 'hi' ? 'hi-IN' : 'en-IN', { dateStyle: 'short', timeStyle: 'short' })}
                        {r.kind === 'SALE' ? ` · ${t.saleLine(r.gross, r.commission, r.net)}` : r.reference ? ` · UTR ${r.reference}` : ''}
                      </span>
                    </span>
                    <span className={`font-bold tabular-nums ${r.kind === 'PAYOUT' ? 'text-em-700' : ''}`}>
                      ₹{r.net}
                      {r.kind !== 'PAYOUT' ? <span className="ml-2 text-sm font-semibold text-ink-3">{r.paid ? t.paid : t.pending}</span> : null}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        ) : null
      ) : rows.length === 0 ? (
        <p className="fb-card p-4 text-base text-ink-2">{tab === 'open' ? t.none : t.noneDone}</p>
      ) : (
        <ul className="space-y-3">
          {rows.map((r) => (
            <li key={r.orderNumber} className={`fb-card space-y-2 p-4 ${r.status === 'NEW' ? 'ring-2 ring-au-300' : ''}`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="font-bold tabular-nums">{r.orderNumber}</p>
                <span className="text-sm font-semibold text-ink-2">{label(r.status)}</span>
              </div>
              <p className="text-sm text-ink-3">
                {new Date(r.createdAt).toLocaleString(lang === 'hi' ? 'hi-IN' : 'en-IN', { dateStyle: 'short', timeStyle: 'short' })}
                {r.village ? ` · ${r.village}` : ''} · {t.items(r.items.length)} · <span className="tabular-nums">₹{r.gross}</span>
              </p>
              <ul className="list-disc pl-5 text-base">
                {r.items.map((i, n) => (
                  <li key={n}>
                    {i.name} — {i.quantity} × {i.unit}
                  </li>
                ))}
              </ul>
              {r.status === 'NEW' && r.acceptMinutesLeft !== null ? (
                <p className={`text-sm font-semibold ${r.acceptMinutesLeft > 0 ? 'text-au-700' : 'text-danger'}`}>{t.minutesLeft(r.acceptMinutesLeft)}</p>
              ) : null}
              {tab === 'open' ? (
                <div className="flex flex-wrap gap-2">
                  {r.status === 'NEW' ? (
                    <button type="button" disabled={busy !== null} onClick={() => void act(r.orderNumber, 'start')} className={buttonClass('secondary', 'md')}>
                      {t.start}
                    </button>
                  ) : null}
                  <button type="button" disabled={busy !== null} onClick={() => void act(r.orderNumber, 'ready')} className={buttonClass('primary', 'md')}>
                    {t.ready}
                  </button>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
