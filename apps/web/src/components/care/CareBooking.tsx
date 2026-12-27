'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { sayWhen, type CareBookingView, type ChatView } from '@fb/shared-types';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { care as nsCare, careWords } from '@/lib/i18n/ns/care';
import { RateService } from '../service/RateService';
import { upload } from '../admin/admin-client';
import { ChatThread } from '../chat/ChatThread';
import { bffFile } from '../KycDocs';
import { istWhen, rs } from '../medical/bits';
import { buttonClass } from '../ui';
import { input } from './bits';

const box = 'space-y-2 rounded border border-line bg-card p-4 text-base';
const go = 'space-y-3 rounded border border-em-600 bg-em-50 p-4';
const osm = (lat: string, lng: string | null): string => `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=18/${lat}/${lng}`;

/** v2 P14h (C213–C216) — one test booking, the same page for the customer and the centre (the server says which side he is on). */
export function CareBooking({ lang, initial, chatOn, check = false }: { lang: Lang; initial: CareBookingView; chatOn: boolean; check?: boolean }): React.ReactNode {
  const m = careWords(pickNs(lang, { m: nsCare }).m, initial.kind === 'HOSPITAL');
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [chat, setChat] = useState<number | null>(null);
  const [money, setMoney] = useState({ wallet: '0.00', online: false });
  const [sure, setSure] = useState(false);
  const [why, setWhy] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const desk = v.side === 'CENTRE';
  const path = `/care/bookings/${v.bookingNo}`;

  const load = useCallback(() => call<CareBookingView>(path).then(setV, () => undefined), [path]);
  useEffect(() => {
    if (check) void call<CareBookingView>(`${path}/check`, { method: 'POST', body: {} }).then(setV, () => undefined);
  }, [check, path]);
  const live = !['REPORTED', 'CANCELLED'].includes(v.status);
  useEffect(() => {
    if (!live) return;
    const i = setInterval(() => document.visibilityState === 'visible' && void load(), 10_000);
    return () => clearInterval(i);
  }, [live, load]);
  useEffect(() => {
    if (chatOn && v.chat) void call<ChatView>(`/chats/care/${v.bookingNo}`, { method: 'POST', body: {} }).then((c) => setChat(c.id), () => undefined);
  }, [chatOn, v.chat, v.bookingNo]);
  const needMoney = !desk && v.status === 'UNPAID';
  useEffect(() => {
    if (needMoney) void Promise.all([call<{ balance: string }>('/users/me/wallet?perPage=1'), call<{ gateway: boolean }>('/payments/methods')]).then(([w, x]) => setMoney({ wallet: w.balance, online: Boolean(x.gateway) }), () => undefined);
  }, [needMoney]);

  async function run(fn: () => Promise<CareBookingView & { session?: { paymentSessionId: string; mode: string } }>): Promise<boolean> {
    setErr(null);
    setBusy(true);
    try {
      const x = await fn();
      if (x.session) router.push(`/pay/s?sid=${encodeURIComponent(x.session.paymentSessionId)}&m=${x.session.mode === 'PROD' ? 'p' : 't'}&o=${encodeURIComponent(v.bookingNo)}`);
      else setV(x);
      return true;
    } catch (e) {
      setErr(errText(e, lang));
      void load(); // the other side may have moved it on meanwhile
      return false;
    } finally {
      setBusy(false);
    }
  }
  const post = (p: string, body: unknown = {}): Promise<boolean> => run(() => call(p, { method: 'POST', body }));
  const step = (what: string, body: unknown = {}): Promise<boolean> => post(`/seller${path}/${what}`, body);
  const file = (f: File): void => {
    if (!['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(f.type) || f.size > 5 * 1024 * 1024) return setErr(m.repTypes);
    const fd = new FormData();
    fd.append('file', f);
    void run(() => upload<CareBookingView>(`/seller${path}/report`, fd));
  };
  const row = (label: string, x: string): React.ReactNode => <p className="flex justify-between gap-2"><span>{label}</span><span className="tabular-nums">₹{rs(x)}</span></p>;
  const preps = [...new Set(v.lines.map((l) => l.prep).filter(Boolean))];

  return (
    <div className="mx-auto max-w-lg space-y-3 px-4 py-4">
      <p className="text-sm tabular-nums text-ink-3">{v.bookingNo}</p>
      <h1 className="text-xl font-bold" aria-live="polite">{(desk ? m.stDesk : m.st)[v.status]}</h1>
      {v.cancelReason ? <p className="text-base text-ink-2">{v.cancelReason}</p> : null}
      {Number(v.refunded) > 0 && !desk ? <p className="text-base font-semibold text-em-700">{m.refunded(rs(v.refunded))}</p> : null}

      {!desk && (v.status === 'REPORTED' || (v.status === 'DONE' && !v.needsReport)) ? <RateService lang={lang} refNo={v.bookingNo} /> : null}
      {v.reports.length || v.status === 'DONE' || (desk && v.status === 'REPORTED') ? (
        <section className={v.reports.length ? go : box} aria-labelledby="care-rep">
          <h2 id="care-rep" className="text-lg font-bold">{m.reports}</h2>
          {v.reports.map((r, i) => (
            <a key={r.id} href={bffFile(r.url)} className={buttonClass(desk ? 'secondary' : 'primary', 'md', true)}>{m.openFile(i + 1)}{r.pdf ? ' (PDF)' : ''}</a>
          ))}
          {v.status === 'DONE' && v.reportBy ? <p className="text-base text-ink-2">{m.reportBy(istWhen(v.reportBy, lang))}</p> : null}
          {!desk && v.reports.length ? <p className="text-sm text-ink-2">{m.showDoctor}</p> : null}
          {v.wantPaper && v.status !== 'CANCELLED' ? <p className="text-base">{v.paperGiven ? m.paperDone : m.paperWait}</p> : null}
          {desk ? (
            <div className="space-y-2">
              <p className="text-base font-semibold">{m.repTitle}</p>
              <p className="text-sm text-ink-2">{m.repHelp}</p>
              <label className={`${buttonClass('secondary', 'md', true)} cursor-pointer`}>
                {busy ? '…' : m.repAdd}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  className="sr-only"
                  disabled={busy}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) file(f);
                  }}
                />
              </label>
              <p className="text-sm text-ink-3">{m.repTypes}</p>
              {v.status === 'DONE' ? <button type="button" disabled={busy || !v.reports.length} onClick={() => void step('reported')} className={buttonClass('primary', 'lg', true)}>{m.repSend}</button> : null}
              {v.status === 'REPORTED' && v.wantPaper && !v.paperGiven ? <button type="button" disabled={busy} onClick={() => void step('paper')} className={buttonClass('primary', 'lg', true)}>{m.paperGive}</button> : null}
            </div>
          ) : null}
        </section>
      ) : null}

      {!desk && v.how === 'AMBULANCE' && ['UNPAID', 'BOOKED', 'ACCEPTED'].includes(v.status) ? <p className="rounded border border-danger p-3 text-base font-semibold">{m.sos}</p> : null}
      {v.code ? (
        <section className="rounded border border-em-600 bg-em-50 p-4 text-center">
          <p className="text-base">{m.code}</p>
          <p className="mt-1 text-4xl font-bold tabular-nums tracking-[0.3em]">{v.code}</p>
        </section>
      ) : null}
      {needMoney ? (
        <section className={go} aria-live="polite">
          <h2 className="text-lg font-bold">{m.payTitle} · ₹{rs(v.total)}</h2>
          {v.payBy ? <p className="text-base text-ink-2">{m.payBefore(istWhen(v.payBy, lang))}</p> : null}
          {money.online ? <button type="button" disabled={busy} onClick={() => void post(`${path}/pay`, { method: 'ONLINE' })} className={buttonClass('primary', 'lg', true)}>{m.payOnline}</button> : null}
          <button type="button" disabled={busy || Number(money.wallet) < Number(v.total)} onClick={() => void post(`${path}/pay`, { method: 'WALLET' })} className={buttonClass(money.online ? 'secondary' : 'primary', 'lg', true)}>{m.payWallet(rs(money.wallet))}</button>
        </section>
      ) : null}

      <section className={box}>
        <h2 className="text-lg font-bold">{v.now ? `🚑 ${m.nowTag} · ` : ''}{sayWhen(v.date, v.time, lang)}</h2>
        <p>{(desk ? m.howsDesk : m.hows)[v.how]}</p>
        <p><b>{v.patient.name}</b> · {v.patient.age} · {m.sexes[v.patient.sex]}</p>
        {!desk && preps.length && ['UNPAID', 'BOOKED', 'ACCEPTED', 'COMING'].includes(v.status) ? <p className="rounded bg-au-50 p-2"><b>{m.prep}:</b> {preps.join(', ')}</p> : null}
        {v.note ? <p className="text-ink-2">“{v.note}”</p> : null}
        {v.rxUrl ? <a href={bffFile(v.rxUrl)} className="inline-flex min-h-11 items-center font-semibold text-em-700">{m.rxSee}</a> : null}
      </section>
      {desk && v.ship ? (
        <section className={box}>
          <p><b>{v.ship.name}</b></p>
          <p>{[v.ship.line1, v.ship.landmark, v.ship.village].filter(Boolean).join(', ')}</p>
          {v.ship.lat ? <a className="inline-flex min-h-11 items-center font-semibold text-em-700" href={osm(v.ship.lat, v.ship.lng)} target="_blank" rel="noopener noreferrer">{m.map}</a> : null}
        </section>
      ) : null}

      {desk && v.status === 'BOOKED' && !v.now ? <button type="button" disabled={busy} onClick={() => void step('accept')} className={buttonClass('primary', 'lg', true)}>{m.accept}</button> : null}
      {desk && (v.status === 'ACCEPTED' || (v.now && v.status === 'BOOKED')) && v.how !== 'VISIT' ? <button type="button" disabled={busy} onClick={() => void step('go')} className={buttonClass('primary', 'lg', true)}>{v.how === 'HOME' ? m.goHome : m.goRide}</button> : null}
      {desk && (v.status === 'COMING' || (v.status === 'ACCEPTED' && v.how === 'VISIT')) ? (
        <section className={box}>
          <label className="block">{m.doneTitle}<input className={`${input} text-center text-2xl tabular-nums tracking-[0.3em]`} inputMode="numeric" maxLength={4} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} /></label>
          <button type="button" disabled={busy || code.length !== 4} onClick={() => void step('done', { code })} className={buttonClass('primary', 'lg', true)}>{m.doneIt}</button>
        </section>
      ) : null}
      {err ? <p role="alert" className="text-base text-danger">{err}</p> : null}

      <section className={box}>
        {desk ? null : (
          <p>
            <b>{v.centre.name}</b>
            {v.centre.address ? <span className="block text-sm text-ink-2">{v.centre.address}</span> : null}
            <span className="block text-sm text-ink-2">{m.regNo} {v.centre.regNo} · {v.centre.doctor}</span>
            {v.centre.lat && v.how === 'VISIT' ? <a className="inline-flex min-h-11 items-center font-semibold text-em-700" href={osm(v.centre.lat, v.centre.lng)} target="_blank" rel="noopener noreferrer">{m.map}</a> : null}
          </p>
        )}
        {v.lines.map((l) => <div key={l.id}>{row(l.quantity > 1 ? `${l.name} × ${m.dayN(l.quantity)}` : l.name, String(Number(l.price) * l.quantity))}</div>)}
        {Number(v.tripFee) > 0 ? row(m.trip[v.how], v.tripFee) : null}
        {Number(v.paperFee) > 0 ? row(m.paperFee, v.paperFee) : null}
        <div className="text-lg font-bold">{row(m.total, v.total)}</div>
        {desk && v.earning && v.status !== 'CANCELLED' ? <p className="font-semibold text-em-700">{m.earn(rs(v.earning))}</p> : null}
      </section>

      {chat && v.chat && chatOn ? (
        <section aria-label={m.chat}>
          <ChatThread lang={lang} source={`/chats/${chat}`} />
        </section>
      ) : null}

      {v.canCancel ? (
        sure ? (
          <div className="space-y-2 rounded border border-danger p-4 text-base">
            {Number(v.amountPaid) > 0 && !desk ? <p>{m.cancelBack}</p> : null}
            <label className="block">{m.cancelWhy}<input className={input} maxLength={255} value={why} onChange={(e) => setWhy(e.target.value)} /></label>
            <button type="button" disabled={busy || why.trim().length < 3} onClick={() => void post(`${path}/cancel`, { reason: why.trim() }).then((ok) => ok && setSure(false))} className={`${buttonClass('ghost', 'md', true)} text-danger`}>{m.cancelYes}</button>
            <button type="button" onClick={() => setSure(false)} className={buttonClass('ghost', 'md', true)}>{m.close}</button>
          </div>
        ) : (
          <button type="button" onClick={() => setSure(true)} className={buttonClass('ghost', 'md', true)}>{desk ? m.refuse : m.cancel}</button>
        )
      ) : null}
    </div>
  );
}
