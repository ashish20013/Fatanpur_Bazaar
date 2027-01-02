'use client';

import { useCallback, useRef, useState } from 'react';
import { MED_FORMS, sayDay, type MedForm, type MedItemMine, type MedOrderListItem, type MedStoreMine } from '@fb/shared-types';
import { medTripWords } from '@fb/shared-types/dist/med-trip-words';
import { call, errText } from '@/lib/client';
import { bell } from '@/lib/bell';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { medical as nsMed } from '@/lib/i18n/ns/medical';
import { useLive } from '@/lib/use-live';
import { KycDocs } from '../KycDocs';
import { PhotoPick } from '../service/PhotoPick';
import { buttonClass } from '../ui';
import { MedPic, MonthPick, mmYyyy, monthOk, rs } from './bits';
import { money } from './MedOrder';
import { MedOrderList } from './MedOrderList';

const input = 'mt-1 h-12 w-full rounded border border-line-2 bg-card px-3 text-body';
type Tab = 'orders' | 'items' | 'setup';

/** v2 P14g — the medical store's own desk: orders and prescriptions (rings), its medicines, open/closed and charge. */
export function MedDesk({ lang, initial, orders: first }: { lang: Lang; initial: MedStoreMine; orders: MedOrderListItem[] }): React.ReactNode {
  const m = pickNs(lang, { m: nsMed }).m;
  const [s, setS] = useState(initial);
  const [orders, setOrders] = useState(first);
  const [tab, setTab] = useState<Tab>('orders');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [edit, setEdit] = useState<MedItemMine | 'new' | null>(null);
  const [fee, setFee] = useState(rs(initial.deliveryFee));
  const [mins, setMins] = useState(String(initial.deliveryMin));
  const seen = useRef(new Set(first.map((o) => o.medNumber)));

  const load = useCallback(async (): Promise<void> => {
    const list = await call<MedOrderListItem[]>('/seller/med/orders').catch(() => null);
    if (!list) return;
    if (list.some((o) => ['OPEN', 'PLACED'].includes(o.status) && !seen.current.has(o.medNumber))) {
      try {
        bell(new AudioContext());
      } catch {
        /* the browser plays sound only after a tap */
      }
    }
    for (const o of list) seen.current.add(o.medNumber);
    setOrders(list);
  }, []);
  useLive({ 'med.update': () => void load() }, () => void load(), 20_000);

  async function run(fn: () => Promise<MedStoreMine>): Promise<boolean> {
    setErr(null);
    setOk(false);
    setBusy(true);
    try {
      setS(await fn());
      setOk(true);
      return true;
    } catch (e) {
      setErr(errText(e, lang));
      return false;
    } finally {
      setBusy(false);
    }
  }
  const saveStore = (isOpen: boolean): Promise<boolean> => run(() => call<MedStoreMine>('/seller/med/store', { method: 'PUT', body: { isOpen, deliveryFee: Number(fee || 0), deliveryMin: Number(mins || 60) } }));
  const change = (id: number, what: string): Promise<boolean> => run(() => call<MedStoreMine>(`/seller/med/items/${id}/change`, { method: 'POST', body: { do: what } }));

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-bold">{m.panel}</h1>
        <p className="text-base text-ink-2">{s.name}</p>
      </div>
      {s.stopped ? <p role="alert" className="rounded border border-danger bg-card p-3 text-base">{s.stopped}</p> : null}
      <label className="fb-card flex min-h-14 items-center justify-between gap-3 p-3 text-base">
        <span><b>{m.isOpen}</b><span className="block text-sm text-ink-3">{m.isOpenHelp}</span></span>
        <input type="checkbox" className="h-6 w-6 shrink-0" checked={s.isOpen} disabled={busy} onChange={(e) => void saveStore(e.target.checked)} />
      </label>
      <div className="fb-card p-3">
        <PhotoPick lang={lang} subject="SELLER" id={s.id} name={s.name} />
      </div>
      <div role="tablist" className="flex flex-wrap gap-2">
        {(['orders', 'items', 'setup'] as const).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={buttonClass(tab === k ? 'primary' : 'ghost', 'sm')}>
            {m[k]}
            {k === 'items' ? ` (${s.items.length})` : ''}
          </button>
        ))}
      </div>
      {err ? <p role="alert" className="text-base text-danger">{err}</p> : ok ? <p role="status" className="text-base text-em-700">{m.saved}</p> : null}

      {tab === 'orders' ? (
        orders.length ? <MedOrderList lang={lang} items={orders} base="/seller/dawa" /> : <p className="fb-card p-4 text-base text-ink-2">{m.noOrders}</p>
      ) : tab === 'items' ? (
        <div className="space-y-3">
          {edit ? (
            <ItemForm
              key={edit === 'new' ? 0 : edit.id}
              lang={lang}
              it={edit === 'new' ? null : edit}
              busy={busy}
              onClose={() => setEdit(null)}
              onSave={(b) => void run(() => call<MedStoreMine>(edit === 'new' ? '/seller/med/items' : `/seller/med/items/${edit.id}`, { method: edit === 'new' ? 'POST' : 'PUT', body: b })).then((done) => done && setEdit(null))}
            />
          ) : (
            <button type="button" onClick={() => setEdit('new')} className={buttonClass('primary', 'md', true)}>{m.itemAdd}</button>
          )}
          {s.items.length ? null : <p className="fb-card p-4 text-base text-ink-2">{m.itemNone}</p>}
          {s.items.map((i) => (
            <div key={i.id} className="fb-card space-y-2 p-3 text-base">
              <div className="flex gap-3">
                <MedPic form={i.form} size={40} />
                <div className="min-w-0 flex-1">
                  <p className="flex justify-between gap-2"><b>{i.name}</b><b className="tabular-nums">₹{rs(i.price)}</b></p>
                  <p className="text-sm text-ink-2">{i.salt} · {i.pack}</p>
                  <p className="text-sm text-ink-2">{m.left(i.stockQty)} · {m.expiry} {mmYyyy(i.expiry)} · {i.rxRequired ? m.rx : m.noRx}</p>
                  <p className={`text-sm font-semibold ${i.status === 'LIVE' && i.isOn ? 'text-em-700' : 'text-danger'}`}>{i.isOn ? m.itemSt[i.status] : m.isOff}{i.reason ? `: ${i.reason}` : ''}</p>
                </div>
              </div>
              <PhotoPick lang={lang} subject="MED_ITEM" id={i.id} name={i.name} />
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={busy} onClick={() => setEdit(i)} className={buttonClass('secondary', 'sm')}>{m.edit}</button>
                <button type="button" disabled={busy} onClick={() => void change(i.id, i.isOn ? 'OFF' : 'ON')} className={buttonClass('ghost', 'sm')}>{i.isOn ? m.off : m.on}</button>
                {i.isOn ? null : <button type="button" disabled={busy} onClick={() => void change(i.id, 'REMOVE')} className={`${buttonClass('ghost', 'sm')} text-danger`}>{m.remove}</button>}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          <form
            className="fb-card space-y-3 p-4 text-base"
            onSubmit={(e) => {
              e.preventDefault();
              void saveStore(s.isOpen);
            }}
          >
            {s.byRider ? <p className="text-ink-2">{medTripWords[lang === 'en' ? 'en' : 'hi'].riderFee}</p> : <label className="block">{m.feeLabel}<input className={`${input} tabular-nums`} inputMode="numeric" value={fee} onChange={(e) => setFee(e.target.value.replace(/\D/g, '').slice(0, 3))} /></label>}
            <label className="block">{m.minLabel}<input className={`${input} tabular-nums`} inputMode="numeric" value={mins} onChange={(e) => setMins(e.target.value.replace(/\D/g, '').slice(0, 4))} /></label>
            <button type="submit" disabled={busy || Number(mins) < 15} className={buttonClass('primary', 'md', true)}>{m.save}</button>
          </form>
          <div className="fb-card space-y-1 p-4 text-base">
            <p><b>{m.licence}</b> {s.licenceNo}</p>
            <p>{m.till(`${sayDay(s.licenceTill, lang)} ${s.licenceTill.slice(0, 4)}`)}</p>
            <p><b>{m.pharmacist}</b> {s.pharmacist} · {s.pharmacistReg}</p>
          </div>
          <h2 className="text-lg font-bold">{m.newLicence}</h2>
          <KycDocs lang={lang} kinds={['DRUG_LICENCE', 'PHARMACIST', 'SHOP_PHOTO', 'GST', 'PAN', 'AADHAAR']} />
        </div>
      )}
    </div>
  );
}

type F = { name: string; salt: string; company: string; form: MedForm; pack: string; price: string; stock: string; rx: boolean; expiry: string; oath: boolean };
function ItemForm({ lang, it, busy, onSave, onClose }: { lang: Lang; it: MedItemMine | null; busy: boolean; onSave: (b: unknown) => void; onClose: () => void }): React.ReactNode {
  const m = pickNs(lang, { m: nsMed }).m;
  const [f, setF] = useState<F>(it ? { name: it.name, salt: it.salt, company: it.company, form: it.form, pack: it.pack, price: rs(it.price), stock: String(it.stockQty), rx: it.rxRequired, expiry: it.expiry, oath: false } : { name: '', salt: '', company: '', form: 'TABLET', pack: '', price: '', stock: '', rx: true, expiry: '', oath: false });
  const ok = [f.name, f.salt, f.company].every((x) => x.trim().length >= 2) && f.pack.trim() && Number(f.price) >= 1 && f.stock !== '' && monthOk(f.expiry) && f.oath;
  const text = (k: 'name' | 'salt' | 'company' | 'pack', label: string, max: number, hint?: string): React.ReactNode => (
    <label className="block">{label}<input className={input} maxLength={max} placeholder={hint} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>
  );
  return (
    <form
      className="fb-card space-y-3 p-4 text-base"
      onSubmit={(e) => {
        e.preventDefault();
        if (ok) onSave({ name: f.name.trim(), salt: f.salt.trim(), company: f.company.trim(), form: f.form, pack: f.pack.trim(), price: Number(f.price), stockQty: Number(f.stock), rxRequired: f.rx, expiry: f.expiry, consent: true });
      }}
    >
      {text('name', m.medName, 120)}
      {text('salt', m.salt, 200, m.saltHint)}
      <div className="grid grid-cols-2 gap-2">
        {text('company', m.company, 100)}
        {text('pack', m.pack, 60)}
        <label className="block">{m.price}<input className={`${input} tabular-nums`} inputMode="decimal" value={f.price} onChange={(e) => setF({ ...f, price: money(e.target.value) })} /></label>
        <label className="block">{m.stock}<input className={`${input} tabular-nums`} inputMode="numeric" value={f.stock} onChange={(e) => setF({ ...f, stock: e.target.value.replace(/\D/g, '').slice(0, 5) })} /></label>
      </div>
      <label className="block">
        {m.form}
        <select className={input} value={f.form} onChange={(e) => setF({ ...f, form: e.target.value as MedForm })}>
          {MED_FORMS.map((x) => (
            <option key={x} value={x}>{m.forms[x]}</option>
          ))}
        </select>
      </label>
      <MonthPick label={m.expMonth} value={f.expiry} onChange={(expiry) => setF({ ...f, expiry })} />
      <fieldset className="space-y-2">
        <legend>{m.rxAsk}</legend>
        {[true, false].map((x) => (
          <label key={String(x)} className={`flex min-h-12 items-center gap-2 rounded border px-3 ${f.rx === x ? 'border-em-700 bg-em-50 font-semibold' : 'border-line-2'}`}>
            <input type="radio" name="rxr" className="h-5 w-5" checked={f.rx === x} onChange={() => setF({ ...f, rx: x })} />
            {x ? m.rxYes : m.rxNoOpt}
          </label>
        ))}
        {f.rx ? null : <p className="text-sm text-ink-2">{m.rxNoHelp}</p>}
      </fieldset>
      <label className="flex min-h-12 items-center gap-3">
        <input type="checkbox" className="h-6 w-6 shrink-0" checked={f.oath} onChange={(e) => setF({ ...f, oath: e.target.checked })} />
        {m.itemOath}
      </label>
      <button type="submit" disabled={busy || !ok} className={buttonClass('primary', 'lg', true)}>{m.itemSave}</button>
      <button type="button" onClick={onClose} className={buttonClass('ghost', 'md', true)}>{m.close}</button>
    </form>
  );
}
