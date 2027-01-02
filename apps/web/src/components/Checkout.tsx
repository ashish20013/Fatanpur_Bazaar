'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { checkoutStep, paySentence, sayTime, spokenMoney, type AddressView, type PlaceOrderRequest, type PaymentMethod, type PlaceOrderResponse, type QuoteResponse, type ServiceabilityResult } from '@fb/shared-types';
import { publishCart } from '@/lib/cart-bus';
import { call, ClientError, errText, newIdempotencyKey, savePrefs } from '@/lib/client';
import { rupees } from '@/lib/format';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { area as nsArea } from '@/lib/i18n/ns/area';
import { bag as nsBag } from '@/lib/i18n/ns/bag';
import { cart as nsCart } from '@/lib/i18n/ns/cart';
import { checkout as nsCheckout } from '@/lib/i18n/ns/checkout';
import { loc as nsLoc } from '@/lib/i18n/ns/loc';
import { voiceGuide as nsVoiceGuide } from '@/lib/i18n/ns/voiceGuide';
import { GuideBar } from './GuideBar';
import { VoiceOrder } from './VoiceOrder';
import { AddressForm, type AddressDefaults } from './AddressForm';
import { LiveMap } from './map/LiveMap';
import { MapPicker } from './MapPicker';
import { SorryScreen } from './area';
import { Icon } from './icons';
import { ProductVisual } from './ProductVisual';
import { Badge, buttonClass, Skeleton } from './ui';

export type AddressAPI = AddressView;

export interface CheckoutLine {
  productId: number;
  /** P3a — the shop this line buys from (null = default seller). */
  offerId?: number | null;
  /** P3b — the pack (null = base pack). */
  variantId?: number | null;
  quantity: number;
  name: string;
  nameHi: string | null;
  unit: string;
  lineTotal: string;
  image: string | null;
  icon?: string | null;
  family?: string | null;
}

interface Props {
  lang: Lang;
  lines: CheckoutLine[];
  addresses: AddressView[];
  preferredAddressId: number | null;
  walletBalance: string;
  codEnabled: boolean;
  upiEnabled: boolean;
  supportPhone: string;
  defaults: AddressDefaults;
  /** v2 P11c — spoken help / a spoken "yes" to a cash order */
  guideOn: boolean;
  voiceOrderOn: boolean;
  /** Service booking (not from the bag): one service + a chosen slot. */
  slot?: { date: string; start: string; label: string } | null;
}

const addrText = (a: AddressView): string => [a.line1, a.landmark, a.villageNameHi ?? a.villageName ?? a.areaText].filter(Boolean).join(', ');

/**
 * Checkout = the owner's last three steps on ONE page: ① पता ② भुगतान ③ ऑर्डर पक्का.
 * Returning customers: default address and paying online are pre-selected (C226: cash only if he picks it) → one tap. Desktop: two columns with
 * a sticky order summary (the old page had a fixed bar that floated in mid-air on desktop).
 * Every rupee shown comes from the server quote (A12) — the client never computes totals.
 */
export function Checkout({ lang, lines, addresses, preferredAddressId, walletBalance, codEnabled, upiEnabled, supportPhone, defaults, guideOn, voiceOrderOn, slot = null }: Props): React.ReactNode {
  const t = pickNs(lang, { loc: nsLoc, area: nsArea, bag: nsBag, cart: nsCart, checkout: nsCheckout, v: nsVoiceGuide });
  const router = useRouter();
  const [list, setList] = useState(addresses);
  const firstOk = (id: number | null): number | null =>
    list.find((a) => a.id === id && a.isServiceable)?.id ?? list.find((a) => a.isDefault && a.isServiceable)?.id ?? list.find((a) => a.isServiceable)?.id ?? null;
  const [addressId, setAddressId] = useState<number | null>(() => firstOk(preferredAddressId));
  const [adding, setAdding] = useState(addresses.length === 0);
  const [method, setMethod] = useState<PaymentMethod>(upiEnabled || !codEnabled ? 'UPI' : 'GATEWAY');
  // P4 — online options open right now (server decides: UPI direct closes once Cashfree is live)
  const [online, setOnline] = useState<{ upi: boolean; gateway: boolean; gatewayOptions: string[] }>({ upi: upiEnabled, gateway: false, gatewayOptions: [] });
  useEffect(() => {
    void call<{ upi: boolean; gateway: boolean; gatewayOptions: string[] }>('/payments/methods')
      .then((o) => {
        setOnline(o);
        // online wherever there is a way to pay online; cash is picked by hand (or is all there is)
        setMethod((m) => (m === 'COD' ? m : o.gateway ? 'GATEWAY' : o.upi || !codEnabled ? 'UPI' : 'COD'));
      })
      .catch(() => undefined);
  }, [codEnabled]);
  // v2 P8b — money in the wallet (refer & earn, refunds) is used by default; one tap turns it off
  const [useWallet, setUseWallet] = useState(Number(walletBalance) > 0);
  const [coupon, setCoupon] = useState('');
  const [appliedCoupon, setAppliedCoupon] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [quote, setQuote] = useState<QuoteResponse | null>(null);
  // P5a — delivery slot (null = the server's default for this cart)
  const [slotId, setSlotId] = useState<number | null>(null);
  const [quoteErr, setQuoteErr] = useState<string | null>(null);
  const [sorry, setSorry] = useState<ServiceabilityResult | null>(null);
  const [placing, setPlacing] = useState(false);
  const [placeErr, setPlaceErr] = useState<string | null>(null);
  // ONE idempotency key for the whole checkout — a retry never makes a second order (A14 §3).
  const [idemKey] = useState(() => newIdempotencyKey());
  // A31 — why COD is off for this cart right now (one reason, from the server). null = COD fine.
  const [codBlock, setCodBlock] = useState<string | null>(null);
  // C247 — the saved spot stands on a map in front of him and goes with the order; one button moves it, nothing to tick
  const [moving, setMoving] = useState(false);

  const items = useMemo(() => lines.map((l) => ({ productId: l.productId, quantity: l.quantity, offerId: l.offerId ?? null, variantId: l.variantId ?? null })), [lines]);
  const current = list.find((a) => a.id === addressId) ?? null;

  const refreshQuote = useCallback(async (): Promise<void> => {
    if (!addressId) return;
    setQuoteErr(null);
    try {
      const q = await call<QuoteResponse>('/orders/quote', {
        method: 'POST',
        body: { addressId, items, couponCode: appliedCoupon ?? undefined, useWallet, paymentMethod: method, orderType: slot ? 'SERVICE' : undefined, slotId: !slot && slotId ? slotId : undefined },
      });
      setQuote(q);
      setCodBlock(q.cod && !q.cod.allowed ? ((lang === 'hi' ? q.cod.reasonHi : q.cod.reasonEn) ?? t.checkout.codOffBecause) : null);
    } catch (e) {
      // A31 — COD refused for this cart: show the reason on the COD card and move to online payment.
      if (e instanceof ClientError && e.code === 'BUSINESS_RULE' && method === 'COD' && (online.gateway || online.upi)) {
        setCodBlock(errText(e, lang));
        setMethod(online.gateway ? 'GATEWAY' : 'UPI');
        return;
      }
      setQuote(null);
      if (e instanceof ClientError && e.code === 'OUT_OF_SERVICE_AREA') {
        setSorry({
          serviceable: false,
          method: 'UNKNOWN',
          zoneId: null,
          reason: 'OUT_OF_AREA',
          needsVillagePick: false,
          flagNewArea: false,
          distanceKm: typeof e.data?.distanceKm === 'number' ? e.data.distanceKm : null,
          etaMinutes: 0,
          deliveryFee: '0.00',
          minOrder: '0.00',
          servedAreas: Array.isArray(e.data?.servedAreas) ? (e.data.servedAreas as string[]) : [],
          nearestServedKm: typeof e.data?.nearestServedKm === 'number' ? e.data.nearestServedKm : null,
        });
      }
      if (e instanceof ClientError && e.code === 'COUPON_INVALID') setAppliedCoupon(null);
      setQuoteErr(errText(e, lang));
    }
  }, [addressId, appliedCoupon, useWallet, method, items, slot, slotId, lang, online.gateway, online.upi, t.checkout.codOffBecause]);

  useEffect(() => {
    void refreshQuote();
  }, [refreshQuote]);

  const hasPin = Boolean(current && current.lat !== null && current.lng !== null);
  async function movePin(id: number, p: { lat: number; lng: number; moved: boolean }): Promise<void> {
    setMoving(false);
    if (!p.moved) return;
    try {
      const a = await call<AddressView>(`/users/me/addresses/${id}/pin`, { method: 'PUT', body: { lat: p.lat, lng: p.lng } });
      setList((l) => l.map((x) => (x.id === id ? a : x)));
      await refreshQuote();
    } catch (e) {
      setPlaceErr(errText(e, lang));
    }
  }

  /** `spoken` = the amounts he said "yes" to (v2 P11c). Gives back what went wrong, or null. */
  async function place(spoken?: PlaceOrderRequest['expected']): Promise<string | null> {
    if (!addressId || !quote) return quoteErr;
    setPlacing(true);
    setPlaceErr(null);
    try {
      const r = await call<PlaceOrderResponse>('/orders', {
        method: 'POST',
        idempotencyKey: idemKey,
        body: {
          addressId,
          items,
          couponCode: appliedCoupon ?? undefined,
          useWallet,
          paymentMethod: method,
          note: note.trim() || undefined,
          orderType: slot ? 'SERVICE' : undefined,
          slot: slot ? { date: slot.date, start: slot.start } : undefined,
          slotId: !slot && quote?.slots ? quote.slots.selectedId : undefined,
          locationConfirmed: hasPin ? true : undefined,
          // v2 P11f (C171) — the button too means the amounts on the screen: a changed price needs a new yes
          expected: spoken ?? { total: quote.grandTotal, wallet: quote.walletUsed },
        },
      });
      if (!slot) publishCart({ items: [], itemsTotal: '0.00', itemCount: 0, needsPrescription: false, warnings: [] });
      if (method === 'GATEWAY') {
        // P4 — straight to Cashfree's page; the order stays "payment pending" until the gateway says PAID.
        try {
          const s = await call<{ paymentSessionId: string; mode: string }>(`/payments/gateway/session/${r.orderNumber}`, { method: 'POST', body: {} });
          router.push(`/pay/s?sid=${encodeURIComponent(s.paymentSessionId)}&m=${s.mode === 'PROD' ? 'p' : 't'}&o=${encodeURIComponent(r.orderNumber)}`);
          return null;
        } catch {
          // the order exists; its page offers "फिर से भुगतान करें"
        }
      }
      router.push(`/mera/order/${r.orderNumber}?placed=1${spoken ? '&say=1' : ''}`);
      return null;
    } catch (e) {
      setPlaceErr(errText(e, lang));
      if (e instanceof ClientError && e.code === 'BUSINESS_RULE') router.refresh(); // the prices in the list on the left too
      if (spoken || (e instanceof ClientError && (e.code === 'OUT_OF_SERVICE_AREA' || e.code === 'BUSINESS_RULE'))) void refreshQuote();
      setPlacing(false);
      return errText(e, lang);
    }
  }

  const stepCls = (on: boolean): string => `grid h-8 w-8 place-items-center rounded-full text-sm font-bold ${on ? 'bg-em-700 text-au-200' : 'bg-paper-2 text-ink-3'}`;
  const payCard = (m: PaymentMethod, icon: string, title: string, hint: string, blockedBecause: string | null = null): React.ReactNode => (
    <label className={`flex items-center gap-3 rounded-lg border p-3.5 transition-colors duration-150 ${blockedBecause ? 'cursor-not-allowed border-line-2 bg-paper-2 text-ink-2' : method === m ? 'cursor-pointer border-em-600 bg-em-50 ring-1 ring-em-600' : 'cursor-pointer border-line-2 bg-card hover:border-em-300'}`}>
      <input type="radio" name="pay" className="h-5 w-5 accent-em-700" checked={method === m && !blockedBecause} disabled={Boolean(blockedBecause)} onChange={() => setMethod(m)} />
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-au-50 text-em-700 ring-1 ring-au-200">
        <Icon name={icon} size={20} />
      </span>
      <span>
        <span className="block text-body font-semibold">{title}</span>
        {/* Disabled never silently vanishes — it says why (MASTER §10). */}
        <span className={`block text-sm ${blockedBecause ? 'text-danger' : 'text-ink-3'}`}>{blockedBecause ?? hint}</span>
      </span>
    </label>
  );

  const summary = (
    <div className="space-y-3">
      <ul className="divide-y divide-line">
        {lines.map((l) => (
          <li key={l.productId} className="flex items-center gap-3 py-2">
            <span className="h-12 w-12 shrink-0 overflow-hidden rounded-lg ring-1 ring-line">
              <ProductVisual name={l.name} nameHi={l.nameHi} image={l.image} icon={l.icon} family={l.family} lang={lang} size="xs" width={96} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-base font-semibold">{lang === 'hi' ? (l.nameHi ?? l.name) : l.name}</span>
              <span className="block text-sm text-ink-3">
                {slot ? slot.label : `${l.quantity} × ${l.unit}`}
              </span>
              {quote?.closedItems?.some((c) => c.productId === l.productId) ? (
                <span className="block text-sm text-warn">{t.checkout.itemOpensAt(quote.closedItems.find((c) => c.productId === l.productId)?.opensAt ?? '')}</span>
              ) : null}
            </span>
            {!slot ? <span className="fb-price text-base">{rupees(l.lineTotal)}</span> : null}
          </li>
        ))}
      </ul>
      <div className="space-y-1.5 border-t border-line pt-3">
        {quote ? (
          <>
            {quote.breakdown.map((b) => {
              // "डिलीवरी शुल्क ₹0" reads as a charge that happens to be nothing. The shop makes a
              // promise here — no delivery charge, ever — so the line says so in words.
              const zero = Number(b.amount) === 0;
              return (
                <div key={b.label} className="flex justify-between text-base text-ink-2">
                  <span>{b.label}</span>
                  <span className={zero ? 'font-semibold text-em-700' : 'tabular-nums'}>{zero ? t.cart.free : rupees(b.amount)}</span>
                </div>
              );
            })}
            <div className="flex items-baseline justify-between border-t border-dashed border-line-2 pt-2">
              <span className="text-body font-semibold">{t.cart.grandTotal}</span>
              <span className="fb-price text-2xl">{rupees(quote.grandTotal)}</span>
            </div>
            {quote.startsInMin ? null : (
              <p className="flex items-center gap-1.5 text-sm text-em-700">
                <Icon name="scooter" size={16} /> {t.checkout.eta(quote.etaMinutes)}
              </p>
            )}
            {quote.warnings.map((w) => {
              // The server sends codes, not sentences, so both languages read the same rule.
              // "Shop is shut" is the one a customer must not miss, so it gets a real notice.
              const closed = w.startsWith('CLOSED_NOW:');
              return closed ? (
                <p key={w} className="flex items-start gap-2 rounded-lg border border-au-200 bg-au-50 px-3 py-2 text-base text-au-800">
                  <Icon name="clock" size={18} className="mt-0.5 shrink-0" />
                  <span>{t.checkout.closedNow(sayTime(w.slice('CLOSED_NOW:'.length), lang))}</span>
                </p>
              ) : (
                <p key={w} className="text-sm text-au-800">
                  {w}
                </p>
              );
            })}
          </>
        ) : quoteErr ? (
          <p className="rounded-lg bg-[#fdf3f2] px-3 py-2 text-base font-semibold text-danger">{quoteErr}</p>
        ) : addressId ? (
          <Skeleton className="h-16 w-full" />
        ) : (
          <p className="text-base text-ink-3">{t.area.picker}</p>
        )}
      </div>
    </div>
  );

  // v2 P11c — one sentence for whatever is missing now; a spoken yes only for cash, and never where a tick or a paper is still due
  const pay = paySentence(quote, lang, t.v);
  const voiceOk = voiceOrderOn && !slot && method === 'COD' && !codBlock && !quote?.needsPrescription;
  const step = checkoutStep({ hasAddress: Boolean(current) && !adding, serviceable: Boolean(current?.isServiceable), quoted: Boolean(quote), rxMissing: false, cod: method === 'COD' });
  const guide = step === 'READY' ? (voiceOk ? t.v.readyVoice : t.v.ready)(pay) : step === 'READY_ONLINE' ? t.v.readyOnline(spokenMoney(quote?.grandTotal ?? '0', lang)) : step === 'WAIT' && quoteErr ? quoteErr : t.v.step[step];
  const canPlace = Boolean(quote && current?.isServiceable && !placing && !adding);

  return (
    <div className="fb-container pb-32 pt-4 lg:pb-10">
      <h1 className="fb-display text-3xl">{t.checkout.title}</h1>
      <ol className="mt-3 flex items-center gap-2 text-sm text-ink-2" aria-label={t.bag.steps}>
        <li className="flex items-center gap-1.5">
          <span className={stepCls(true)}>1</span> {t.checkout.address}
        </li>
        <li aria-hidden="true" className="h-px w-6 bg-line-2" />
        <li className="flex items-center gap-1.5">
          <span className={stepCls(Boolean(addressId) && !adding)}>2</span> {t.checkout.payment}
        </li>
        <li aria-hidden="true" className="h-px w-6 bg-line-2" />
        <li className="flex items-center gap-1.5">
          <span className={stepCls(Boolean(quote))}>3</span> {t.checkout.place}
        </li>
      </ol>

      {guideOn ? <GuideBar lang={lang} text={guide} step={step} words={t.v} className="mt-3" /> : null}

      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start">
        <div className="space-y-5">
          <section className="fb-card p-4 sm:p-5">
            <h2 className="mb-3 flex items-center gap-2 text-xl font-semibold">
              <Icon name="map-pin" size={20} className="text-au-600" /> {t.checkout.address}
            </h2>
            {adding ? (
              <AddressForm
                lang={lang}
                defaults={defaults}
                onSaved={(a) => {
                  setList([a, ...list.filter((x) => x.id !== a.id)]);
                  if (a.isServiceable) setAddressId(a.id);
                  setAdding(false);
                  void savePrefs({ addressId: a.id });
                }}
                onCancel={list.length ? () => setAdding(false) : undefined}
                onOutOfArea={(r) => setSorry(r)}
              />
            ) : (
              <>
                <ul className="space-y-2">
                  {list.map((a) => (
                    <li key={a.id}>
                      <label className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3.5 transition-colors duration-150 ${addressId === a.id ? 'border-em-600 bg-em-50 ring-1 ring-em-600' : 'border-line-2 hover:border-em-300'} ${a.isServiceable ? '' : 'cursor-not-allowed bg-paper-2 text-ink-2'}`}>
                        <input type="radio" name="address" className="mt-1 h-5 w-5 accent-em-700" checked={addressId === a.id} disabled={!a.isServiceable} onChange={() => setAddressId(a.id)} />
                        <span className="min-w-0 flex-1">
                          <span className="block text-body font-semibold">
                            {a.receiverName}
                            {a.guardianName ? <span className="font-normal text-ink-3"> · {a.guardianName}</span> : null} · {a.phone}
                          </span>
                          <span className="block text-base text-ink-2">{addrText(a)}</span>
                          {a.directions ? <span className="block text-sm text-ink-3">{a.directions}</span> : null}
                          {!a.isServiceable ? <Badge tone="danger">{t.checkout.notServiceable}</Badge> : null}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
                {current && current.lat !== null && current.lng !== null ? (
                  <div className="mt-3 space-y-2">
                    <LiveMap lang={lang} map={defaults.map} label={t.checkout.pinMapLabel} height={180} markers={[{ lat: current.lat, lng: current.lng, kind: 'pin', label: t.checkout.pinMapLabel }]} />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-base text-ink-2">{t.checkout.deliverHere}</p>
                      <button type="button" onClick={() => setMoving(true)} className={buttonClass('secondary', 'sm')}>
                        <Icon name="map-2" size={16} /> {t.loc.change}
                      </button>
                    </div>
                    <MapPicker lang={lang} open={moving} onClose={() => setMoving(false)} start={{ lat: current.lat, lng: current.lng }} tileUrl={defaults.map?.tileUrl} attribution={defaults.map?.attribution} onPick={(p) => void movePin(current.id, p)} />
                  </div>
                ) : null}
                <button type="button" onClick={() => setAdding(true)} className={`${buttonClass('secondary', 'md')} mt-3`}>
                  <Icon name="plus" size={18} /> {t.checkout.addAddress.replace(/^\+\s*/, '')}
                </button>
              </>
            )}
          </section>

          {!slot && quote?.slots && quote.slots.options.length ? (
            // P5a — "कब चाहिए": only slots the shop can keep for this cart and village (server decides)
            <section className="fb-card p-4 sm:p-5">
              <h2 className="mb-3 flex items-center gap-2 text-xl font-semibold">
                <Icon name="clock" size={20} className="text-au-600" /> {t.checkout.when}
              </h2>
              <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t.checkout.when}>
                {quote.slots.options.map((o) => {
                  const on = o.id === quote.slots!.selectedId;
                  return (
                    <button
                      key={o.id}
                      type="button"
                      role="radio"
                      aria-checked={on}
                      onClick={() => setSlotId(o.id)}
                      className={`min-h-12 rounded-lg border px-4 text-left text-base ${on ? 'border-em-600 bg-em-50 font-semibold ring-1 ring-em-600' : 'border-line-2 bg-white'}`}
                    >
                      {lang === 'en' ? o.labelEn : o.labelHi}
                      {o.fee !== null ? <span className="block text-sm font-normal text-ink-3">{Number(o.fee) === 0 ? t.checkout.slotFree : t.checkout.slotFee(o.fee)}</span> : null}
                    </button>
                  );
                })}
              </div>
            </section>
          ) : null}

          <section className="fb-card p-4 sm:p-5">
            <h2 className="mb-3 flex items-center gap-2 text-xl font-semibold">
              <Icon name="wallet" size={20} className="text-au-600" /> {t.checkout.payment}
            </h2>
            <div className="grid gap-2 sm:grid-cols-2">
              {codEnabled ? payCard('COD', 'cash-banknote', t.checkout.cod, t.checkout.codHint, codBlock) : null}
              {online.gateway ? payCard('GATEWAY', 'credit-card', t.checkout.online, gatewayHint(online.gatewayOptions, t.checkout)) : null}
              {online.upi ? payCard('UPI', 'qrcode', t.checkout.upi, t.checkout.upiHint) : null}
            </div>
            {method === 'GATEWAY' ? <p className="mt-2 text-sm text-ink-3">{t.checkout.onlineNote}</p> : null}
            {Number(walletBalance) > 0 ? (
              <label className="mt-3 flex items-center gap-2 text-base">
                <input type="checkbox" className="h-5 w-5 accent-em-700" checked={useWallet} onChange={(e) => setUseWallet(e.target.checked)} />
                {t.cart.wallet} ({rupees(walletBalance)})
              </label>
            ) : null}

            <details className="group mt-4 rounded-lg border border-line px-3.5 py-2.5">
              <summary className="flex cursor-pointer list-none items-center justify-between text-base font-semibold text-em-800">
                <span className="flex items-center gap-2">
                  <Icon name="ticket" size={18} /> {t.checkout.coupon}
                  {appliedCoupon && quote && Number(quote.discount) > 0 ? <Badge tone="ok">{appliedCoupon}</Badge> : null}
                </span>
                <Icon name="chevron-down" size={18} className="transition-transform duration-150 group-open:rotate-180" />
              </summary>
              <div className="mt-3 flex gap-2">
                <input
                  value={coupon}
                  onChange={(e) => setCoupon(e.target.value.toUpperCase().slice(0, 30))}
                  placeholder={t.checkout.couponPlaceholder}
                  aria-label={t.checkout.coupon}
                  className="h-12 min-w-0 flex-1 rounded-lg border border-line-2 bg-card px-3 text-body uppercase outline-none focus:border-em-600"
                />
                <button type="button" onClick={() => setAppliedCoupon(coupon.trim() || null)} className={buttonClass('secondary', 'md')}>
                  {t.checkout.apply}
                </button>
              </div>
              {appliedCoupon && quote && Number(quote.discount) > 0 ? <p className="mt-2 text-base text-ok">{t.checkout.applied(appliedCoupon)}</p> : null}
            </details>

            <details className="group mt-2 rounded-lg border border-line px-3.5 py-2.5">
              <summary className="flex cursor-pointer list-none items-center justify-between text-base font-semibold text-em-800">
                <span className="flex items-center gap-2">
                  <Icon name="notes" size={18} /> {t.checkout.note}
                </span>
                <Icon name="chevron-down" size={18} className="transition-transform duration-150 group-open:rotate-180" />
              </summary>
              <textarea value={note} onChange={(e) => setNote(e.target.value.slice(0, 500))} rows={2} aria-label={t.checkout.note} className="mt-3 w-full rounded-lg border border-line-2 bg-card p-3 text-body outline-none focus:border-em-600" />
            </details>
          </section>
        </div>

        <aside className="lg:sticky lg:top-[96px]">
          <section className="fb-card p-4 sm:p-5">
            <h2 className="mb-2 flex items-center gap-2 text-xl font-semibold">
              <Icon name="receipt" size={20} className="text-au-600" /> {t.bag.title}
            </h2>
            {summary}
            {placeErr ? <p className="mt-3 hidden rounded-lg bg-[#fdf3f2] px-3 py-2 text-base font-semibold text-danger lg:block">{placeErr}</p> : null}
            {voiceOk ? (
              <div className="mt-4">
                <VoiceOrder
                  lang={lang}
                  ask={t.v.ask(lines.length, pay, (lang === 'hi' ? (current?.villageNameHi ?? current?.villageName) : current?.villageName) ?? '')}
                  disabled={!canPlace}
                  onYes={() => place(quote ? { total: quote.grandTotal, wallet: quote.walletUsed, voice: true } : undefined)}
                />
              </div>
            ) : null}
            <button type="button" disabled={!canPlace} onClick={() => void place()} className={`${buttonClass('primary', 'lg', true)} mt-4 hidden lg:inline-flex`}>
              {placing ? t.checkout.placing : t.checkout.place} <Icon name="arrow-right" size={18} />
            </button>
          </section>
        </aside>
      </div>

      {/* Phone: the total + place button stay under the thumb. */}
      <div data-bottom-bar className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-card/95 px-3 pb-[calc(env(safe-area-inset-bottom)+10px)] pt-2.5 shadow-3 backdrop-blur lg:hidden">
        {placeErr ? <p role="alert" className="mx-auto mb-2 max-w-2xl text-base font-semibold text-danger">{placeErr}</p> : null}
        <div className="mx-auto flex max-w-2xl items-center gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-sm text-ink-3">{t.cart.grandTotal}</p>
            <p className="fb-price text-xl">{quote ? rupees(quote.grandTotal) : '—'}</p>
          </div>
          <button type="button" disabled={!canPlace} onClick={() => void place()} className={`${buttonClass('primary', 'lg')} flex-[1.4]`}>
            {placing ? t.checkout.placing : t.checkout.place}
          </button>
        </div>
      </div>

      {sorry ? (
        <SorryScreen
          lang={lang}
          result={sorry}
          supportPhone={supportPhone}
          source="CHECKOUT"
          onClose={() => setSorry(null)}
          onPickAnother={() => {
            setSorry(null);
            setAdding(true);
          }}
        />
      ) : null}
    </div>
  );
}

/** "UPI / QR · कार्ड · नेटबैंकिंग" from Cashfree's option codes (cc + dc are one "card"). */
function gatewayHint(opts: string[], t: { optUpi: string; optCard: string; optNb: string; optWallet: string }): string {
  const out: string[] = [];
  if (opts.includes('upi')) out.push(t.optUpi);
  if (opts.includes('cc') || opts.includes('dc')) out.push(t.optCard);
  if (opts.includes('nb')) out.push(t.optNb);
  if (opts.includes('app')) out.push(t.optWallet);
  return out.join(' · ');
}

