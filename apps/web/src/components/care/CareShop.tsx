'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { sayDay, sayTime, type AddressView, type CareBookingView, type CareHow, type CareServiceCard, type CareSlot, type CareType } from '@fb/shared-types';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { care as nsCare } from '@/lib/i18n/ns/care';
import { AddressPick, RxPhoto, defaultAddress } from '../medical/RxPhoto';
import { rs } from '../medical/bits';
import { buttonClass } from '../ui';
import { CarePic, choice, input, istDay, pill } from './bits';

type Found = { items: CareServiceCard[]; total: number };
type Common = { lang: Lang; addresses: AddressView[]; loggedIn: boolean; myName: string; daysAhead: number };
const KEY = 'fb-care-bag';

/** v2 P14h (C212, C213) — tests of every centre in one list. One booking is one centre; another centre's test asks first. */
export function CareShop({ types, initial, hasCentres, ...c }: Common & { types: CareType[]; initial: Found; hasCentres: boolean }): React.ReactNode {
  const m = pickNs(c.lang, { m: nsCare }).m;
  const [found, setFound] = useState(initial);
  const [q, setQ] = useState('');
  const [asked, setAsked] = useState('');
  const [type, setType] = useState<CareType | null>(null);
  const [bag, setBag] = useState<CareServiceCard[]>([]);
  const [swap, setSwap] = useState<CareServiceCard | null>(null);
  const [step, setStep] = useState<'list' | 'book'>('list');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  // survives the login page; a browser that keeps nothing just starts empty
  useEffect(() => {
    try {
      const b = JSON.parse(sessionStorage.getItem(KEY) ?? '[]') as CareServiceCard[];
      if (Array.isArray(b) && b.length) {
        setBag(b);
        if (new URLSearchParams(location.search).has('bag')) setStep('book');
      }
    } catch {
      /* nothing kept */
    }
  }, []);
  const keep = (b: CareServiceCard[]): void => {
    setBag(b);
    if (!b.length) setStep('list');
    try {
      sessionStorage.setItem(KEY, JSON.stringify(b));
    } catch {
      /* nothing kept */
    }
  };
  async function load(text: string, ty: CareType | null, page = 1): Promise<void> {
    setErr(null);
    setBusy(true);
    try {
      const x = await call<Found>(`/care/services?${new URLSearchParams({ q: text.trim(), page: String(page), ...(ty ? { type: ty } : {}) }).toString()}`);
      setFound(page === 1 ? x : { total: x.total, items: [...found.items, ...x.items.filter((i) => !found.items.some((o) => o.id === i.id))] });
      setAsked(text.trim());
    } catch (e) {
      setErr(errText(e, c.lang));
    } finally {
      setBusy(false);
    }
  }
  const has = (id: number): boolean => bag.some((b) => b.id === id);
  const tap = (s: CareServiceCard): void => {
    if (has(s.id)) return keep(bag.filter((b) => b.id !== s.id));
    if (bag.length && bag[0]!.centre.id !== s.centre.id) return setSwap(s);
    keep([...bag, s]);
  };

  if (step === 'book' && bag.length) return <BookForm {...c} bag={bag} onDrop={(id) => keep(bag.filter((b) => b.id !== id))} onBack={() => setStep('list')} onDone={() => keep([])} />;
  return (
    <section className="space-y-3">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void load(q, type);
        }}
      >
        <input type="search" aria-label={m.search} placeholder={m.search} className={`${input} mt-0`} maxLength={60} value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="submit" disabled={busy} className={buttonClass('primary', 'md')}>{m.find}</button>
      </form>
      {types.length > 1 ? (
        <div className="flex flex-wrap gap-2" role="group" aria-label={m.tests}>
          {[null, ...types].map((x) => (
            <button
              key={x ?? 'all'}
              type="button"
              aria-pressed={type === x}
              onClick={() => {
                setType(x);
                void load(q, x);
              }}
              className={pill(type === x)}
            >
              {x ? m.types[x] : m.all}
            </button>
          ))}
        </div>
      ) : null}
      {err ? <p role="alert" className="text-base text-danger">{err}</p> : null}
      {found.items.length ? (
        <ul className="grid gap-2 sm:grid-cols-2">
          {found.items.map((s) => (
            <li key={s.id} className="space-y-2 rounded border border-line bg-card p-3 text-base">
              <div className="flex gap-3">
                <CarePic type={s.type} />
                <div className="min-w-0 flex-1">
                  <p className="flex justify-between gap-2 text-body"><b>{s.name}</b><b className="tabular-nums">₹{rs(s.price)}</b></p>
                  {s.detail ? <p className="text-sm text-ink-2">{s.detail}</p> : null}
                  <p className="text-sm text-ink-2">{m.reportIn(s.reportHours)}{s.prep ? ` · ${s.prep}` : ''}</p>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <p className="min-w-0 text-sm">
                  <b className="block truncate">{s.centre.name}</b>
                  <span className={s.rxRequired ? 'font-semibold text-au-700' : 'text-em-700'}>{[s.rxRequired ? m.rx : '', s.atHome && s.centre.homeFee !== null ? m.atHome : ''].filter(Boolean).join(' · ')}</span>
                </p>
                {s.centre.isOpen ? (
                  <button type="button" aria-pressed={has(s.id)} aria-label={`${m.add}: ${s.name}`} onClick={() => tap(s)} className={`${buttonClass(has(s.id) ? 'primary' : 'secondary', 'md')} shrink-0`}>{has(s.id) ? `✓ ${m.added}` : m.add}</button>
                ) : (
                  <span className="shrink-0 text-ink-3">{m.shut}</span>
                )}
              </div>
              {swap?.id === s.id ? (
                <div role="alertdialog" aria-label={m.swap(bag[0]?.centre.name ?? '')} className="space-y-2 rounded border border-au-300 bg-au-50 p-3">
                  <p>{m.swap(bag[0]?.centre.name ?? '')}</p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        keep([s]);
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
        <p className="fb-card p-4 text-base">{hasCentres ? m.none : m.noneYet}</p>
      )}
      {found.items.length < found.total ? <button type="button" disabled={busy} onClick={() => void load(asked, type, Math.floor(found.items.length / 24) + 1)} className={buttonClass('ghost', 'md', true)}>{m.more}</button> : null}
      {bag.length ? (
        <div className="sticky z-20 flex items-center justify-between gap-3 rounded border border-em-700 bg-em-50 p-3 shadow" style={{ bottom: 'calc(env(safe-area-inset-bottom) + 10px + var(--fb-strip-h, 0px) + var(--fb-bag-h, 0px))' }}>
          <span className="min-w-0 text-base">
            <b className="tabular-nums">{m.bagLine(bag.length, rs(bag.reduce((a, b) => a + Number(b.price), 0)))}</b>
            <span className="block truncate text-sm text-ink-2">{bag[0]!.centre.name}</span>
          </span>
          <button
            type="button"
            onClick={() => {
              setStep('book');
              window.scrollTo(0, 0);
            }}
            className={buttonClass('primary', 'md')}
          >
            {m.next}
          </button>
        </div>
      ) : null}
    </section>
  );
}

function BookForm({ lang, addresses, loggedIn, myName, daysAhead, bag, onDrop, onBack, onDone }: Common & { bag: CareServiceCard[]; onDrop: (id: number) => void; onBack: () => void; onDone: () => void }): React.ReactNode {
  const m = pickNs(lang, { m: nsCare }).m;
  const router = useRouter();
  const centre = bag[0]!.centre;
  const hows = (['HOME', 'VISIT', 'RIDE'] as const).filter((h) => h === 'VISIT' || (h === 'HOME' ? centre.homeFee !== null && bag.every((b) => b.atHome) : centre.rideFee !== null));
  const [picked, setHow] = useState<CareHow>(hows[0]!);
  const how = hows.includes(picked) ? picked : hows[0]!; // a test that needs the machine was added
  const [day, setDay] = useState(istDay(0));
  const [slots, setSlots] = useState<CareSlot[] | null>(null);
  const [time, setTime] = useState('');
  const [p, setP] = useState({ name: myName, age: '', sex: '' as '' | 'M' | 'F' | 'O' });
  const [addr, setAddr] = useState<number | null>(defaultAddress(addresses));
  const [rxId, setRxId] = useState<number | null>(null);
  const [paper, setPaper] = useState(false);
  const [oath, setOath] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let on = true;
    setSlots(null);
    call<CareSlot[]>(`/care/centres/${centre.id}/slots?date=${day}`).then(
      (x) => {
        if (!on) return;
        setSlots(x);
        setTime((t) => (x.some((s) => s.time === t) ? t : ''));
        // nothing left today: show tomorrow straight away
        if (!x.length && day === istDay(0) && !tick) setDay(istDay(1));
      },
      (e: unknown) => on && (setSlots([]), setErr(errText(e, lang))),
    );
    return () => {
      on = false;
    };
  }, [centre.id, day, tick, lang]);

  const needRx = bag.some((b) => b.rxRequired);
  const usg = bag.some((b) => b.type === 'ULTRASOUND');
  const needAddr = how !== 'VISIT' || paper;
  const fee = how === 'HOME' ? centre.homeFee : how === 'RIDE' ? centre.rideFee : null;
  const goods = bag.reduce((a, b) => a + Number(b.price), 0);
  const total = goods + Number(fee ?? 0) + (paper ? Number(centre.paperFee ?? 0) : 0);
  const ok = time && p.name.trim().length >= 2 && p.age !== '' && Number(p.age) <= 120 && p.sex && (!needAddr || addr) && (!needRx || rxId) && (!usg || oath);
  const say = (r: string | null): string => (Number(r ?? 0) > 0 ? m.extra(rs(r!)) : m.free);

  async function book(): Promise<void> {
    setErr(null);
    setBusy(true);
    try {
      const v = await call<CareBookingView>('/care/bookings', {
        method: 'POST',
        body: { centreId: centre.id, serviceIds: bag.map((b) => b.id), how, date: day, time, patient: { name: p.name.trim(), age: Number(p.age), sex: p.sex }, addressId: needAddr ? addr : undefined, rxId: rxId ?? undefined, wantPaper: paper, note: note.trim() || undefined, noSexTest: usg ? true : undefined },
      });
      onDone();
      router.push(`/mera/jaanch/${v.bookingNo}`);
    } catch (e) {
      setErr(errText(e, lang));
      setTick((n) => n + 1); // somebody may have taken the time
      setBusy(false);
    }
  }
  const row = (label: string, v: number | string): React.ReactNode => <p className="flex justify-between gap-2"><span>{label}</span><span className="tabular-nums">₹{rs(v)}</span></p>;
  return (
    <section className="space-y-4" aria-labelledby="care-book">
      <button type="button" onClick={onBack} className="inline-flex min-h-11 items-center font-semibold text-em-700">← {m.back}</button>
      <div className="fb-card space-y-2 p-4 text-base">
        <h2 id="care-book" className="text-lg font-bold">{m.yours}</h2>
        <p className="text-ink-2">{centre.name}{centre.address ? ` · ${centre.address}` : ''}</p>
        <ul className="divide-y divide-line">
          {bag.map((b) => (
            <li key={b.id} className="flex items-center justify-between gap-2 py-1">
              <span className="min-w-0"><b>{b.name}</b>{b.prep ? <span className="block text-sm text-ink-2">{b.prep}</span> : null}</span>
              <span className="flex shrink-0 items-center gap-2 tabular-nums">₹{rs(b.price)}<button type="button" aria-label={`${m.dropIt}: ${b.name}`} onClick={() => onDrop(b.id)} className="h-11 w-11 text-xl text-ink-3">×</button></span>
            </li>
          ))}
        </ul>
      </div>
      {loggedIn ? (
        <div className="fb-card space-y-5 p-4">
          <fieldset className="space-y-2">
            <legend className="text-base font-semibold">{m.how}</legend>
            {hows.map((h) => (
              <label key={h} className={choice(how === h)}>
                <input type="radio" name="care-how" className="h-5 w-5 shrink-0" checked={how === h} onChange={() => setHow(h)} />
                <span className="flex-1">{m.hows[h]}</span>
                <span className="text-sm font-normal text-ink-2">{say(h === 'HOME' ? centre.homeFee : h === 'RIDE' ? centre.rideFee : null)}</span>
              </label>
            ))}
          </fieldset>
          <fieldset>
            <legend className="text-base font-semibold">{m.day}</legend>
            <div className="mt-2 flex flex-wrap gap-2">
              {Array.from({ length: daysAhead + 1 }, (_, i) => istDay(i)).map((d, i) => (
                <button key={d} type="button" aria-pressed={day === d} onClick={() => setDay(d)} className={pill(day === d)}>{i === 0 ? m.today : i === 1 ? m.tomorrow : sayDay(d, lang)}</button>
              ))}
            </div>
          </fieldset>
          <fieldset aria-busy={slots === null}>
            <legend className="text-base font-semibold">{how === 'VISIT' ? m.time : m.timeHome}</legend>
            {slots === null ? (
              <div className="mt-2 h-11 animate-pulse rounded bg-paper-2" />
            ) : slots.length ? (
              <div className="mt-2 flex flex-wrap gap-2">
                {slots.map((s) => (
                  <button key={s.time} type="button" aria-pressed={time === s.time} onClick={() => setTime(s.time)} className={`${pill(time === s.time)} tabular-nums`}>{sayTime(s.time, lang)}</button>
                ))}
              </div>
            ) : (
              <p className="mt-2 text-base text-ink-2">{m.noTime}</p>
            )}
          </fieldset>
          <fieldset className="space-y-2 text-base">
            <legend className="font-semibold">{m.patient}</legend>
            <label className="block">{m.pName}<input className={input} maxLength={100} value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} /></label>
            <label className="block">{m.pAge}<input className={`${input} tabular-nums`} inputMode="numeric" maxLength={3} value={p.age} onChange={(e) => setP({ ...p, age: e.target.value.replace(/\D/g, '') })} /></label>
            <div className="grid grid-cols-3 gap-2">
              {(['F', 'M', 'O'] as const).map((x) => (
                <button key={x} type="button" aria-pressed={p.sex === x} onClick={() => setP({ ...p, sex: x })} className={`min-h-12 rounded border text-base ${p.sex === x ? 'border-em-700 bg-em-50 font-semibold' : 'border-line-2 bg-card'}`}>{m.sexes[x]}</button>
              ))}
            </div>
          </fieldset>
          {centre.paperFee !== null ? (
            <label className={choice(paper)}>
              <input type="checkbox" className="h-6 w-6 shrink-0" checked={paper} onChange={(e) => setPaper(e.target.checked)} />
              <span className="flex-1">{m.paper}</span>
              <span className="text-sm font-normal text-ink-2">{say(centre.paperFee)}</span>
            </label>
          ) : null}
          {needAddr ? <AddressPick lang={lang} addresses={addresses} value={addr} onChange={setAddr} label={m.addr} /> : null}
          <div>
            <p className="mb-2 text-base">{needRx ? m.rxNeed : m.rxMaybe}</p>
            <RxPhoto lang={lang} value={rxId} onChange={setRxId} path="/care/rx" />
          </div>
          <label className="block text-base">{m.note}<input className={input} maxLength={300} placeholder={m.noteHint} value={note} onChange={(e) => setNote(e.target.value)} /></label>
          {usg ? (
            <label className={choice(oath)}>
              <input type="checkbox" className="h-6 w-6 shrink-0" checked={oath} onChange={(e) => setOath(e.target.checked)} />
              {m.oath}
            </label>
          ) : null}
          <div className="space-y-1 border-t border-line pt-3 text-base">
            {row(m.tests, goods)}
            {Number(fee ?? 0) > 0 ? row(m.trip[how], fee!) : null}
            {paper && Number(centre.paperFee) > 0 ? row(m.paperFee, centre.paperFee!) : null}
            <div className="text-lg font-bold">{row(m.total, total)}</div>
          </div>
          <button type="button" disabled={busy || !ok} onClick={() => void book()} className={buttonClass('primary', 'lg', true)}>{m.bookIt}</button>
          <p className="text-sm text-ink-2">{m.payNote}</p>
        </div>
      ) : (
        <button type="button" onClick={() => router.push(`/login?next=${encodeURIComponent('/jaanch?bag=1')}`)} className={buttonClass('primary', 'lg', true)}>{m.next}</button>
      )}
      {err ? <p role="alert" className="text-base text-danger">{err}</p> : null}
    </section>
  );
}
