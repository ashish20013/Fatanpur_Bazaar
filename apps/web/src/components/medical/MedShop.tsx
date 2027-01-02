'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { AddressView, MedItemCard, MedOrderView, MedStoreCard } from '@fb/shared-types';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { medical as nsMed } from '@/lib/i18n/ns/medical';
import { CardPhoto, CardVideo } from '../service/CardPhoto';
import { ServiceReviews } from '../service/ServiceReviews';
import { buttonClass } from '../ui';
import { MedPic, mmYyyy, rs } from './bits';
import { AddressPick, RxPhoto, defaultAddress } from './RxPhoto';

type Bag = { item: MedItemCard; n: number }[];
type Found = { items: MedItemCard[]; total: number };
const KEY = 'fb-med-bag';
const input = 'h-12 w-full rounded border border-line-2 bg-card px-3 text-body';

/**
 * v2 P14g (C205) — medicines of every store in one list, each with its store's name. A bag holds ONE store (its bill, its
 * licence); another store's medicine asks first. Then place + prescription, and the order page takes the money.
 */
export function MedShop({ lang, stores, initial, addresses, loggedIn, children }: { lang: Lang; stores: MedStoreCard[]; initial: Found; addresses: AddressView[]; loggedIn: boolean; children?: React.ReactNode }): React.ReactNode {
  const m = pickNs(lang, { m: nsMed }).m;
  const router = useRouter();
  const [found, setFound] = useState(initial);
  const [q, setQ] = useState('');
  const [asked, setAsked] = useState('');
  const [store, setStore] = useState<number | null>(null);
  const [bag, setBag] = useState<Bag>([]);
  const [swap, setSwap] = useState<MedItemCard | null>(null);
  const [step, setStep] = useState<'list' | 'send'>('list');
  const [addr, setAddr] = useState<number | null>(defaultAddress(addresses));
  const [rxId, setRxId] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const shown = stores.find((s) => s.id === store) ?? (stores.length === 1 ? stores[0] : undefined);

  // survives the login page; a browser that keeps nothing just starts empty
  useEffect(() => {
    try {
      const b = JSON.parse(sessionStorage.getItem(KEY) ?? '[]') as Bag;
      if (Array.isArray(b) && b.length) {
        setBag(b);
        if (new URLSearchParams(location.search).has('bag')) setStep('send');
      }
    } catch {
      /* nothing kept */
    }
    // one store's own link, from the "our shops" line
    const one = Number(new URLSearchParams(location.search).get('store'));
    if (stores.some((s) => s.id === one)) {
      setStore(one);
      void load('', one);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as the page opens
  }, []);
  const keep = (b: Bag): void => {
    setBag(b);
    if (!b.length) setStep('list');
    try {
      sessionStorage.setItem(KEY, JSON.stringify(b));
    } catch {
      /* nothing kept */
    }
  };

  async function load(text: string, storeId: number | null, page = 1): Promise<void> {
    setErr(null);
    setBusy(true);
    try {
      const x = await call<Found>(`/med/items?${new URLSearchParams({ q: text.trim(), page: String(page), ...(storeId ? { store: String(storeId) } : {}) }).toString()}`);
      setFound(page === 1 ? x : { total: x.total, items: [...found.items, ...x.items.filter((i) => !found.items.some((o) => o.id === i.id))] });
      setAsked(text.trim());
    } catch (e) {
      setErr(errText(e, lang));
    } finally {
      setBusy(false);
    }
  }
  const count = (id: number): number => bag.find((b) => b.item.id === id)?.n ?? 0;
  const put = (item: MedItemCard, n: number): void => {
    if (n > 0 && bag.length && bag[0]!.item.store.id !== item.store.id) return setSwap(item);
    keep(n <= 0 ? bag.filter((b) => b.item.id !== item.id) : count(item.id) ? bag.map((b) => (b.item.id === item.id ? { ...b, n: Math.min(n, 50) } : b)) : [...bag, { item, n }]);
  };
  const goods = bag.reduce((a, b) => a + Number(b.item.price) * b.n, 0);
  const pieces = bag.reduce((a, b) => a + b.n, 0);
  const needRx = bag.some((b) => b.item.rxRequired);

  async function place(): Promise<void> {
    setErr(null);
    setBusy(true);
    try {
      const v = await call<MedOrderView>('/med/orders', { method: 'POST', body: { storeId: bag[0]!.item.store.id, items: bag.map((b) => ({ itemId: b.item.id, quantity: b.n })), addressId: addr, rxId: rxId ?? undefined, note: note.trim() || undefined } });
      keep([]);
      router.push(`/mera/dawa/${v.medNumber}`);
    } catch (e) {
      setErr(errText(e, lang));
      setBusy(false);
    }
  }

  const stepper = (i: MedItemCard): React.ReactNode => (
    <span className="inline-flex shrink-0 items-center rounded-full border border-em-700">
      <button type="button" aria-label={`${m.less}: ${i.name}`} onClick={() => put(i, count(i.id) - 1)} className="h-11 w-11 text-xl font-bold text-em-700">−</button>
      <b className="min-w-6 text-center tabular-nums">{count(i.id)}</b>
      <button type="button" aria-label={`${m.plus}: ${i.name}`} onClick={() => put(i, count(i.id) + 1)} className="h-11 w-11 text-xl font-bold text-em-700">+</button>
    </span>
  );

  if (step === 'send' && bag.length) {
    const s = bag[0]!.item.store;
    return (
      <section className="space-y-4" aria-labelledby="med-send">
        <button type="button" onClick={() => setStep('list')} className="inline-flex min-h-11 items-center font-semibold text-em-700">← {m.back}</button>
        <div className="fb-card space-y-2 p-4 text-base">
          <h2 id="med-send" className="text-lg font-bold">{m.yourOrder}</h2>
          <p className="text-ink-2">{m.from(s.name)}</p>
          <ul className="divide-y divide-line">
            {bag.map((b) => (
              <li key={b.item.id} className="flex items-center justify-between gap-2 py-2">
                <span className="min-w-0">
                  <b>{b.item.name}</b>
                  <span className="block text-sm text-ink-2">{b.item.pack} · ₹{rs(b.item.price)}</span>
                </span>
                {stepper(b.item)}
              </li>
            ))}
          </ul>
          <p className="flex justify-between"><span>{m.goods}</span><span className="tabular-nums">₹{rs(goods)}</span></p>
          <p className="flex justify-between"><span>{m.fee}</span><span className="tabular-nums">₹{rs(s.deliveryFee)}</span></p>
          <p className="flex justify-between text-lg font-bold"><span>{m.total}</span><span className="tabular-nums">₹{rs(goods + Number(s.deliveryFee))}</span></p>
        </div>
        {loggedIn ? (
          <div className="fb-card space-y-4 p-4">
            {needRx ? (
              <>
                <p className="text-base">{m.rxNeed}</p>
                <RxPhoto lang={lang} value={rxId} onChange={setRxId} />
              </>
            ) : null}
            <AddressPick lang={lang} addresses={addresses} value={addr} onChange={setAddr} />
            <label className="block text-base">
              {m.note}
              <input className={`mt-1 ${input}`} maxLength={300} placeholder={m.noteHint} value={note} onChange={(e) => setNote(e.target.value)} />
            </label>
            <button type="button" disabled={busy || !addr || (needRx && !rxId)} onClick={() => void place()} className={buttonClass('primary', 'lg', true)}>{m.placeIt}</button>
          </div>
        ) : (
          <button type="button" onClick={() => router.push(`/login?next=${encodeURIComponent('/medical?bag=1')}`)} className={buttonClass('primary', 'lg', true)}>{m.next}</button>
        )}
        {err ? <p role="alert" className="text-base text-danger">{err}</p> : null}
      </section>
    );
  }

  return (
    <section className="space-y-3">
      {children}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void load(q, store);
        }}
      >
        <input type="search" aria-label={m.search} placeholder={m.search} className={input} maxLength={60} value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="submit" disabled={busy} className={buttonClass('primary', 'md')}>{m.find}</button>
      </form>
      {stores.length > 1 ? (
        <div className="flex flex-wrap gap-2" role="group" aria-label={m.stores}>
          {[{ id: 0, name: m.all, isOpen: true }, ...stores].map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={(store ?? 0) === s.id}
              onClick={() => {
                setStore(s.id || null);
                void load(q, s.id || null);
              }}
              className={`min-h-11 rounded border px-4 text-base ${(store ?? 0) === s.id ? 'border-em-700 bg-em-50 font-semibold' : 'border-line-2 bg-card'}`}
            >
              {s.name}
              {s.isOpen ? '' : ` · ${m.shut}`}
            </button>
          ))}
        </div>
      ) : null}
      {shown ? (
        <div className="flex gap-3 rounded border border-line bg-card p-3 text-base">
          <CardPhoto photo={shown.photo} alt={shown.name} />
          <div className="min-w-0 flex-1">
            <b>{shown.name}</b>
            {shown.address ? <p className="text-sm text-ink-2">{shown.address}</p> : null}
            <CardVideo video={shown.video} name={shown.name} lang={lang} />
            <ServiceReviews key={shown.id} lang={lang} subject="SELLER" id={shown.id} rating={shown.rating} />
          </div>
        </div>
      ) : null}
      {err ? <p role="alert" className="text-base text-danger">{err}</p> : null}
      {found.items.length ? (
        <ul className="grid gap-2 sm:grid-cols-2">
          {found.items.map((i) => (
            <li key={i.id} className="space-y-2 rounded border border-line bg-card p-3 text-base">
              <div className="flex gap-3">
                <CardPhoto photo={i.photo} alt={i.name} fallback={<MedPic form={i.form} />} />
                <div className="min-w-0 flex-1">
                  <p className="flex justify-between gap-2 text-body"><b>{i.name}</b><b className="tabular-nums">₹{rs(i.price)}</b></p>
                  <p className="text-sm text-ink-2">{i.salt}</p>
                  <p className="text-sm text-ink-2">{i.company} · {i.pack} · {m.expiry} {mmYyyy(i.expiry)}</p>
                </div>
              </div>
              <CardVideo video={i.video} name={i.name} lang={lang} />
              <div className="flex items-center justify-between gap-2">
                <p className="min-w-0 text-sm">
                  <b className="block truncate">{i.store.name}</b>
                  <span className={i.rxRequired ? 'font-semibold text-au-700' : 'text-em-700'}>{i.rxRequired ? m.rx : m.noRx}</span>
                </p>
                {!i.store.isOpen || !i.inStock ? (
                  <span className="shrink-0 text-ink-3">{i.store.isOpen ? m.gone : m.shut}</span>
                ) : count(i.id) ? (
                  stepper(i)
                ) : (
                  <button type="button" aria-label={`${m.add}: ${i.name}`} onClick={() => put(i, 1)} className={buttonClass('secondary', 'md')}>{m.add}</button>
                )}
              </div>
              {swap?.id === i.id ? (
                <div role="alertdialog" aria-label={m.swap(bag[0]?.item.store.name ?? '')} className="space-y-2 rounded border border-au-300 bg-au-50 p-3">
                  <p>{m.swap(bag[0]?.item.store.name ?? '')}</p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        keep([{ item: i, n: 1 }]);
                        setSwap(null);
                      }}
                      className={buttonClass('primary', 'md')}
                    >
                      {m.swapYes}
                    </button>
                    <button type="button" onClick={() => setSwap(null)} className={buttonClass('ghost', 'md')}>{m.swapNo}</button>
                  </div>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="fb-card p-4 text-base">{stores.length ? m.none : m.noneYet}</p>
      )}
      {found.items.length < found.total ? (
        <button type="button" disabled={busy} onClick={() => void load(asked, store, Math.floor(found.items.length / 24) + 1)} className={buttonClass('ghost', 'md', true)}>{m.more}</button>
      ) : null}
      {bag.length ? (
        <div className="sticky z-20 flex items-center justify-between gap-3 rounded border border-em-700 bg-em-50 p-3 shadow" style={{ bottom: 'calc(env(safe-area-inset-bottom) + 10px + var(--fb-strip-h, 0px) + var(--fb-shops-h, 0px) + var(--fb-bag-h, 0px))' }}>
          <span className="min-w-0 text-base">
            <b className="tabular-nums">{m.bagLine(pieces, rs(goods))}</b>
            <span className="block truncate text-sm text-ink-2">{m.from(bag[0]!.item.store.name)}</span>
          </span>
          <button
            type="button"
            onClick={() => {
              setStep('send');
              window.scrollTo(0, 0);
            }}
            className={buttonClass('primary', 'md')}>{m.next}</button>
        </div>
      ) : null}
    </section>
  );
}

/** C205 — no list needed: the photo goes to every open store, the first to say yes makes the bill. */
export function SendParchi({ lang, addresses, loggedIn }: { lang: Lang; addresses: AddressView[]; loggedIn: boolean }): React.ReactNode {
  const m = pickNs(lang, { m: nsMed }).m;
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [rxId, setRxId] = useState<number | null>(null);
  const [addr, setAddr] = useState<number | null>(defaultAddress(addresses));
  const [note, setNote] = useState('');
  const [yes, setYes] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (new URLSearchParams(location.search).has('parchi')) setOpen(loggedIn);
  }, [loggedIn]);
  async function send(): Promise<void> {
    setErr(null);
    setBusy(true);
    try {
      router.push(`/mera/dawa/${(await call<MedOrderView>('/med/parchi', { method: 'POST', body: { rxId, addressId: addr, note: note.trim() || undefined, consent: true } })).medNumber}`);
    } catch (e) {
      setErr(errText(e, lang));
      setBusy(false);
    }
  }
  return (
    <section className="space-y-3 rounded border border-em-600 bg-em-50 p-4" aria-labelledby="parchi-h">
      <h2 id="parchi-h" className="text-lg font-bold">{m.parchiTitle}</h2>
      <p className="text-base">{m.parchiLead}</p>
      {open ? (
        <>
          <RxPhoto lang={lang} value={rxId} onChange={setRxId} />
          <AddressPick lang={lang} addresses={addresses} value={addr} onChange={setAddr} />
          <label className="block text-base">
            {m.note}
            <input className={`mt-1 ${input}`} maxLength={300} placeholder={m.noteHint} value={note} onChange={(e) => setNote(e.target.value)} />
          </label>
          <label className="flex min-h-12 items-center gap-3 text-base">
            <input type="checkbox" className="h-6 w-6 shrink-0" checked={yes} onChange={(e) => setYes(e.target.checked)} />
            {m.consentParchi}
          </label>
          <button type="button" disabled={busy || !rxId || !addr || !yes} onClick={() => void send()} className={buttonClass('primary', 'lg', true)}>{m.send}</button>
          <p className="text-sm text-ink-2">{m.parchiPay}</p>
          {err ? <p role="alert" className="text-base text-danger">{err}</p> : null}
        </>
      ) : (
        <button type="button" onClick={() => (loggedIn ? setOpen(true) : router.push(`/login?next=${encodeURIComponent('/medical?parchi=1')}`))} className={buttonClass('primary', 'md', true)}>{m.parchiOpen}</button>
      )}
    </section>
  );
}
