'use client';

import { useEffect, useState } from 'react';
import type { MedItemMine, MedOrderListItem, MedOrderView, MedStatus, MedStoreCard } from '@fb/shared-types';
import { call } from '@/lib/client';
import { formatDate } from '@/lib/format';
import { bffFile } from '../KycDocs';
import { Badge, buttonClass } from '../ui';
import { AdminKycDocs } from './AdminKycDocs';
import { useAdminAction } from './admin-client';
import { Notice, inputCls } from './form-kit';
import { ListedEdit } from './ListedEdit';

export type AdminMedStore = MedStoreCard & { licenceTill: string; pharmacistReg: string; userId: number | null; commissionPct: string; blockedReason: string | null; stopped: string | null };
type Items = { items: MedItemMine[]; total: number };
type Orders = { items: MedOrderListItem[]; total: number };
const ST: Record<MedStatus, string> = { OPEN: 'Prescription, no store yet', TAKEN: 'Store making the bill', UNPAID: 'Waiting for payment', PLACED: 'Waiting for the store', ACCEPTED: 'Being packed', READY: 'Packed, waiting for a rider', OUT: 'On its way', DELIVERED: 'Delivered', CANCELLED: 'Cancelled' };
const TABS = ['orders', 'items', 'stores'] as const;

/** v2 P14g — medical stores for the admin: orders that wait, returns, medicines to check, and each store's licence. */
export function MedicalAdmin({ stores, items, orders, owner }: { stores: AdminMedStore[]; items: Items; orders: Orders; owner: boolean }): React.ReactNode {
  const [tab, setTab] = useState<(typeof TABS)[number]>('orders');
  const waiting = items.items.filter((i) => i.status === 'PENDING').length;
  const label = { orders: `Orders (${orders.total})`, items: waiting ? `Medicines (${waiting} to check)` : `Medicines (${items.total})`, stores: `Stores (${stores.length})` };
  return (
    <div className="space-y-3">
      <div role="tablist" className="flex flex-wrap gap-2">
        {TABS.map((k) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={`min-h-11 rounded border px-4 text-base ${tab === k ? 'border-em-700 bg-em-50 font-semibold' : 'border-line-2 bg-card'}`}>
            {label[k]}
          </button>
        ))}
      </div>
      {tab === 'orders' ? <OrdersTab initial={orders} /> : tab === 'items' ? <ItemsTab initial={items} owner={owner} /> : <Stores stores={stores} />}
    </div>
  );
}

function OrdersTab({ initial }: { initial: Orders }): React.ReactNode {
  const a = useAdminAction();
  const [data, setData] = useState(initial);
  const [filter, setFilter] = useState('');
  const [open, setOpen] = useState<MedOrderView | null>(null);
  const [why, setWhy] = useState('');
  const load = async (f = filter): Promise<void> => setData(await call<Orders>(`/admin/med/orders${f ? `?status=${f}` : ''}`));
  const look = (no: string): void => void a.run(no, async () => setOpen(await call<MedOrderView>(`/admin/med/orders/${no}`)));
  const act = (path: string, body: unknown, msg: string): void =>
    void a.run(path, async () => {
      await call(path, { method: 'POST', body });
      setWhy('');
      await load();
      if (open) setOpen(await call<MedOrderView>(`/admin/med/orders/${open.medNumber}`));
    }, msg);
  const reason = why.trim();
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
          <option value="RETURN">Returns to settle</option>
          {(Object.keys(ST) as MedStatus[]).map((s) => (
            <option key={s} value={s}>{ST[s]}</option>
          ))}
        </select>
      </label>
      <Notice err={a.err} ok={a.ok} />
      {data.items.length ? null : <p className="fb-card p-4 text-base">Nothing here.</p>}
      {data.items.map((o) => (
        <section key={o.medNumber} className="fb-card space-y-2 p-4 text-base" aria-label={o.medNumber}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p>
              <b className="tabular-nums">{o.medNumber}</b> · {o.storeName ?? 'no store'} · {o.customerName ?? '—'}{o.village ? `, ${o.village}` : ''}{o.total ? ` · ₹${o.total}` : ''}
              <span className="block text-sm text-ink-3">{formatDate(o.createdAt, 'en')}{o.kind === 'PARCHI' ? ' · prescription' : ''}</span>
            </p>
            <Badge tone={o.late || o.returnOpen ? 'warn' : o.status === 'DELIVERED' ? 'ok' : 'muted'}>{o.returnOpen ? 'Return open' : o.late ? `Late: ${ST[o.status]}` : ST[o.status]}</Badge>
          </div>
          {open?.medNumber !== o.medNumber ? (
            <button type="button" disabled={a.busy !== null} onClick={() => look(o.medNumber)} className={buttonClass('secondary', 'sm')}>Open</button>
          ) : (
            <div className="space-y-2 border-t border-line pt-2">
              {open.rxUrl ? <a href={bffFile(open.rxUrl)} className="font-semibold text-em-700">Prescription</a> : null}
              {open.lines.map((l) => (
                <p key={l.id}>{l.name} · {l.pack} · {l.quantity} × ₹{l.price}{l.batchNo ? ` · batch ${l.batchNo}, exp ${l.expiry}` : ''}{l.rxRequired ? ' · Rx' : ''}</p>
              ))}
              <p className="text-ink-2">Paid ₹{open.amountPaid} · returned ₹{open.refunded}{open.cancelReason ? ` · ${open.cancelReason}` : ''}</p>
              {open.trip ? <Trip key={`${open.trip.id}${open.trip.status}`} o={open} busy={a.busy !== null} act={act} /> : null}
              {open.returns.map((r) => (
                <div key={r.id} className="space-y-2 rounded border border-line p-2">
                  <p>
                    <b>{r.kind === 'RETURN' ? 'Money back' : 'Replace'}</b> · {r.reason.toLowerCase().replace('_', ' ')} · {r.lines.map((l) => `${l.name} × ${l.quantity}`).join(', ')} · ₹{r.amount} · charge ₹{r.fee} · {r.status}
                    {r.note || r.decideNote ? <span className="block text-sm text-ink-2">{[r.note, r.decideNote].filter(Boolean).join(' / ')}</span> : null}
                  </p>
                  {r.status !== 'DONE' ? (
                    <div className="flex flex-wrap gap-2">
                      <button type="button" disabled={a.busy !== null} onClick={() => act(`/admin/med/returns/${r.id}/decide`, { ok: true, note: reason.length > 2 ? reason : undefined }, 'Accepted.')} className={buttonClass('primary', 'sm')}>Accept</button>
                      {Number(r.fee) > 0 ? <button type="button" disabled={a.busy !== null} onClick={() => act(`/admin/med/returns/${r.id}/decide`, { ok: true, waive: true, note: reason.length > 2 ? reason : undefined }, 'Accepted without the charge.')} className={buttonClass('secondary', 'sm')}>Accept, no charge (store’s mistake)</button> : null}
                      {r.status !== 'REFUSED' ? <button type="button" disabled={a.busy !== null || reason.length < 3} onClick={() => act(`/admin/med/returns/${r.id}/decide`, { ok: false, note: reason }, 'Refused.')} className={buttonClass('ghost', 'sm')}>Refuse</button> : null}
                    </div>
                  ) : null}
                </div>
              ))}
              {!['DELIVERED', 'CANCELLED'].includes(open.status) || open.returnOpen ? (
                <label className="block">Reason (both sides see it)<input className={inputCls} maxLength={255} value={why} onChange={(e) => setWhy(e.target.value)} /></label>
              ) : null}
              <div className="flex flex-wrap gap-2">
                {!['DELIVERED', 'CANCELLED'].includes(open.status) ? <button type="button" disabled={a.busy !== null || reason.length < 3} onClick={() => act(`/admin/med/orders/${open.medNumber}/cancel`, { reason }, 'Cancelled, all money returned.')} className={buttonClass('danger', 'sm')}>Cancel and refund</button> : null}
                {open.status === 'OUT' ? <button type="button" disabled={a.busy !== null || reason.length < 3} onClick={() => act(`/admin/med/orders/${open.medNumber}/finish`, { reason }, 'Marked delivered.')} className={buttonClass('secondary', 'sm')}>Mark delivered (no code)</button> : null}
                <button type="button" onClick={() => setOpen(null)} className={buttonClass('ghost', 'sm')}>Close</button>
              </div>
            </div>
          )}
        </section>
      ))}
    </div>
  );
}

type Rider = { id: number; name: string | null; onDuty: boolean; rideOnly: boolean };
/** C245 — which rider brings (or fetches) it; nobody took it → give it to one, or ask the store. */
function Trip({ o, busy, act }: { o: MedOrderView; busy: boolean; act: (path: string, body: unknown, msg: string) => void }): React.ReactNode {
  const t = o.trip!;
  const [riders, setRiders] = useState<Rider[]>([]);
  const [pick, setPick] = useState(t.riderId ? String(t.riderId) : '');
  const free = t.status === 'SEARCHING' || t.status === 'TAKEN';
  useEffect(() => {
    if (free) void call<Rider[]>('/admin/med/riders').then(setRiders, () => undefined);
  }, [free]);
  const what = { DELIVER: 'Delivery', RETURN: 'Fetching a return', REPLACE: 'Swap' }[t.kind];
  return (
    <div className="space-y-2 rounded border border-line p-2">
      <p>
        <b>{what}</b> · {t.status === 'SEARCHING' ? (t.escalated ? 'No rider took it' : 'Riders are being rung') : `${t.riderName ?? 'Rider'} ${t.status === 'PICKED' ? 'has the packet' : 'took it'}`}
        {t.riderAt ? ` · last seen ${t.riderAt.stale ? 'a while ago' : 'just now'}` : ''}
      </p>
      {free ? (
        <div className="flex flex-wrap items-center gap-2">
          <select aria-label="Rider" className={`${inputCls} max-w-64`} value={pick} onChange={(e) => setPick(e.target.value)}>
            <option value="">Choose a rider</option>
            {riders.map((r) => (
              <option key={r.id} value={r.id}>{r.name ?? `#${r.id}`}{r.onDuty ? '' : ' (off duty)'}{r.rideOnly ? ' (rides)' : ''}</option>
            ))}
          </select>
          <button type="button" disabled={busy || !pick || pick === String(t.riderId)} onClick={() => act(`/admin/med/trips/${t.id}/assign`, { riderId: Number(pick) }, 'Given to the rider; his phone rings.')} className={buttonClass('primary', 'sm')}>Give to this rider</button>
          {o.status === 'READY' ? <button type="button" disabled={busy} onClick={() => act(`/admin/med/orders/${o.medNumber}/store-brings`, {}, 'The store brings it and gets the delivery charge.')} className={buttonClass('secondary', 'sm')}>Ask the store to bring it</button> : null}
        </div>
      ) : null}
    </div>
  );
}

function ItemsTab({ initial, owner }: { initial: Items; owner: boolean }): React.ReactNode {
  const a = useAdminAction();
  const [data, setData] = useState(initial);
  const [q, setQ] = useState('');
  const [why, setWhy] = useState<Record<number, string>>({});
  const load = async (): Promise<void> => setData(await call<Items>(`/admin/med/items?q=${encodeURIComponent(q.trim())}`));
  const decide = (id: number, ok: boolean): void =>
    void a.run(`i${id}`, async () => {
      await call(`/admin/med/items/${id}/decide`, { method: 'POST', body: { ok, reason: ok ? null : why[id]?.trim() } });
      await load();
    }, ok ? 'Shown to customers.' : 'Hidden; the store sees the reason.');
  return (
    <div className="space-y-3">
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void a.run('q', load);
        }}
      >
        <input aria-label="Medicine, salt or store" placeholder="Medicine, salt or store" className={`${inputCls} max-w-80`} value={q} onChange={(e) => setQ(e.target.value)} />
        <button type="submit" className={buttonClass('secondary', 'sm')}>Search</button>
      </form>
      <p className="text-sm text-ink-2">A medicine the store lists as “no prescription” waits here until you have checked that it may be sold that way. If unsure, ask a pharmacist or the drug inspector.</p>
      <Notice err={a.err} ok={a.ok} />
      {data.items.map((i) => (
        <section key={i.id} className="fb-card space-y-2 p-3 text-base" aria-label={i.name}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p><b>{i.name}</b> · {i.salt} · {i.company} · {i.pack} · ₹{i.price}<span className="block text-sm text-ink-3">{i.storeName} · stock {i.stockQty} · exp {i.expiry} · {i.rxRequired ? 'prescription needed' : 'NO prescription'}{i.reason ? ` · ${i.reason}` : ''}</span></p>
            <Badge tone={i.status === 'PENDING' ? 'warn' : i.status === 'LIVE' ? 'ok' : 'muted'}>{i.status === 'PENDING' ? 'To check' : i.status === 'LIVE' ? 'Shown' : 'Hidden'}</Badge>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {i.status !== 'LIVE' ? <button type="button" disabled={a.busy !== null} onClick={() => decide(i.id, true)} className={buttonClass('primary', 'sm')}>Allow</button> : null}
            {i.status !== 'REJECTED' ? (
              <>
                <input aria-label={`Reason to hide ${i.name}`} placeholder="Reason to hide" maxLength={255} className={`${inputCls} max-w-64`} value={why[i.id] ?? ''} onChange={(e) => setWhy({ ...why, [i.id]: e.target.value })} />
                <button type="button" disabled={a.busy !== null || (why[i.id] ?? '').trim().length < 3} onClick={() => decide(i.id, false)} className={buttonClass('secondary', 'sm')}>Hide</button>
              </>
            ) : null}
            {owner ? <ListedEdit it={{ subject: 'MED_ITEM', id: i.id, name: i.name, price: i.price, stockQty: i.stockQty, rxRequired: i.rxRequired }} a={a} onDone={load} /> : null}
          </div>
        </section>
      ))}
    </div>
  );
}

function Stores({ stores }: { stores: AdminMedStore[] }): React.ReactNode {
  if (!stores.length) return <p className="fb-card p-4 text-base">No medical stores yet. They register from the Medical store page and appear under Partner applications.</p>;
  return stores.map((s) => <Store key={s.id} s={s} />);
}
function Store({ s }: { s: AdminMedStore }): React.ReactNode {
  const a = useAdminAction();
  const [f, setF] = useState({ licenceNo: s.licenceNo, licenceTill: s.licenceTill, pharmacist: s.pharmacist, pharmacistReg: s.pharmacistReg });
  const [why, setWhy] = useState('');
  const save = (blockedReason: string | null, msg: string): void => void a.run('s', () => call(`/admin/med/stores/${s.id}`, { method: 'PUT', body: { ...f, blockedReason } }), msg);
  const field = (k: keyof typeof f, label: string, type = 'text'): React.ReactNode => (
    <label className="block">{label}<input type={type} className={inputCls} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>
  );
  return (
    <section className="fb-card space-y-3 p-4 text-base" aria-label={s.name}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p><b>{s.name}</b>{s.address ? ` · ${s.address}` : ''}<span className="block text-sm text-ink-3">Commission {s.commissionPct}% (change it in Sellers) · delivery ₹{s.deliveryFee}, {s.deliveryMin} min</span></p>
        <Badge tone={s.stopped ? 'warn' : s.isOpen ? 'ok' : 'muted'}>{s.stopped ? 'Stopped' : s.isOpen ? 'Open' : 'Closed by the store'}</Badge>
      </div>
      {s.stopped ? <p className="text-danger">{s.stopped}</p> : null}
      <Notice err={a.err} ok={a.ok} />
      <div className="grid gap-3 sm:grid-cols-2">
        {field('licenceNo', 'Drug licence number')}
        {field('licenceTill', 'Licence valid until', 'date')}
        {field('pharmacist', 'Pharmacist')}
        {field('pharmacistReg', 'Pharmacist registration no.')}
      </div>
      {s.userId ? <AdminKycDocs path={`/admin/sellers/${s.id}/documents`} /> : null}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={a.busy !== null} onClick={() => save(s.blockedReason, 'Saved.')} className={buttonClass('primary', 'sm')}>Save</button>
        {s.blockedReason ? (
          <button type="button" disabled={a.busy !== null} onClick={() => save(null, 'The store is running again.')} className={buttonClass('secondary', 'sm')}>Start again</button>
        ) : (
          <>
            <input aria-label="Reason to stop" placeholder="Reason to stop (the store sees it)" maxLength={255} className={`${inputCls} max-w-72`} value={why} onChange={(e) => setWhy(e.target.value)} />
            <button type="button" disabled={a.busy !== null || why.trim().length < 3} onClick={() => save(why.trim(), 'Stopped. Its medicines are hidden.')} className={buttonClass('danger', 'sm')}>Stop this store</button>
          </>
        )}
      </div>
    </section>
  );
}
