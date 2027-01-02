'use client';

import { useState } from 'react';
import { HOSPITAL_TYPES, LAB_TYPES, type CareBookingListItem, type CareBookingView, type CareCentreMine, type CareServiceMine, type CareStatus, type CareType } from '@fb/shared-types';
import { call } from '@/lib/client';
import { bffFile } from '../KycDocs';
import { Badge, buttonClass } from '../ui';
import { AdminKycDocs } from './AdminKycDocs';
import { useAdminAction } from './admin-client';
import { Notice, inputCls } from './form-kit';
import { ListedEdit } from './ListedEdit';

export type AdminCentre = CareCentreMine & { userId: number | null; commissionPct: string; blockedReason: string | null };
type Services = { items: CareServiceMine[]; total: number };
type Bookings = { items: CareBookingListItem[]; total: number };
const ST: Record<CareStatus, string> = { UNPAID: 'Waiting for payment', BOOKED: 'Waiting for the centre', ACCEPTED: 'Confirmed', COMING: 'Centre is on the way', DONE: 'Test done, report due', REPORTED: 'Report delivered', CANCELLED: 'Cancelled' };
const HOW = { HOME: 'sample at home', VISIT: 'patient goes', RIDE: 'picked up and dropped', AMBULANCE: 'ambulance' };
const TYPE: Record<CareType, string> = { LAB: 'Blood, urine', XRAY: 'X-ray', ULTRASOUND: 'Ultrasound', CT: 'CT', MRI: 'MRI', ECG: 'ECG', OTHER: 'Other', OPD: 'Doctor', OPERATION: 'Operation', BED: 'Bed', ICU: 'ICU', VENTILATOR: 'Ventilator' };
const TABS = ['bookings', 'services', 'centres'] as const;

/** v2 P14h — test centres for the admin: bookings that wait, what is listed, each centre's registration and charges. */
export function CareAdmin({ centres, services, bookings, owner }: { centres: AdminCentre[]; services: Services; bookings: Bookings; owner: boolean }): React.ReactNode {
  const [tab, setTab] = useState<(typeof TABS)[number]>('bookings');
  const label = { bookings: `Bookings (${bookings.total})`, services: `Tests (${services.total})`, centres: `Centres (${centres.length})` };
  return (
    <div className="space-y-3">
      <div role="tablist" className="flex flex-wrap gap-2">
        {TABS.map((k) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`min-h-11 rounded border px-4 text-base ${tab === k ? 'border-em-700 bg-em-50 font-semibold' : 'border-line-2 bg-card'}`}>{label[k]}</button>
        ))}
      </div>
      {tab === 'bookings' ? <BookingsTab initial={bookings} /> : tab === 'services' ? <ServicesTab initial={services} owner={owner} /> : centres.length ? centres.map((c) => <Centre key={c.id} c={c} />) : <p className="fb-card p-4 text-base">None yet. They register from the test or hospital page and appear under Partner applications.</p>}
    </div>
  );
}

function BookingsTab({ initial }: { initial: Bookings }): React.ReactNode {
  const a = useAdminAction();
  const [data, setData] = useState(initial);
  const [filter, setFilter] = useState('');
  const [open, setOpen] = useState<CareBookingView | null>(null);
  const [why, setWhy] = useState('');
  const load = async (f = filter): Promise<void> => setData(await call<Bookings>(`/admin/care/bookings${f ? `?status=${f}` : ''}`));
  const one = async (no: string): Promise<void> => setOpen(await call<CareBookingView>(`/admin/care/bookings/${no}`));
  const act = (no: string, what: 'cancel' | 'finish' | 'send', msg: string): void =>
    void a.run(what, async () => {
      await call(`/admin/care/bookings/${no}/${what}`, { method: 'POST', body: { reason: why.trim() } });
      setWhy('');
      await Promise.all([load(), one(no)]);
    }, msg);
  return (
    <div className="space-y-3">
      <label className="block text-base">
        Show
        <select
          className={`${inputCls} max-w-80`}
          value={filter}
          onChange={(e) => {
            setFilter(e.target.value);
            void a.run('f', () => load(e.target.value));
          }}
        >
          <option value="">All</option>
          <option value="LATE">Late: needs you</option>
          {(Object.keys(ST) as CareStatus[]).map((s) => <option key={s} value={s}>{ST[s]}</option>)}
        </select>
      </label>
      <Notice err={a.err} ok={a.ok} />
      {data.items.length ? null : <p className="fb-card p-4 text-base">Nothing here.</p>}
      {data.items.map((b) => (
        <section key={b.bookingNo} className="fb-card space-y-2 p-4 text-base" aria-label={b.bookingNo}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p>
              <b className="tabular-nums">{b.bookingNo}</b> · {b.centreName} · {b.patientName}{b.village ? `, ${b.village}` : ''} · ₹{b.total}
              <span className="block text-sm text-ink-3">{b.now ? 'NOW · ' : ''}{b.date} {b.time} · {HOW[b.how]} · {b.tests.join(', ')}</span>
            </p>
            <Badge tone={b.late ? 'warn' : b.status === 'REPORTED' ? 'ok' : 'muted'}>{b.late ? `Late: ${ST[b.status]}` : b.kind === 'HOSPITAL' && b.status === 'REPORTED' ? 'Complete' : ST[b.status]}</Badge>
          </div>
          {open?.bookingNo !== b.bookingNo ? (
            <button type="button" disabled={a.busy !== null} onClick={() => void a.run('o', () => one(b.bookingNo))} className={buttonClass('secondary', 'sm')}>Open</button>
          ) : (
            <div className="space-y-2 border-t border-line pt-2">
              <p>{open.lines.map((l) => `${l.name} ₹${l.price}${l.quantity > 1 ? ` × ${l.quantity} days` : ''}`).join(' · ')}{Number(open.tripFee) ? ` · trip ₹${open.tripFee}` : ''}{Number(open.paperFee) ? ` · printed report ₹${open.paperFee}` : ''}</p>
              <p className="text-ink-2">Paid ₹{open.amountPaid} · returned ₹{open.refunded}{open.cancelReason ? ` · ${open.cancelReason}` : ''}</p>
              <p className="flex flex-wrap gap-4">
                {open.rxUrl ? <a href={bffFile(open.rxUrl)} className="font-semibold text-em-700">Prescription</a> : null}
                {open.reports.map((r, i) => <a key={r.id} href={bffFile(r.url)} className="font-semibold text-em-700">Report {i + 1}</a>)}
              </p>
              {open.canCancel ? <label className="block">Reason (both sides see it)<input className={inputCls} maxLength={255} value={why} onChange={(e) => setWhy(e.target.value)} /></label> : null}
              {['BOOKED', 'ACCEPTED'].includes(open.status) && open.how !== 'VISIT' ? <p className="text-sm text-ink-2">Vehicle not sent? Arrange one yourself, write who is coming, then press “I have sent a vehicle”. The patient reads your words.</p> : null}
              <div className="flex flex-wrap gap-2">
                {['BOOKED', 'ACCEPTED'].includes(open.status) && open.how !== 'VISIT' ? <button type="button" disabled={a.busy !== null || why.trim().length < 3} onClick={() => act(b.bookingNo, 'send', 'The patient has been told.')} className={buttonClass('primary', 'sm')}>I have sent a vehicle</button> : null}
                {open.canCancel ? <button type="button" disabled={a.busy !== null || why.trim().length < 3} onClick={() => act(b.bookingNo, 'cancel', 'Cancelled, all money returned.')} className={buttonClass('danger', 'sm')}>Cancel and refund</button> : null}
                {['ACCEPTED', 'COMING', 'DONE'].includes(open.status) ? <button type="button" disabled={a.busy !== null || why.trim().length < 3} onClick={() => act(b.bookingNo, 'finish', 'Moved on.')} className={buttonClass('secondary', 'sm')}>{open.status === 'DONE' ? 'Report was given (pay the centre)' : open.needsReport ? 'Test was done (no code)' : 'It is done (no code, pay the hospital)'}</button> : null}
                <button type="button" onClick={() => setOpen(null)} className={buttonClass('ghost', 'sm')}>Close</button>
              </div>
            </div>
          )}
        </section>
      ))}
    </div>
  );
}

function ServicesTab({ initial, owner }: { initial: Services; owner: boolean }): React.ReactNode {
  const a = useAdminAction();
  const [data, setData] = useState(initial);
  const [q, setQ] = useState('');
  const [why, setWhy] = useState<Record<number, string>>({});
  const load = async (): Promise<void> => setData(await call<Services>(`/admin/care/services?q=${encodeURIComponent(q.trim())}`));
  const stop = (id: number, reason: string | null): void =>
    void a.run(`s${id}`, async () => {
      await call(`/admin/care/services/${id}/stop`, { method: 'POST', body: { reason } });
      await load();
    }, reason ? 'Hidden; the centre sees the reason.' : 'Shown again.');
  return (
    <div className="space-y-3">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void a.run('q', load);
        }}
      >
        <input aria-label="Test or centre" placeholder="Test or centre" className={`${inputCls} max-w-80`} value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="submit" className={buttonClass('secondary', 'sm')}>Search</button>
      </form>
      <Notice err={a.err} ok={a.ok} />
      {data.items.map((s) => (
        <section key={s.id} className="fb-card space-y-2 p-3 text-base" aria-label={s.name}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p><b>{s.name}</b> · {TYPE[s.type]} · ₹{s.price}<span className="block text-sm text-ink-3">{s.centreName} · report in {s.reportHours} h{s.rxRequired ? ' · prescription' : ''}{s.atHome ? ' · at home' : ''}{s.stopped ? ` · ${s.stopped}` : ''}</span></p>
            <Badge tone={s.stopped ? 'warn' : s.isOn ? 'ok' : 'muted'}>{s.stopped ? 'Hidden by you' : s.isOn ? 'Shown' : 'Off'}</Badge>
          </div>
          {s.stopped ? (
            <button type="button" disabled={a.busy !== null} onClick={() => stop(s.id, null)} className={buttonClass('secondary', 'sm')}>Show again</button>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <input aria-label={`Reason to hide ${s.name}`} placeholder="Reason to hide" maxLength={255} className={`${inputCls} max-w-64`} value={why[s.id] ?? ''} onChange={(e) => setWhy({ ...why, [s.id]: e.target.value })} />
              <button type="button" disabled={a.busy !== null || (why[s.id] ?? '').trim().length < 3} onClick={() => stop(s.id, why[s.id]!.trim())} className={buttonClass('secondary', 'sm')}>Hide</button>
            </div>
          )}
          {owner ? <ListedEdit it={{ subject: 'CARE_SERVICE', id: s.id, name: s.name, price: s.price }} a={a} onDone={load} /> : null}
        </section>
      ))}
    </div>
  );
}

function Centre({ c }: { c: AdminCentre }): React.ReactNode {
  const a = useAdminAction();
  const [f, setF] = useState({ regNo: c.regNo, regTill: c.regTill, doctor: c.doctor, doctorReg: c.doctorReg, home: String(Number(c.fees.home)), ride: String(Number(c.fees.ride)), paper: String(Number(c.fees.paper)), ambulance: String(Number(c.fees.ambulance)) });
  const [types, setTypes] = useState<CareType[]>(c.types);
  const [why, setWhy] = useState('');
  const save = (blockedReason: string | null, msg: string): void =>
    void a.run('s', () => call(`/admin/care/centres/${c.id}`, { method: 'PUT', body: { regNo: f.regNo, regTill: f.regTill, doctor: f.doctor, doctorReg: f.doctorReg, types, blockedReason, homeFee: Number(f.home), rideFee: Number(f.ride), paperFee: Number(f.paper), ambulanceFee: Number(f.ambulance) } }), msg);
  const field = (k: keyof typeof f, label: string, type = 'text'): React.ReactNode => <label className="block">{label}<input type={type} className={inputCls} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>;
  return (
    <section className="fb-card space-y-3 p-4 text-base" aria-label={c.name}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p><b>{c.name}</b>{c.address ? ` · ${c.address}` : ''}<span className="block text-sm text-ink-3">{c.kind === 'PATHOLOGY' ? 'Pathology' : c.kind === 'HOSPITAL' ? 'Hospital' : 'Diagnostic centre'} · {c.openFrom}–{c.openTo} · commission {c.commissionPct}% (change it in Sellers)</span></p>
        <Badge tone={c.stopped ? 'warn' : c.isOpen ? 'ok' : 'muted'}>{c.stopped ? 'Stopped' : c.isOpen ? 'Open' : 'Closed by the centre'}</Badge>
      </div>
      {c.stopped ? <p className="text-danger">{c.stopped}</p> : null}
      <Notice err={a.err} ok={a.ok} />
      <div className="grid gap-3 sm:grid-cols-2">
        {field('regNo', 'Clinical registration number')}
        {field('regTill', 'Valid until', 'date')}
        {field('doctor', 'Doctor in charge')}
        {field('doctorReg', 'Doctor’s council number')}
        {field('home', `Sample at home, charge ₹${c.homeFee === null ? ' (centre has it off)' : ''}`, 'number')}
        {field('ride', `Vehicle, charge ₹${c.rideFee === null ? ' (centre has it off)' : ''}`, 'number')}
        {c.kind === 'HOSPITAL' ? field('ambulance', `Ambulance, charge ₹${c.ambulanceFee === null ? ' (hospital has it off)' : ''}`, 'number') : null}
        {field('paper', `Printed report at home, charge ₹${c.paperFee === null ? ' (centre has it off)' : ''}`, 'number')}
      </div>
      <fieldset>
        <legend>May list (ultrasound needs an accepted PC-PNDT paper, X-ray and CT an AERB paper)</legend>
        <div className="mt-1 flex flex-wrap gap-2">
          {(c.kind === 'HOSPITAL' ? HOSPITAL_TYPES : LAB_TYPES).map((t) => (
            <label key={t} className={`flex min-h-11 items-center gap-2 rounded border px-3 ${types.includes(t) ? 'border-em-700 bg-em-50' : 'border-line-2'}`}><input type="checkbox" className="h-5 w-5" checked={types.includes(t)} onChange={(e) => setTypes(e.target.checked ? [...types, t] : types.filter((x) => x !== t))} />{TYPE[t]}</label>
          ))}
        </div>
      </fieldset>
      {c.userId ? <AdminKycDocs path={`/admin/sellers/${c.id}/documents`} /> : null}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={a.busy !== null || !types.length} onClick={() => save(c.blockedReason, 'Saved.')} className={buttonClass('primary', 'sm')}>Save</button>
        {c.blockedReason ? (
          <button type="button" disabled={a.busy !== null} onClick={() => save(null, 'The centre is running again.')} className={buttonClass('secondary', 'sm')}>Start again</button>
        ) : (
          <>
            <input aria-label="Reason to stop" placeholder="Reason to stop (the centre sees it)" maxLength={255} className={`${inputCls} max-w-72`} value={why} onChange={(e) => setWhy(e.target.value)} />
            <button type="button" disabled={a.busy !== null || why.trim().length < 3} onClick={() => save(why.trim(), 'Stopped. Its tests are hidden.')} className={buttonClass('danger', 'sm')}>Stop this centre</button>
          </>
        )}
      </div>
    </section>
  );
}
