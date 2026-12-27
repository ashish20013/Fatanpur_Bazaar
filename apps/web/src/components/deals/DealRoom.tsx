'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { AddressView, ChatView, DealView } from '@fb/shared-types';
import { BRAND } from '@/lib/env';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { deals as nsDeals } from '@/lib/i18n/ns/deals';
import { rides as nsRides } from '@/lib/i18n/ns/rides';
import { work as nsWork } from '@/lib/i18n/ns/work';
import { RateService } from '../service/RateService';
import { ChatThread } from '../chat/ChatThread';
import { MapPicker } from '../MapPicker';
import { buttonClass } from '../ui';
import { dealWhen } from './DealList';

type Pt = { lat: number; lng: number };
const LIVE = ['TALK', 'AGREED', 'PAID', 'STARTED'];
const input = 'mt-1 h-12 w-full rounded border border-line-2 bg-card px-3 text-body';
const ist = (iso: string): string => new Date(Date.parse(iso) + 330 * 60_000).toISOString();
const tomorrow = (): string => new Date(Date.now() + 330 * 60_000 + 86_400_000).toISOString().slice(0, 10);
const osm = (p: { lat: string; lng: string }): string => `https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lng}#map=17/${p.lat}/${p.lng}`;

/**
 * v2 P14d (C192) — one booking for later, the same screen for the customer and the rider (the server says which side):
 * what is on the table → yes / another price → pay → code → finish, with their chat underneath.
 */
export function DealRoom({ lang, initial, addresses = [], chatOn, check = false }: { lang: Lang; initial: DealView; addresses?: AddressView[]; chatOn: boolean; check?: boolean }): React.ReactNode {
  const { d, r, w } = pickNs(lang, { d: nsDeals, r: nsRides, w: nsWork });
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [form, setForm] = useState(initial.side === 'CUSTOMER' && initial.status === 'TALK' && initial.offerMine === null);
  const [chat, setChat] = useState<number | null>(null);
  const [sure, setSure] = useState(false);
  const [reason, setReason] = useState('');
  const [otp, setOtp] = useState('');
  const [money, setMoney] = useState<{ wallet: string; online: boolean }>({ wallet: '0.00', online: false });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const path = `/deals/${v.dealNumber}`;

  const load = useCallback(() => void call<DealView>(path).then(setV, () => undefined), [path]);
  useEffect(() => {
    if (check) void call<DealView>(`${path}/check`, { method: 'POST', body: {} }).then(setV, () => undefined);
  }, [check, path]);
  const live = LIVE.includes(v.status);
  const needMoney = v.canPay || (v.side === 'CUSTOMER' && v.extras.some((e) => e.status === 'ASKED'));
  useEffect(() => {
    if (!live) return;
    const i = setInterval(() => document.visibilityState === 'visible' && load(), 8_000);
    return () => clearInterval(i);
  }, [live, load]);
  useEffect(() => {
    if (chatOn) void call<ChatView>(`/chats/deal/${initial.dealNumber}`, { method: 'POST', body: {} }).then((c) => setChat(c.id), () => undefined);
  }, [chatOn, initial.dealNumber]);
  useEffect(() => {
    if (!needMoney) return;
    void Promise.all([call<{ balance: string }>('/users/me/wallet?perPage=1'), call<{ gateway: boolean }>('/payments/methods')]).then(([w, m]) => setMoney({ wallet: w.balance, online: Boolean(m.gateway) }), () => undefined);
  }, [needMoney]);

  async function act(what: string, body: unknown = {}): Promise<boolean> {
    setErr(null);
    setBusy(true);
    try {
      const x = await call<DealView & { session?: { paymentSessionId: string; mode: string } }>(`${path}/${what}`, { method: 'POST', body });
      if (x.session) {
        router.push(`/pay/s?sid=${encodeURIComponent(x.session.paymentSessionId)}&m=${x.session.mode === 'PROD' ? 'p' : 't'}&o=${encodeURIComponent(v.dealNumber)}`);
        return true;
      }
      setV(x);
      return true;
    } catch (e) {
      setErr(errText(e, lang));
      load(); // the other side may have changed it meanwhile
      return false;
    } finally {
      setBusy(false);
    }
  }

  const thread = chat && chatOn ? <ChatThread lang={lang} source={`/chats/${chat}`} /> : null;
  const talkFirst = v.work !== null && v.status === 'TALK'; // a job is explained before a price is written

  return (
    <div className="mx-auto max-w-lg space-y-3 px-4 py-4">
      <p className="text-sm tabular-nums text-ink-3">{v.dealNumber}</p>
      <h2 className="text-xl font-bold">{v.work && v.status === 'STARTED' ? d.workStarted : d.status[v.status]}</h2>
      {v.side === 'CUSTOMER' && v.status === 'DONE' ? <RateService lang={lang} refNo={v.dealNumber} /> : null}
      <section className="space-y-1 rounded border border-line bg-card p-4 text-base">
        {v.vehicle ? (
          <p>
            <b>
              {r.kind[v.vehicle.kind]} · {v.vehicle.model}
            </b>
            {v.vehicle.colour ? ` · ${v.vehicle.colour}` : ''} · {d.seats(v.vehicle.seats)}
          </p>
        ) : v.work ? (
          <p>
            <b>{v.work.title}</b> · {lang === 'hi' ? v.work.typeHi : v.work.typeEn}
            {v.work.qty > 1 ? ` · ${w.qty[v.work.unit]}: ${v.work.qty}` : ''}
          </p>
        ) : null}
        <p className="text-ink-2">{d.with(v.otherName)}</p>
        {v.vehicle?.regNo ? (
          <p>
            {d.regNo}: <b className="tabular-nums">{v.vehicle.regNo}</b>
          </p>
        ) : null}
      </section>

      {talkFirst ? thread : null}

      <section className="space-y-2 rounded border border-line bg-card p-4 text-base" aria-labelledby="deal-offer">
        <h3 id="deal-offer" className="text-lg font-bold">{d.offerTitle}</h3>
        {v.price && v.startsAt ? (
          <>
            <p className="flex items-baseline justify-between gap-2">
              <span>{dealWhen(v.startsAt, lang)}</span>
              <b className="text-2xl tabular-nums">₹{Number(v.price)}</b>
            </p>
            {([['from', v.pickup], ['to', v.drop]] as const).map(([k, p]) =>
              p ? (
                <p key={k}>
                  {v.work ? d.workPlace : d[k]}: {p.label}{' '}
                  <a href={osm(p)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center font-semibold text-em-700">
                    {d.openMap}
                  </a>
                </p>
              ) : null,
            )}
            {v.note ? <p className="text-ink-2">“{v.note}”</p> : null}
            {v.status === 'TALK' && !form ? <p className="font-semibold">{v.offerMine ? d.mineWait : d.theirs}</p> : null}
          </>
        ) : v.status === 'TALK' ? (
          <p className="text-ink-2">{v.work ? (v.side === 'CUSTOMER' ? d.workNoOffer : d.workWaitFirst) : v.side === 'CUSTOMER' ? d.noOffer : d.waitFirst}</p>
        ) : null}
        {v.earning && Number(v.earning) > 0 ? <p className="font-semibold text-em-700">{d.earn(v.earning)}</p> : null}
        {v.canAccept && !form ? (
          <button type="button" disabled={busy} onClick={() => void act('accept', { version: v.offerVersion })} className={buttonClass('primary', 'lg', true)}>
            {d.accept(String(Number(v.price)))}
          </button>
        ) : null}
        {v.canOffer && !form && (v.side === 'CUSTOMER' || v.pickup) ? (
          <button type="button" onClick={() => setForm(true)} className={buttonClass('ghost', 'md', true)}>
            {d.change}
          </button>
        ) : null}
        {v.canOffer && form ? <OfferForm lang={lang} v={v} job={v.work !== null} addresses={addresses} busy={busy} onSend={(b) => void act('offer', b).then((ok) => ok && setForm(false))} /> : null}
      </section>

      {v.status === 'AGREED' ? (
        <section className="space-y-3 rounded border border-em-600 bg-em-50 p-4" aria-live="polite">
          {v.canPay ? (
            <>
              <h3 className="text-lg font-bold">{d.payTitle}</h3>
              <p className="text-base text-ink-2">{v.work ? d.workPayNote : d.payNote}</p>
              {money.online ? (
                <button type="button" disabled={busy} onClick={() => void act('pay', { payMethod: 'ONLINE' })} className={buttonClass('primary', 'lg', true)}>
                  {d.payOnline}
                </button>
              ) : null}
              <button type="button" disabled={busy || Number(money.wallet) < Number(v.price)} onClick={() => void act('pay', { payMethod: 'WALLET' })} className={buttonClass(money.online ? 'secondary' : 'primary', 'lg', true)}>
                {d.payWallet(money.wallet)}
              </button>
            </>
          ) : (
            <p className="text-base font-semibold">{d.payWait}</p>
          )}
        </section>
      ) : null}

      {v.otp ? (
        <section className="rounded border border-em-600 bg-em-50 p-4 text-center">
          <p className="text-base">{v.work ? d.workCode : d.code}</p>
          <p className="mt-1 text-4xl font-bold tabular-nums tracking-[0.3em]">{v.otp}</p>
        </section>
      ) : null}
      {v.extras.length ? (
        <ul className="space-y-2">
          {v.extras.map((e) =>
            e.status === 'ASKED' && v.side === 'CUSTOMER' ? (
              <li key={e.id} className="space-y-2 rounded border border-em-600 bg-em-50 p-4 text-base" aria-live="polite">
                <p className="text-lg font-bold">{d.extraTitle(String(Number(e.amount)))}</p>
                <p>“{e.reason}”</p>
                {money.online ? (
                  <button type="button" disabled={busy} onClick={() => void act(`extra/${e.id}/pay`, { payMethod: 'ONLINE' })} className={buttonClass('primary', 'lg', true)}>
                    {d.payOnline}
                  </button>
                ) : null}
                <button type="button" disabled={busy || Number(money.wallet) < Number(e.amount)} onClick={() => void act(`extra/${e.id}/pay`, { payMethod: 'WALLET' })} className={buttonClass(money.online ? 'secondary' : 'primary', 'lg', true)}>
                  {d.payWallet(money.wallet)}
                </button>
                <button type="button" disabled={busy} onClick={() => void act(`extra/${e.id}/refuse`)} className={buttonClass('ghost', 'md', true)}>
                  {d.extraRefuse}
                </button>
              </li>
            ) : (
              <li key={e.id} className="flex flex-wrap justify-between gap-2 rounded border border-line bg-card p-3 text-base">
                <span>
                  + ₹{Number(e.amount)} · {e.reason}
                </span>
                <b className={e.status === 'PAID' ? 'text-em-700' : ''}>{d.extraStatus[e.status]}</b>
              </li>
            ),
          )}
        </ul>
      ) : null}

      {v.side === 'PROVIDER' && v.status === 'PAID' && v.work ? (
        <button type="button" disabled={busy} onClick={() => void act('start')} className={buttonClass('primary', 'lg', true)}>
          {d.workStart}
        </button>
      ) : null}
      {v.side === 'PROVIDER' && v.status === (v.work ? 'STARTED' : 'PAID') ? (
        <section className="space-y-2 rounded border border-line bg-card p-4">
          <label className="block text-base">
            {d.askCode}
            <input className="mt-1 h-12 w-full rounded border border-line-2 bg-card px-3 text-center text-2xl tabular-nums tracking-[0.3em]" inputMode="numeric" maxLength={4} value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 4))} />
          </label>
          <button type="button" disabled={busy || otp.length !== 4} onClick={() => void act(v.work ? 'finish' : 'start', { otp })} className={buttonClass('primary', 'lg', true)}>
            {v.work ? d.workFinish : d.start}
          </button>
        </section>
      ) : null}
      {v.side === 'PROVIDER' && v.status === 'STARTED' && !v.work ? (
        <button type="button" disabled={busy} onClick={() => void act('finish')} className={buttonClass('primary', 'lg', true)}>
          {d.finish}
        </button>
      ) : null}
      {v.canAskExtra ? <AskExtra lang={lang} busy={busy} onSend={(b) => act('extra', b)} /> : null}

      {Number(v.refunded) > 0 && v.side === 'CUSTOMER' ? <p className="text-base font-semibold text-em-700">{d.refunded(String(Number(v.refunded)))}</p> : null}
      {v.cancelReason ? <p className="text-base text-ink-2">{v.cancelReason}</p> : null}
      {err ? <p role="alert" className="text-base text-danger">{err}</p> : null}

      {talkFirst ? null : thread}

      {v.canCancel ? (
        sure ? (
          <div className="space-y-2 rounded border border-danger p-4 text-base">
            {Number(v.amountPaid) > 0 ? <p>{d.cancelBack}</p> : null}
            <label className="block">
              {d.reason}
              <input className={input} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={255} />
            </label>
            <button type="button" disabled={busy || (v.side === 'PROVIDER' && v.status === 'PAID' && reason.trim().length < 3)} onClick={() => void act('cancel', { reason: reason.trim() || undefined })} className={`${buttonClass('secondary', 'md', true)} text-danger`}>
              {d.cancelSure}
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => setSure(true)} className={buttonClass('ghost', 'md', true)}>
            {d.cancel}
          </button>
        )
      ) : null}
    </div>
  );
}

/** More work on the spot: asked before it is done, never after. */
function AskExtra({ lang, busy, onSend }: { lang: Lang; busy: boolean; onSend: (b: unknown) => Promise<boolean> }): React.ReactNode {
  const { d } = pickNs(lang, { d: nsDeals });
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className={buttonClass('ghost', 'md', true)}>
        {d.extraAsk}
      </button>
    );
  return (
    <section className="space-y-3 rounded border border-line bg-card p-4 text-base">
      <h3 className="text-lg font-bold">{d.extraAsk}</h3>
      <label className="block">
        {d.extraAmount}
        <input inputMode="numeric" className={`${input} tabular-nums`} value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, '').slice(0, 6))} />
      </label>
      <label className="block">
        {d.extraWhy}
        <input className={input} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
      </label>
      <button type="button" disabled={busy || Number(amount) < 10 || reason.trim().length < 3} onClick={() => void onSend({ amount: Number(amount), reason: reason.trim() }).then((ok) => ok && setOpen(false))} className={buttonClass('primary', 'md', true)}>
        {d.extraSend}
      </button>
    </section>
  );
}

/** What an offer needs. `job`: one place instead of two. `fixed`: a listed price — days or pieces are asked, never the price. */
export function OfferForm({ lang, v, job, fixed, addresses, busy, onSend }: { lang: Lang; v: Pick<DealView, 'pickup' | 'drop' | 'startsAt' | 'price' | 'note'>; job: boolean; fixed?: { price: number; qtyLabel: string; one: boolean }; addresses: AddressView[]; busy: boolean; onSend: (b: unknown) => void }): React.ReactNode {
  const { d } = pickNs(lang, { d: nsDeals });
  const home = addresses.find((a) => a.isDefault && a.lat !== null && a.lng !== null) ?? addresses.find((a) => a.lat !== null && a.lng !== null);
  const at = v.startsAt ? ist(v.startsAt) : null;
  const [from, setFrom] = useState<Pt | null>(v.pickup ? { lat: Number(v.pickup.lat), lng: Number(v.pickup.lng) } : home ? { lat: home.lat!, lng: home.lng! } : null);
  const [to, setTo] = useState<Pt | null>(v.drop ? { lat: Number(v.drop.lat), lng: Number(v.drop.lng) } : null);
  const [f, setF] = useState({
    fromName: v.pickup?.label ?? (home ? [home.line1, home.villageNameHi ?? home.villageName].filter(Boolean).join(', ').slice(0, 200) : ''),
    toName: v.drop?.label ?? '',
    date: at?.slice(0, 10) ?? tomorrow(),
    time: at?.slice(11, 16) ?? '08:00',
    price: v.price ? String(Number(v.price)) : '',
    note: v.note ?? '',
  });
  const [qty, setQty] = useState(1);
  const [map, setMap] = useState<'from' | 'to' | null>(null);
  const [err, setErr] = useState(false);
  const set = (k: keyof typeof f, x: string): void => setF((p) => ({ ...p, [k]: x }));
  function send(): void {
    const ok = from && (job || (to && f.toName.trim().length > 1)) && f.fromName.trim().length > 1 && f.date && f.time && (fixed || Number(f.price) >= 10);
    setErr(!ok);
    if (!ok) return;
    onSend({ ...(fixed ? { qty } : { price: Number(f.price) }), date: f.date, time: f.time, pickup: { ...from, label: f.fromName.trim(), villageId: home?.villageId ?? null }, ...(job ? {} : { drop: { ...to, label: f.toName.trim() } }), note: f.note.trim() || undefined });
  }
  return (
    <>
      <form
        className="space-y-3 border-t border-line pt-3"
        onSubmit={(e) => {
          e.preventDefault();
          send();
        }}
      >
        {(job ? (['from'] as const) : (['from', 'to'] as const)).map((k) => (
          <div key={k} className="space-y-1">
            <label className="block">
              <span className="font-semibold">{job ? d.workPlace : d[k]}</span>
              <input className={input} value={k === 'from' ? f.fromName : f.toName} placeholder={job ? d.placeName : k === 'from' ? d.fromName : d.toName} onChange={(e) => set(k === 'from' ? 'fromName' : 'toName', e.target.value)} maxLength={200} />
            </label>
            <button type="button" onClick={() => setMap(k)} className={buttonClass((k === 'from' ? from : to) ? 'ghost' : 'secondary', 'md', true)}>
              {(k === 'from' ? from : to) ? d.picked : d.pick}
            </button>
          </div>
        ))}
        <div className="grid grid-cols-2 gap-3">
          <label className="block">
            {d.day}
            <input type="date" className={input} value={f.date} min={ist(new Date().toISOString()).slice(0, 10)} onChange={(e) => set('date', e.target.value)} />
          </label>
          <label className="block">
            {d.time}
            <input type="time" className={input} value={f.time} onChange={(e) => set('time', e.target.value)} />
          </label>
        </div>
        {fixed ? (
          <div className="flex items-center justify-between gap-3">
            {fixed.one ? <span /> : (
              <label className="flex items-center gap-2">
                {fixed.qtyLabel}
                <select className="h-12 rounded border border-line-2 bg-card px-3 text-body" value={qty} onChange={(e) => setQty(Number(e.target.value))}>
                  {Array.from({ length: 30 }, (_, i) => (
                    <option key={i} value={i + 1}>
                      {i + 1}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <b className="text-xl tabular-nums">{d.total(String(fixed.price * qty))}</b>
          </div>
        ) : (
        <label className="block">
          {d.price}
          <input inputMode="numeric" className={`${input} text-xl font-bold tabular-nums`} value={f.price} onChange={(e) => set('price', e.target.value.replace(/\D/g, '').slice(0, 6))} />
        </label>
        )}
        <label className="block">
          {d.note}
          <input className={input} value={f.note} onChange={(e) => set('note', e.target.value)} maxLength={300} />
        </label>
        {err ? <p role="alert" className="text-danger">{d.missing}</p> : null}
        <button type="submit" disabled={busy} className={buttonClass('primary', 'lg', true)}>
          {fixed ? d.payTitleShort : d.send}
        </button>
      </form>
        <MapPicker
          lang={lang}
          open={map !== null}
          onClose={() => setMap(null)}
          start={(map === 'to' ? (to ?? from) : from) ?? { lat: BRAND.lat, lng: BRAND.lng }}
          onPick={(p) => {
            (map === 'to' ? setTo : setFrom)({ lat: p.lat, lng: p.lng });
            setMap(null);
          }}
        />
    </>
  );
}
