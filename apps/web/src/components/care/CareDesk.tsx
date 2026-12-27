'use client';

import { useCallback, useRef, useState } from 'react';
import { CARE_DAY_TYPES, CARE_REPORT_TYPES, CARE_RX_TYPES, HOME_TYPES, sayDay, type CareBookingListItem, type CareCentreMine, type CareServiceMine, type CareType } from '@fb/shared-types';
import { call, errText } from '@/lib/client';
import { bell } from '@/lib/bell';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { care as nsCare, careWords } from '@/lib/i18n/ns/care';
import { useLive } from '@/lib/use-live';
import { DeptPicker } from '../DeptPicker';
import { KycDocs } from '../KycDocs';
import { money } from '../medical/MedOrder';
import { rs } from '../medical/bits';
import { PhotoPick } from '../service/PhotoPick';
import { buttonClass } from '../ui';
import { CareList } from './CareList';
import { CarePic, choice, input } from './bits';

/** v2 P14h — the test centre's own desk: bookings (rings), its tests, its hours and charges. */
export function CareDesk({ lang, initial, bookings: first }: { lang: Lang; initial: CareCentreMine; bookings: CareBookingListItem[] }): React.ReactNode {
  const hospital = initial.kind === 'HOSPITAL';
  const m = careWords(pickNs(lang, { m: nsCare }).m, hospital);
  const [c, setC] = useState(initial);
  const [bookings, setBookings] = useState(first);
  const [tab, setTab] = useState<'bookings' | 'services' | 'setup'>(initial.services.length ? 'bookings' : 'services');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [edit, setEdit] = useState<CareServiceMine | 'new' | null>(null);
  const seen = useRef(new Set(first.map((b) => b.bookingNo)));
  const load = useCallback(async (): Promise<void> => {
    const list = await call<CareBookingListItem[]>('/seller/care/bookings').catch(() => null);
    if (!list) return;
    if (list.some((b) => b.status === 'BOOKED' && !seen.current.has(b.bookingNo))) {
      try {
        bell(new AudioContext());
      } catch {
        /* the browser plays sound only after a tap */
      }
    }
    for (const b of list) seen.current.add(b.bookingNo);
    setBookings(list);
  }, []);
  useLive({ 'care.update': () => void load() }, () => void load(), 20_000);

  async function run(path: string, method: 'POST' | 'PUT', body: unknown): Promise<boolean> {
    setErr(null);
    setOk(false);
    setBusy(true);
    try {
      setC(await call<CareCentreMine>(path, { method, body }));
      setOk(true);
      return true;
    } catch (e) {
      setErr(errText(e, lang));
      return false;
    } finally {
      setBusy(false);
    }
  }
  const change = (id: number, what: string): Promise<boolean> => run(`/seller/care/services/${id}/change`, 'POST', { do: what });
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold">{m.panel}</h1>
        <p className="text-base text-ink-2">{c.name}</p>
      </div>
      {c.stopped ? <p role="alert" className="rounded border border-danger bg-card p-3 text-base">{c.stopped}</p> : null}
      <label className="fb-card flex min-h-14 items-center justify-between gap-3 p-3 text-base">
        <span><b>{m.isOpen}</b><span className="block text-sm text-ink-3">{m.isOpenHelp}</span></span>
        <input type="checkbox" className="h-6 w-6 shrink-0" checked={c.isOpen} disabled={busy} onChange={(e) => void run('/seller/care/centre', 'PUT', { ...setupOf(c), isOpen: e.target.checked })} />
      </label>
      <div role="tablist" className="flex flex-wrap gap-2">
        {(['bookings', 'services', 'setup'] as const).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => {
              setTab(k);
              setErr(null);
              setOk(false);
            }} className={buttonClass(tab === k ? 'primary' : 'ghost', 'sm')}>{m[k]}{k === 'services' ? ` (${c.services.length})` : ''}</button>
        ))}
      </div>
      {err ? <p role="alert" className="text-base text-danger">{err}</p> : ok ? <p role="status" className="text-base text-em-700">{m.saved}</p> : null}

      {tab === 'bookings' ? (
        bookings.length ? <CareList lang={lang} items={bookings} base="/seller/jaanch" /> : <p className="fb-card p-4 text-base text-ink-2">{m.noBookings}</p>
      ) : tab === 'services' ? (
        <div className="space-y-3">
          {edit ? (
            <ServiceForm key={edit === 'new' ? 0 : edit.id} lang={lang} it={edit === 'new' ? null : edit} hospital={hospital} types={c.types} busy={busy} onClose={() => {
                setEdit(null);
                setErr(null);
              }} onSave={(b) => void run(edit === 'new' ? '/seller/care/services' : `/seller/care/services/${edit.id}`, edit === 'new' ? 'POST' : 'PUT', b).then((done) => done && setEdit(null))} />
          ) : (
            <button type="button" onClick={() => setEdit('new')} className={buttonClass('primary', 'md', true)}>{m.svcAdd}</button>
          )}
          {c.services.length ? null : <p className="fb-card p-4 text-base text-ink-2">{m.svcNone}</p>}
          {c.services.map((s) => (
            <div key={s.id} className="fb-card space-y-2 p-3 text-base">
              <div className="flex gap-3">
                <CarePic type={s.type} size={40} />
                <div className="min-w-0 flex-1">
                  <p className="flex justify-between gap-2"><b>{s.name}</b><b className="tabular-nums">₹{rs(s.price)}</b></p>
                  <p className="text-sm text-ink-2">{[m.types[s.type], s.doctor ?? '', s.freeNow === null ? '' : m.freeNow(s.freeNow), hospital && !CARE_REPORT_TYPES.includes(s.type) ? '' : m.reportIn(s.reportHours), s.atHome ? m.atHome : '', s.rxRequired ? m.rx : ''].filter(Boolean).join(' · ')}</p>
                  <p className={`text-sm font-semibold ${s.isOn && !s.stopped ? 'text-em-700' : 'text-danger'}`}>{s.stopped ?? (s.isOn ? m.live : m.isOff)}</p>
                </div>
              </div>
              <PhotoPick lang={lang} subject="CARE_SERVICE" id={s.id} name={s.name} />
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busy} onClick={() => setEdit(s)} className={buttonClass('secondary', 'sm')}>{m.edit}</button>
                <button type="button" disabled={busy} onClick={() => void change(s.id, s.isOn ? 'OFF' : 'ON')} className={buttonClass('ghost', 'sm')}>{s.isOn ? m.turnOff : m.turnOn}</button>
                {s.isOn ? null : <button type="button" disabled={busy} onClick={() => void change(s.id, 'REMOVE')} className={`${buttonClass('ghost', 'sm')} text-danger`}>{m.remove}</button>}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          <div className="fb-card p-4">
            <PhotoPick lang={lang} subject="SELLER" id={c.id} name={c.name} />
          </div>
          <SetupForm lang={lang} c={c} busy={busy} onSave={(b) => void run('/seller/care/centre', 'PUT', b)} />
          <div className="fb-card space-y-1 p-4 text-base">
            <p><b>{m.regNo}</b> {c.regNo}</p>
            <p>{m.till(`${sayDay(c.regTill, lang)} ${c.regTill.slice(0, 4)}`)}</p>
            <p>{c.doctor} · {c.doctorReg}</p>
            <p>{c.types.map((x) => m.types[x]).join(', ')}</p>
          </div>
          <h2 className="text-lg font-bold">{m.papers}</h2>
          <p className="text-base text-ink-2">{m.papersHelp}</p>
          <KycDocs lang={lang} kinds={['CLINIC_REG', 'REGISTRATION', 'PCPNDT', 'AERB', ...(hospital ? (['AMBULANCE', 'FIRE_NOC', 'BMW'] as const) : []), 'SHOP_PHOTO', 'GST', 'PAN', 'AADHAAR']} />
        </div>
      )}
    </div>
  );
}

export type Setup = { isOpen: boolean; openFrom: string; openTo: string; offDays: number[]; slotMin: number; slotCap: number; homeOn: boolean; homeFee: number; rideOn: boolean; rideFee: number; paperOn: boolean; paperFee: number; ambulanceOn: boolean; ambulanceFee: number; emergency: boolean; about?: string; deptIds: number[] };
export const setupOf = (c: CareCentreMine): Setup => ({ isOpen: c.isOpen, openFrom: c.openFrom, openTo: c.openTo, offDays: c.offDays, slotMin: c.slotMin, slotCap: c.slotCap, homeOn: c.homeFee !== null, homeFee: Number(c.fees.home), rideOn: c.rideFee !== null, rideFee: Number(c.fees.ride), paperOn: c.paperFee !== null, paperFee: Number(c.fees.paper), ambulanceOn: c.ambulanceFee !== null, ambulanceFee: Number(c.fees.ambulance), emergency: c.emergency, about: c.about ?? undefined, deptIds: c.depts.map((d) => d.id) });

function SetupForm({ lang, c, busy, onSave }: { lang: Lang; c: CareCentreMine; busy: boolean; onSave: (b: Setup) => void }): React.ReactNode {
  const hospital = c.kind === 'HOSPITAL';
  const m = careWords(pickNs(lang, { m: nsCare }).m, hospital);
  const [f, setF] = useState(setupOf(c));
  const num = (s: string, max: number): number => Math.min(max, Number(s.replace(/\D/g, '')));
  return (
    <form
      className="fb-card space-y-4 p-4 text-base"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ ...f, isOpen: c.isOpen });
      }}
    >
      <div className="grid grid-cols-2 gap-2">
        <label className="block">{m.from}<input type="time" required className={input} value={f.openFrom} onChange={(e) => setF({ ...f, openFrom: e.target.value })} /></label>
        <label className="block">{m.to}<input type="time" required className={input} value={f.openTo} onChange={(e) => setF({ ...f, openTo: e.target.value })} /></label>
        <label className="block">
          {m.step}
          <select className={input} value={f.slotMin} onChange={(e) => setF({ ...f, slotMin: Number(e.target.value) })}>
            {[15, 30, 60].map((x) => <option key={x} value={x}>{m.mins(x)}</option>)}
          </select>
        </label>
        <label className="block">{m.cap}<input className={`${input} tabular-nums`} inputMode="numeric" value={f.slotCap || ''} onChange={(e) => setF({ ...f, slotCap: num(e.target.value, 50) })} /></label>
      </div>
      <fieldset>
        <legend>{m.off}</legend>
        <div className="mt-1 flex flex-wrap gap-2">
          {m.days.map((d, i) => (
            <button key={d} type="button" aria-pressed={f.offDays.includes(i)} onClick={() => setF({ ...f, offDays: f.offDays.includes(i) ? f.offDays.filter((x) => x !== i) : [...f.offDays, i] })} className={`min-h-11 min-w-14 rounded border px-2 ${f.offDays.includes(i) ? 'border-danger font-semibold text-danger' : 'border-line-2'}`}>{d}</button>
          ))}
        </div>
      </fieldset>
      {([['homeOn', 'homeFee', m.onHome], ['rideOn', 'rideFee', m.onRide], ['paperOn', 'paperFee', m.onPaper], ...(hospital ? ([['ambulanceOn', 'ambulanceFee', m.onAmbulance]] as const) : [])] as const).map(([on, fee, label]) => (
        <div key={on} className="space-y-1">
          <label className={choice(f[on])}><input type="checkbox" className="h-6 w-6 shrink-0" checked={f[on]} onChange={(e) => setF({ ...f, [on]: e.target.checked })} />{label}</label>
          {f[on] ? <label className="flex items-center gap-3 pl-3"><span className="shrink-0">{m.charge}</span><input className={`${input} mt-0 w-28 tabular-nums`} inputMode="numeric" value={String(f[fee])} onChange={(e) => setF({ ...f, [fee]: num(e.target.value, fee === 'ambulanceFee' ? 20000 : 5000) })} /></label> : null}
        </div>
      ))}
      {hospital ? (
        <>
          <label className={choice(f.emergency)}><input type="checkbox" className="h-6 w-6 shrink-0" checked={f.emergency} onChange={(e) => setF({ ...f, emergency: e.target.checked })} />{m.isEmergency}</label>
          <DeptPicker lang={lang} label={m.kDepts} first={m.kDeptFirst} path="/care/depts" max={30} value={f.deptIds} onChange={(deptIds) => setF({ ...f, deptIds })} />
          <label className="block">{m.aboutH}<input className={input} maxLength={400} placeholder={m.aboutHint} value={f.about ?? ''} onChange={(e) => setF({ ...f, about: e.target.value || undefined })} /></label>
        </>
      ) : null}
      <button type="submit" disabled={busy || !f.slotCap} className={buttonClass('primary', 'md', true)}>{m.save}</button>
    </form>
  );
}

function ServiceForm({ lang, hospital, it, types, busy, onSave, onClose }: { lang: Lang; hospital: boolean; it: CareServiceMine | null; types: CareType[]; busy: boolean; onSave: (b: unknown) => void; onClose: () => void }): React.ReactNode {
  const m = careWords(pickNs(lang, { m: nsCare }).m, hospital);
  const [f, setF] = useState(it ? { type: it.type, name: it.name, detail: it.detail ?? '', prep: it.prep ?? '', price: rs(it.price), hours: String(it.reportHours), rx: it.rxRequired, home: it.atHome, doctor: it.doctor ?? '', free: it.freeNow === null ? '' : String(it.freeNow) } : { type: types[0]!, name: '', detail: '', prep: '', price: '', hours: '24', rx: false, home: false, doctor: '', free: '' });
  const always = CARE_RX_TYPES.includes(f.type);
  const byDay = CARE_DAY_TYPES.includes(f.type);
  const report = !hospital || CARE_REPORT_TYPES.includes(f.type);
  const ok = f.name.trim().length >= 2 && Number(f.price) >= 1 && f.hours !== '';
  return (
    <form
      className="fb-card space-y-3 p-4 text-base"
      onSubmit={(e) => {
        e.preventDefault();
        if (ok) onSave({ type: f.type, name: f.name.trim(), detail: f.detail.trim() || undefined, prep: f.prep.trim() || undefined, price: Number(f.price), reportHours: report ? Number(f.hours) : 0, doctor: f.doctor.trim() || undefined, freeNow: byDay && f.free !== '' ? Number(f.free) : null, rxRequired: f.rx || always, atHome: f.home && HOME_TYPES.includes(f.type) });
      }}
    >
      <label className="block">
        {m.sType}
        <select className={input} value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as CareType })}>
          {types.map((x) => <option key={x} value={x}>{m.types[x]}</option>)}
        </select>
      </label>
      <label className="block">{m.sName}<input className={input} maxLength={120} placeholder={m.sNameHint} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
      {hospital && ['OPD', 'OPERATION'].includes(f.type) ? <label className="block">{m.sDoctor}<input className={input} maxLength={100} value={f.doctor} onChange={(e) => setF({ ...f, doctor: e.target.value })} /></label> : null}
      <label className="block">{m.sDetail}<input className={input} maxLength={300} value={f.detail} onChange={(e) => setF({ ...f, detail: e.target.value })} /></label>
      <label className="block">{m.sPrep}<input className={input} maxLength={200} placeholder={m.sPrepHint} value={f.prep} onChange={(e) => setF({ ...f, prep: e.target.value })} /></label>
      <div className="grid grid-cols-2 gap-2">
        <label className="block">{byDay ? m.sPriceDay : m.sPrice}<input className={`${input} tabular-nums`} inputMode="decimal" value={f.price} onChange={(e) => setF({ ...f, price: money(e.target.value) })} /></label>
        {report ? <label className="block">{m.sHours}<input className={`${input} tabular-nums`} inputMode="numeric" value={f.hours} onChange={(e) => setF({ ...f, hours: e.target.value.replace(/\D/g, '').slice(0, 3) })} /></label> : byDay ? <label className="block">{m.sFree}<input className={`${input} tabular-nums`} inputMode="numeric" value={f.free} onChange={(e) => setF({ ...f, free: e.target.value.replace(/\D/g, '').slice(0, 4) })} /></label> : null}
      </div>
      {HOME_TYPES.includes(f.type) ? <label className={choice(f.home)}><input type="checkbox" className="h-6 w-6 shrink-0" checked={f.home} onChange={(e) => setF({ ...f, home: e.target.checked })} />{m.sHome}</label> : null}
      {always ? <p className="text-sm text-ink-2">{m.sRxAlways}</p> : <label className={choice(f.rx)}><input type="checkbox" className="h-6 w-6 shrink-0" checked={f.rx} onChange={(e) => setF({ ...f, rx: e.target.checked })} />{m.sRx}</label>}
      <button type="submit" disabled={busy || !ok} className={buttonClass('primary', 'lg', true)}>{m.save}</button>
      <button type="button" onClick={onClose} className={buttonClass('ghost', 'md', true)}>{m.close}</button>
    </form>
  );
}
