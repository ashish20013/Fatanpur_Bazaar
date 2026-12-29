'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { MED_RETURN_REASONS, type ChatView, type MedItemMine, type MedOrderView, type MedReturnKind, type MedReturnReason, type MedStoreMine } from '@fb/shared-types';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { medical as nsMed } from '@/lib/i18n/ns/medical';
import { RateService } from '../service/RateService';
import { ChatThread } from '../chat/ChatThread';
import { bffFile } from '../KycDocs';
import { buttonClass } from '../ui';
import { medTripWords } from '@fb/shared-types/dist/med-trip-words';
import { useLive } from '@/lib/use-live';
import { OpenOrderChat } from '../chat/OpenOrderChat';
import { LiveMap, type Tiles } from '../map/LiveMap';
import { MonthPick, istWhen, mmYyyy, monthOk, rs } from './bits';

type M = (typeof nsMed)['hi'];
const input = 'mt-1 h-12 w-full rounded border border-line-2 bg-card px-3 text-body';
const box = 'space-y-2 rounded border border-line bg-card p-4 text-base';
const LIVE = ['OPEN', 'TAKEN', 'UNPAID', 'PLACED', 'ACCEPTED', 'READY', 'OUT'];

/**
 * v2 P14g (C205–C208) — one medicine order. The customer and the store see the same page from their own side (the server says
 * which): prescription → bill → pay → batch and expiry → code, and returns after it has arrived.
 */
export function MedOrder({ lang, initial, chatOn, check = false, map }: { lang: Lang; initial: MedOrderView; chatOn: boolean; check?: boolean; map?: Tiles }): React.ReactNode {
  const m = pickNs(lang, { m: nsMed }).m as M;
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [chat, setChat] = useState<number | null>(null);
  const [money, setMoney] = useState({ wallet: '0.00', online: false });
  const [sure, setSure] = useState(false);
  const [why, setWhy] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const store = v.side === 'STORE';
  const path = `/med/orders/${v.medNumber}`;
  const deskPath = `/seller${path}`;

  const load = useCallback(() => call<MedOrderView>(path).then(setV, () => undefined), [path]);
  useEffect(() => {
    if (check) void call<MedOrderView>(`${path}/check`, { method: 'POST', body: {} }).then(setV, () => undefined);
  }, [check, path]);
  const live = LIVE.includes(v.status) || v.returnOpen;
  useEffect(() => {
    if (!live) return;
    const i = setInterval(() => document.visibilityState === 'visible' && void load(), 8_000);
    return () => clearInterval(i);
  }, [live, load]);
  useLive(
    {
      'med.update': () => void load(),
      'med.location': (p) => {
        const x = p as { medNumber: string; lat: number; lng: number };
        if (x.medNumber === v.medNumber) setV((o) => (o.trip ? { ...o, trip: { ...o.trip, riderAt: { lat: String(x.lat), lng: String(x.lng), at: new Date().toISOString(), accuracyM: null, stale: false } } } : o));
      },
    },
    () => undefined,
  );
  useEffect(() => {
    if (chatOn && v.chat) void call<ChatView>(`/chats/med/${v.medNumber}`, { method: 'POST', body: {} }).then((c) => setChat(c.id), () => undefined);
  }, [chatOn, v.chat, v.medNumber]);
  const needMoney = !store && v.status === 'UNPAID';
  useEffect(() => {
    if (needMoney) void Promise.all([call<{ balance: string }>('/users/me/wallet?perPage=1'), call<{ gateway: boolean }>('/payments/methods')]).then(([w, x]) => setMoney({ wallet: w.balance, online: Boolean(x.gateway) }), () => undefined);
  }, [needMoney]);

  async function act(p: string, body: unknown = {}, after?: () => void): Promise<boolean> {
    setErr(null);
    setBusy(true);
    try {
      const x = await call<Partial<MedOrderView> & { session?: { paymentSessionId: string; mode: string } }>(p, { method: 'POST', body });
      if (x.session) {
        router.push(`/pay/s?sid=${encodeURIComponent(x.session.paymentSessionId)}&m=${x.session.mode === 'PROD' ? 'p' : 't'}&o=${encodeURIComponent(v.medNumber)}`);
        return true;
      }
      if (after) after();
      else if (x.medNumber) setV(x as MedOrderView);
      else await load();
      return true;
    } catch (e) {
      setErr(errText(e, lang));
      void load(); // the other side may have moved it on meanwhile
      return false;
    } finally {
      setBusy(false);
    }
  }
  const desk = (what: string, body: unknown = {}): Promise<boolean> => act(`${deskPath}/${what}`, body);
  const canCancel = store ? ['PLACED', 'ACCEPTED', 'READY'].includes(v.status) : ['OPEN', 'TAKEN', 'UNPAID', 'PLACED', 'ACCEPTED', 'READY'].includes(v.status);
  const w = medTripWords[lang === 'en' ? 'en' : 'hi'];

  return (
    <div className="mx-auto max-w-lg space-y-3 px-4 py-4">
      <p className="text-sm tabular-nums text-ink-3">
        {v.medNumber} · {istWhen(v.createdAt, lang)}
      </p>
      <h1 className="text-xl font-bold" aria-live="polite">{store ? m.stShop[v.status] : m.st[v.status]}</h1>
      {!store && v.status === 'OPEN' ? <p className="text-base text-ink-2">{m.openHelp}</p> : null}
      {v.cancelReason ? <p className="text-base text-ink-2">{v.cancelReason}</p> : null}
      {Number(v.refunded) > 0 && !store ? <p className="text-base font-semibold text-em-700">{m.refunded(rs(v.refunded))}</p> : null}

      {!store && v.status === 'DELIVERED' ? <RateService lang={lang} refNo={v.medNumber} /> : null}
      {v.rxUrl || v.note ? (
        <section className={box}>
          {v.rxUrl ? (
            <a href={bffFile(v.rxUrl)} className={buttonClass('secondary', 'md', true)}>{m.rxSee}</a>
          ) : null}
          {v.note ? <p>“{v.note}”</p> : null}
          {store && v.village && !v.ship ? <p className="text-ink-2">{v.village}</p> : null}
        </section>
      ) : null}

      {store && v.status === 'OPEN' ? (
        <div className="space-y-2">
          <button type="button" disabled={busy} onClick={() => void desk('take')} className={buttonClass('primary', 'lg', true)}>{m.take}</button>
          <button type="button" disabled={busy} onClick={() => void act(`${deskPath}/pass`, {}, () => router.push('/seller/dawa'))} className={buttonClass('ghost', 'md', true)}>{m.pass}</button>
        </div>
      ) : null}
      {store && v.kind === 'PARCHI' && ['TAKEN', 'UNPAID'].includes(v.status) ? <BillForm lang={lang} v={v} busy={busy} onSend={(lines) => desk('bill', { lines })} onPass={() => void act(`${deskPath}/pass`, {}, () => router.push('/seller/dawa'))} /> : null}

      {v.lines.length && !(store && ['TAKEN', 'UNPAID'].includes(v.status)) ? <Bill lang={lang} v={v} /> : null}

      {needMoney ? (
        <section className="space-y-3 rounded border border-em-600 bg-em-50 p-4" aria-live="polite">
          <h2 className="text-lg font-bold">{m.payTitle}</h2>
          {v.payBy ? <p className="text-base text-ink-2">{m.payBefore(istWhen(v.payBy, lang))}</p> : null}
          {money.online ? <button type="button" disabled={busy} onClick={() => void act(`${path}/pay`, { method: 'ONLINE' })} className={buttonClass('primary', 'lg', true)}>{m.payOnline}</button> : null}
          <button type="button" disabled={busy || Number(money.wallet) < Number(v.total)} onClick={() => void act(`${path}/pay`, { method: 'WALLET' })} className={buttonClass(money.online ? 'secondary' : 'primary', 'lg', true)}>{m.payWallet(rs(money.wallet))}</button>
        </section>
      ) : null}
      {v.otp ? (
        <section className="rounded border border-em-600 bg-em-50 p-4 text-center">
          <p className="text-base">{v.byRider ? w.codeRider : m.code}</p>
          <p className="mt-1 text-4xl font-bold tabular-nums tracking-[0.3em]">{v.otp}</p>
        </section>
      ) : null}

      {v.trip ? <TripCard lang={lang} v={v} map={map} chatOn={chatOn} /> : null}

      {store && v.ship && !v.byRider ? (
        <section className={box}>
          <p><b>{v.ship.name}</b></p>
          <p>{[v.ship.line1, v.ship.landmark, v.ship.village].filter(Boolean).join(', ')}</p>
          {v.ship.lat ? <a className="inline-flex min-h-11 items-center font-semibold text-em-700" href={`https://www.openstreetmap.org/?mlat=${v.ship.lat}&mlon=${v.ship.lng}#map=18/${v.ship.lat}/${v.ship.lng}`} target="_blank" rel="noopener noreferrer">{m.map}</a> : null}
        </section>
      ) : null}
      {store && v.status === 'PLACED' ? <Accept m={m} rx={Boolean(v.rxUrl)} busy={busy} onYes={(rxSeen) => void desk('accept', { rxSeen })} /> : null}
      {store && v.status === 'ACCEPTED' ? <PackForm m={m} lines={v.lines} busy={busy} label={v.byRider ? w.ready : m.sendOut} oath onSend={(lines) => void desk('out', { lines, consent: true })} /> : null}
      {store && v.status === 'OUT' && !v.byRider ? <Deliver m={m} busy={busy} onSend={(otp) => void desk('deliver', { otp })} /> : null}

      {err ? <p role="alert" className="text-base text-danger">{err}</p> : null}
      <Returns lang={lang} v={v} busy={busy} act={act} path={path} />

      {chat && v.chat && chatOn ? (
        <section aria-label={m.chat}>
          <ChatThread lang={lang} source={`/chats/${chat}`} />
        </section>
      ) : null}

      {canCancel ? (
        sure ? (
          <div className="space-y-2 rounded border border-danger p-4 text-base">
            {Number(v.amountPaid) > 0 && !store ? <p>{m.cancelBack}</p> : null}
            <label className="block">
              {m.cancelWhy}
              <input className={input} maxLength={255} value={why} onChange={(e) => setWhy(e.target.value)} />
            </label>
            <button type="button" disabled={busy || why.trim().length < 3} onClick={() => void act(`${path}/cancel`, { reason: why.trim() }).then((ok) => ok && setSure(false))} className={`${buttonClass('ghost', 'md', true)} text-danger`}>{store ? m.refuse : m.cancelYes}</button>
            <button type="button" onClick={() => setSure(false)} className={buttonClass('ghost', 'md', true)}>{m.close}</button>
          </div>
        ) : (
          <button type="button" onClick={() => setSure(true)} className={buttonClass('ghost', 'md', true)}>{store ? m.refuse : m.cancel}</button>
        )
      ) : null}
    </div>
  );
}

/** C245 — who fetches or brings it, and where he is right now. */
function TripCard({ lang, v, map, chatOn }: { lang: Lang; v: MedOrderView; map?: Tiles; chatOn: boolean }): React.ReactNode {
  const w = medTripWords[lang === 'en' ? 'en' : 'hi'];
  const t = v.trip!;
  const name = t.riderName ?? w.rider;
  const back = t.kind !== 'DELIVER';
  if (t.status === 'SEARCHING') return <p role="status" className={box}>{t.escalated ? w.slow : w.looking}</p>;
  const gone = t.status === 'PICKED';
  const text = v.side === 'STORE' ? (gone ? w.shopGone(name) : back && t.kind === 'RETURN' ? w.fetching(name) : w.shopWait(name)) : back ? (gone && t.kind === 'RETURN' ? w.carrying(name) : w.fetching(name)) : gone ? w.onWay(name) : w.coming(name);
  const at = t.riderAt;
  return (
    <section className={box} aria-live="polite">
      <p className="font-semibold">{text}</p>
      {at ? (
        <>
          <p className={at.stale ? 'font-semibold text-ink-3' : 'text-em-700'}>{at.stale ? w.old : `● ${w.live}`}</p>
          <LiveMap lang={lang} map={map} label={w.where} height={260} markers={[...(v.ship?.lat && v.ship.lng ? [{ lat: v.ship.lat, lng: v.ship.lng, kind: 'pin' as const, label: w.home }] : []), { lat: at.lat, lng: at.lng, kind: 'rider', label: name, stale: at.stale }]} trip={v.side === 'CUSTOMER' ? { kind: 'MED', no: v.medNumber, leg: t.status } : undefined} />
        </>
      ) : null}
      {v.side === 'CUSTOMER' && chatOn ? <OpenOrderChat lang={lang} orderNumber={v.medNumber} endpoint={`/chats/med-rider/${v.medNumber}`} base="/mera/chats" label={w.talkRider} /> : null}
    </section>
  );
}

/** The bill: which store, which licence, and batch + expiry once the medicine has left. */
export function Bill({ lang, v }: { lang: Lang; v: MedOrderView }): React.ReactNode {
  const m = pickNs(lang, { m: nsMed }).m as M;
  return (
    <section className={box} aria-labelledby="med-bill">
      <h2 id="med-bill" className="text-lg font-bold">{m.billTitle}</h2>
      {v.store ? (
        <p>
          <b>{v.store.name}</b>
          {v.store.address ? <span className="block text-sm text-ink-2">{v.store.address}</span> : null}
          <span className="block text-sm text-ink-2">{m.licence} {v.store.licenceNo}</span>
        </p>
      ) : null}
      <ul className="divide-y divide-line">
        {v.lines.map((l) => (
          <li key={l.id} className="py-2">
            <span className="flex justify-between gap-2"><b>{l.name}</b><b className="tabular-nums">₹{rs(l.lineTotal)}</b></span>
            <span className="block text-sm text-ink-2">{[l.company, l.pack, `${l.quantity} × ₹${rs(l.price)}`].filter(Boolean).join(' · ')}</span>
            {l.batchNo && l.expiry ? <span className="block text-sm tabular-nums">{m.batch} {l.batchNo} · {m.exp(mmYyyy(l.expiry))}</span> : null}
          </li>
        ))}
      </ul>
      <p className="flex justify-between"><span>{m.fee}</span><span className="tabular-nums">₹{rs(v.deliveryFee)}</span></p>
      <p className="flex justify-between text-lg font-bold"><span>{m.total}</span><span className="tabular-nums">₹{rs(v.total ?? 0)}</span></p>
      {v.earning && v.side === 'STORE' ? <p className="font-semibold text-em-700">{m.earn(rs(v.earning))}</p> : null}
      {['OUT', 'DELIVERED'].includes(v.status) && v.side === 'CUSTOMER' ? <a href={`/mera/dawa/${v.medNumber}/bill`} className="inline-flex min-h-11 items-center font-semibold text-em-700">{m.billPrint}</a> : null}
    </section>
  );
}

function Accept({ m, rx, busy, onYes }: { m: M; rx: boolean; busy: boolean; onYes: (rxSeen: boolean) => void }): React.ReactNode {
  const [seen, setSeen] = useState(false);
  return (
    <section className={box}>
      {rx ? (
        <label className="flex min-h-12 items-center gap-3">
          <input type="checkbox" className="h-6 w-6 shrink-0" checked={seen} onChange={(e) => setSeen(e.target.checked)} />
          {m.rxSeen}
        </label>
      ) : null}
      <button type="button" disabled={busy || (rx && !seen)} onClick={() => onYes(seen)} className={buttonClass('primary', 'lg', true)}>{m.accept}</button>
    </section>
  );
}

type Stamp = { batchNo: string; expiry: string };
function PackForm({ m, lines, busy, label, oath = false, onSend }: { m: M; lines: { id: number; name: string; quantity: number }[]; busy: boolean; label: string; oath?: boolean; onSend: (x: ({ id: number } & Stamp)[]) => void }): React.ReactNode {
  const [f, setF] = useState<Record<number, Stamp>>({});
  const [yes, setYes] = useState(!oath);
  const at = (id: number): Stamp => f[id] ?? { batchNo: '', expiry: '' };
  const ok = yes && lines.every((l) => at(l.id).batchNo.trim().length >= 2 && monthOk(at(l.id).expiry));
  return (
    <section className={box}>
      <h2 className="text-lg font-bold">{m.packTitle}</h2>
      {lines.map((l) => (
        <div key={l.id} className="space-y-2 border-t border-line pt-2">
          <p><b>{l.name}</b> × {l.quantity}</p>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block">
              {m.batchNo}
              <input className={`${input} uppercase`} maxLength={40} value={at(l.id).batchNo} onChange={(e) => setF({ ...f, [l.id]: { ...at(l.id), batchNo: e.target.value } })} />
            </label>
            <MonthPick label={m.expMonth} value={at(l.id).expiry} onChange={(expiry) => setF({ ...f, [l.id]: { ...at(l.id), expiry } })} />
          </div>
        </div>
      ))}
      {oath ? (
        <label className="flex min-h-12 items-center gap-3">
          <input type="checkbox" className="h-6 w-6 shrink-0" checked={yes} onChange={(e) => setYes(e.target.checked)} />
          {m.packOath}
        </label>
      ) : null}
      <button type="button" disabled={busy || !ok} onClick={() => onSend(lines.map((l) => ({ id: l.id, batchNo: at(l.id).batchNo.trim(), expiry: at(l.id).expiry })))} className={buttonClass('primary', 'lg', true)}>{label}</button>
    </section>
  );
}

function Deliver({ m, busy, onSend }: { m: M; busy: boolean; onSend: (otp: string) => void }): React.ReactNode {
  const [otp, setOtp] = useState('');
  return (
    <section className={box}>
      <label className="block">
        {m.deliverTitle}
        <input className={`${input} text-center text-2xl tabular-nums tracking-[0.3em]`} inputMode="numeric" maxLength={4} value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))} />
      </label>
      <button type="button" disabled={busy || otp.length !== 4} onClick={() => onSend(otp)} className={buttonClass('primary', 'lg', true)}>{m.deliver}</button>
    </section>
  );
}

type Line = { itemId?: number; name: string; company: string; pack: string; quantity: string; price: string };
const blank: Line = { name: '', company: '', pack: '', quantity: '1', price: '' };
function BillForm({ lang, v, busy, onSend, onPass }: { lang: Lang; v: MedOrderView; busy: boolean; onSend: (lines: unknown[]) => Promise<boolean>; onPass: () => void }): React.ReactNode {
  const m = pickNs(lang, { m: nsMed }).m as M;
  const sent = v.status === 'UNPAID';
  const [open, setOpen] = useState(!sent);
  const [mine, setMine] = useState<MedItemMine[]>([]);
  const [rows, setRows] = useState<Line[]>(v.lines.length ? v.lines.map((l) => ({ name: l.name, company: l.company ?? '', pack: l.pack, quantity: String(l.quantity), price: rs(l.price) })) : [blank]);
  useEffect(() => {
    void call<MedStoreMine>('/seller/med/store').then((s) => setMine(s.items.filter((i) => i.isOn && i.status !== 'REJECTED')), () => undefined);
  }, []);
  const set = (n: number, x: Partial<Line>): void => setRows(rows.map((r, i) => (i === n ? { ...r, ...x } : r)));
  const ok = rows.every((r) => r.name.trim().length >= 2 && r.pack.trim() && Number(r.quantity) >= 1 && Number(r.price) >= 1);
  const total = rows.reduce((a, r) => a + Number(r.quantity) * Number(r.price || 0), 0);
  if (!open)
    return (
      <>
        <p role="status" className="rounded border border-em-600 bg-em-50 p-4 text-base">{m.billSent}</p>
        <Bill lang={lang} v={v} />
        <button type="button" onClick={() => setOpen(true)} className={buttonClass('ghost', 'md', true)}>{m.billFix}</button>
      </>
    );
  return (
    <section className={box}>
      <h2 className="text-lg font-bold">{m.makeBill}</h2>
      {rows.map((r, n) => (
        <div key={n} className="space-y-2 border-t border-line pt-3">
          {mine.length ? (
            <select
              aria-label={m.fromMine}
              className={input}
              value={r.itemId ?? ''}
              onChange={(e) => {
                const i = mine.find((x) => x.id === Number(e.target.value));
                if (i) set(n, { itemId: i.id, name: i.name, company: i.company, pack: i.pack, price: rs(i.price) });
              }}
            >
              <option value="">{m.fromMine}</option>
              {mine.map((i) => (
                <option key={i.id} value={i.id}>{i.name} · {i.pack}</option>
              ))}
            </select>
          ) : null}
          <label className="block">{m.medName}<input className={input} maxLength={120} value={r.name} onChange={(e) => set(n, { name: e.target.value, itemId: undefined })} /></label>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">{m.company}<input className={input} maxLength={100} value={r.company} onChange={(e) => set(n, { company: e.target.value })} /></label>
            <label className="block">{m.pack}<input className={input} maxLength={60} value={r.pack} onChange={(e) => set(n, { pack: e.target.value })} /></label>
            <label className="block">{m.qty}<input className={`${input} tabular-nums`} inputMode="numeric" value={r.quantity} onChange={(e) => set(n, { quantity: e.target.value.replace(/\D/g, '').slice(0, 3) })} /></label>
            <label className="block">{m.price}<input className={`${input} tabular-nums`} inputMode="decimal" value={r.price} onChange={(e) => set(n, { price: money(e.target.value) })} /></label>
          </div>
          {rows.length > 1 ? <button type="button" onClick={() => setRows(rows.filter((_, i) => i !== n))} className={`${buttonClass('ghost', 'sm')} text-danger`}>{m.dropLine}</button> : null}
        </div>
      ))}
      {rows.length < 30 ? <button type="button" onClick={() => setRows([...rows, blank])} className={buttonClass('ghost', 'md', true)}>+ {m.addLine}</button> : null}
      <button
        type="button"
        disabled={busy || !ok}
        onClick={() => void onSend(rows.map((r) => ({ itemId: r.itemId, name: r.name.trim(), company: r.company.trim() || undefined, pack: r.pack.trim(), quantity: Number(r.quantity), price: Number(r.price) }))).then((done) => done && setOpen(false))}
        className={buttonClass('primary', 'lg', true)}
      >
        {m.sendBill(rs(total))}
      </button>
      <button type="button" disabled={busy} onClick={onPass} className={buttonClass('ghost', 'md', true)}>{m.passAfter}</button>
    </section>
  );
}
/** digits with at most two after the point */
export const money = (s: string): string => (/^\d{0,6}(\.\d{0,2})?/.exec(s.replace(/[^\d.]/g, '')) ?? [''])[0];

function Returns({ lang, v, busy, act, path }: { lang: Lang; v: MedOrderView; busy: boolean; path: string; act: (p: string, body?: unknown, after?: () => void) => Promise<boolean> }): React.ReactNode {
  const m = pickNs(lang, { m: nsMed }).m as M;
  const [no, setNo] = useState('');
  const store = v.side === 'STORE';
  return (
    <>
      {v.returns.map((r) => (
        <section key={r.id} className={box}>
          <p className="flex flex-wrap justify-between gap-2"><b>{m.retKind[r.kind]}</b><span className="font-semibold">{m.retSt[r.status]}</span></p>
          <p>{r.lines.map((l) => `${l.name} × ${l.quantity}`).join(', ')}</p>
          <p className="text-ink-2">{m.retReason[r.reason]}{r.note ? ` · ${r.note}` : ''}</p>
          {Number(r.fee) > 0 ? <p className="text-ink-2">{m.fee}: ₹{rs(r.fee)}</p> : null}
          {r.decideNote ? <p className="text-ink-2">{r.decideNote}</p> : null}
          {store && r.status === 'ASKED' ? (
            <div className="space-y-2">
              <button type="button" disabled={busy} onClick={() => void act(`/seller/med/returns/${r.id}/decide`, { ok: true })} className={buttonClass('primary', 'md', true)}>{m.retYes}</button>
              <label className="block">{m.retNoWhy}<input className={input} maxLength={255} value={no} onChange={(e) => setNo(e.target.value)} /></label>
              <button type="button" disabled={busy || no.trim().length < 3} onClick={() => void act(`/seller/med/returns/${r.id}/decide`, { ok: false, note: no.trim() })} className={buttonClass('ghost', 'md', true)}>{m.retNo}</button>
            </div>
          ) : null}
          {store && r.status === 'ACCEPTED' ? (
            r.kind === 'RETURN' ? (
              <button type="button" disabled={busy} onClick={() => void act(`/seller/med/returns/${r.id}/done`, {})} className={buttonClass('primary', 'md', true)}>{m.retGot}</button>
            ) : (
              <PackForm m={m} lines={r.lines} busy={busy} label={m.retGave} onSend={(lines) => void act(`/seller/med/returns/${r.id}/done`, { lines })} />
            )
          ) : null}
        </section>
      ))}
      {v.returnBy ? <AskReturn lang={lang} v={v} busy={busy} onSend={(b) => act(`${path}/return`, b)} /> : null}
    </>
  );
}

function AskReturn({ lang, v, busy, onSend }: { lang: Lang; v: MedOrderView; busy: boolean; onSend: (b: unknown) => Promise<boolean> }): React.ReactNode {
  const m = pickNs(lang, { m: nsMed }).m as M;
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<MedReturnKind>('RETURN');
  const [reason, setReason] = useState<MedReturnReason | null>(null);
  const [n, setN] = useState<Record<number, number>>({});
  const [note, setNote] = useState('');
  const items = Object.entries(n).filter(([, q]) => q > 0).map(([id, quantity]) => ({ id: Number(id), quantity }));
  const fee = Number(v.returnFee) > 0;
  const pill = (on: boolean): string => `flex min-h-12 items-center gap-2 rounded border px-3 ${on ? 'border-em-700 bg-em-50 font-semibold' : 'border-line-2'}`;
  return (
    <section className={box}>
      <h2 className="text-lg font-bold">{m.retTitle}</h2>
      <p className="text-ink-2">{m.retLead(istWhen(v.returnBy!, lang))}</p>
      {open ? (
        <>
          <div className="grid grid-cols-2 gap-2">
            {(['RETURN', 'REPLACE'] as const).map((k) => (
              <label key={k} className={pill(kind === k)}><input type="radio" name="rk" className="h-5 w-5" checked={kind === k} onChange={() => setKind(k)} />{m.retKind[k]}</label>
            ))}
          </div>
          <p className="font-semibold">{m.retWhat}</p>
          {v.lines.map((l) => (
            <label key={l.id} className="flex items-center justify-between gap-3">
              <span>{l.name}</span>
              <select className="h-12 w-20 rounded border border-line-2 bg-card px-2 text-body tabular-nums" value={n[l.id] ?? 0} onChange={(e) => setN({ ...n, [l.id]: Number(e.target.value) })}>
                {Array.from({ length: l.quantity + 1 }, (_, i) => (
                  <option key={i}>{i}</option>
                ))}
              </select>
            </label>
          ))}
          <fieldset className="space-y-2">
            <legend className="font-semibold">{m.retWhy}</legend>
            {MED_RETURN_REASONS.map((r) => (
              <label key={r} className={pill(reason === r)}><input type="radio" name="rr" className="h-5 w-5" checked={reason === r} onChange={() => setReason(r)} />{m.retReason[r]}</label>
            ))}
          </fieldset>
          <label className="block">{m.note}<input className={input} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <p className={fee ? 'rounded bg-au-50 p-3 font-semibold' : 'text-em-700'}>{fee ? `${m.retFee(rs(v.returnFee))} ${kind === 'REPLACE' ? m.retFeeWallet : m.retFeeCut}` : m.retFree}</p>
          <button type="button" disabled={busy || !reason || !items.length} onClick={() => void onSend({ kind, reason, items, note: note.trim() || undefined }).then((ok) => ok && setOpen(false))} className={buttonClass('primary', 'lg', true)}>{m.retSend}</button>
        </>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className={buttonClass('secondary', 'md', true)}>{m.retOpen}</button>
      )}
    </section>
  );
}
