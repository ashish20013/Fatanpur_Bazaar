'use client';

import { useState } from 'react';
import type { BulkAdminView } from '@fb/shared-types';
import { startCall } from '@/lib/call-bus';
import { call } from '@/lib/client';
import { buttonClass } from '../ui';
import { useAdminAction } from './admin-client';
import { Field, Notice, inputCls, textareaCls } from './form-kit';

type Line = { name: string; pack: string; quantity: string; price: string };
const paise = (s: string): number => Math.round((Number(s) || 0) * 100);
const LABEL: Record<string, string> = { NEW: 'New', CONTACTED: 'Talked', QUOTED: 'Price sent', PAID: 'Accepted', DONE: 'Delivered', CANCELLED: 'Cancelled' };

/** v2 P11d (C169) — one big order for staff: talk, price it, take money down, deliver, give money back. The total is the server's. */
export function BulkAdmin({ initial, canVerify, canRefund, canChat }: { initial: BulkAdminView; canVerify: boolean; canRefund: boolean; canChat: boolean }): React.ReactNode {
  const [r, setR] = useState(initial);
  const { busy, err, ok, run } = useAdminAction();
  const [lines, setLines] = useState<Line[]>(r.items.map((i) => ({ name: i.name, pack: i.pack ?? '', quantity: String(i.quantity), price: i.price ?? '' })));
  const [fee, setFee] = useState(r.deliveryFee);
  const [discount, setDiscount] = useState(r.discount);
  // empty = the panel's percent; kept only when somebody typed it
  const [advance, setAdvance] = useState('');
  const [date, setDate] = useState(r.deliveryDate ?? r.needDate);
  const [time, setTime] = useState(r.deliveryTime ?? '');
  const [note, setNote] = useState(r.quoteNote ?? '');
  const [msg, setMsg] = useState('');
  const [reason, setReason] = useState('');
  const [reference, setReference] = useState('');
  const [amount, setAmount] = useState('');
  const [utr, setUtr] = useState<Record<number, string>>({});
  const act = (key: string, path: string, body: unknown, done: string, method: 'POST' | 'PUT' = 'POST'): Promise<unknown> =>
    run(key, async () => setR(await call<BulkAdminView>(path, { method, body })), done);
  const line = (i: number, p: Partial<Line>): void => setLines((ls) => ls.map((l, k) => (k === i ? { ...l, ...p } : l)));
  const total = lines.reduce((s, l) => s + paise(l.price) * (Number(l.quantity) || 0), 0) + paise(fee) - paise(discount);
  const due = Number(r.due) > 0;
  const open = ['NEW', 'CONTACTED', 'QUOTED'].includes(r.status);
  const priced = lines.length > 0 && lines.every((l) => l.name.trim() && Number(l.quantity) > 0 && l.price.trim() !== '' && Number(l.price) >= 0);
  const left = (paise(r.amountPaid) - paise(r.refunded)) / 100;
  const why = reason.trim().length >= 3;

  return (
    <div className="space-y-4">
      <Notice err={err} ok={ok} />
      <section className="fb-card space-y-1 p-4 text-base">
        <h1 className="flex flex-wrap justify-between gap-2 text-xl font-bold">
          <span className="tabular-nums">{r.number}</span>
          <span>{LABEL[r.status]}</span>
        </h1>
        <p>
          {r.occasion} · needed {r.needDate}
          {r.people ? ` · ${r.people} people` : ''} · asked {new Date(r.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })}
        </p>
        <p>
          <b>{r.customerName ?? 'Customer'}</b> · {[r.ship.name, r.ship.line1, r.ship.landmark, r.ship.village].filter(Boolean).join(', ')}
        </p>
        {r.lat && r.lng ? (
          <p>
            <a href={`https://www.openstreetmap.org/?mlat=${r.lat}&mlon=${r.lng}#map=17/${r.lat}/${r.lng}`} target="_blank" rel="noreferrer">
              Open his pin on the map
            </a>
          </p>
        ) : null}
        {r.note ? <p>“{r.note}”</p> : null}
        {r.staffName ? <p className="text-ink-3">With {r.staffName}</p> : null}
        {Number(r.amountPaid) > 0 ? (
          <p className="font-semibold tabular-nums">
            Paid ₹{r.amountPaid} ({r.payMethod}
            {r.payReference ? ` · ${r.payReference}` : ''}
            {r.balanceMethod ? `; the rest ${r.balanceMethod}${r.balanceReference ? ` · ${r.balanceReference}` : ''}` : ''}){due ? ` · still due ₹${r.due}` : ''}{Number(r.refunded) > 0 ? ` · given back ₹${r.refunded}` : ''}
          </p>
        ) : null}
        {r.cancelReason ? <p className="text-danger">{r.cancelReason}</p> : null}
        <details>
          <summary className="min-h-11 cursor-pointer py-2 font-semibold">His own list ({r.asked.length})</summary>
          <ul className="list-disc pl-5">
            {r.asked.map((i, k) => (
              <li key={k}>
                {i.name}
                {i.price === null ? ' — not in our shop' : ` · ${i.quantity} × ${i.pack ?? ''} · ₹${i.price}`}
              </li>
            ))}
          </ul>
        </details>
      </section>

      {canChat ? (
        <section className="fb-card space-y-2 p-4">
          <h2 className="text-lg font-semibold">Talk to him</h2>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={buttonClass('primary', 'md')} onClick={() => startCall({ userId: r.customerId })}>
              Call in the app
            </button>
          </div>
          <Field label="Message (goes to his customer care chat)">
            <textarea className={textareaCls} maxLength={1000} value={msg} onChange={(e) => setMsg(e.target.value)} />
          </Field>
          <button type="button" className={buttonClass('secondary', 'md')} disabled={busy !== null || !msg.trim()} onClick={() => void run('msg', () => call(`/admin/support/users/${r.customerId}/messages`, { method: 'POST', body: { body: msg.trim() } }), 'Message sent').then((x) => x && setMsg(''))}>
            Send message
          </button>
        </section>
      ) : null}
      {r.status === 'NEW' ? (
        <button type="button" className={buttonClass('primary', 'md')} disabled={busy !== null} onClick={() => void act('contacted', `/admin/bulk-requests/${r.number}/contacted`, {}, 'Marked: you have talked to him')}>
          I have talked to him
        </button>
      ) : null}

      {open ? (
        <section className="fb-card space-y-3 p-4">
          <h2 className="text-lg font-semibold">{r.quoteVersion ? `Price list ${r.quoteVersion} is with him — sending again replaces it` : 'Final price'}</h2>
          <ul className="space-y-2">
            {lines.map((l, i) => (
              <li key={i} className="grid grid-cols-2 gap-2 border-b border-line pb-2 sm:grid-cols-[2fr_1fr_80px_110px_auto]">
                <input aria-label={`Item ${i + 1} name`} className={`${inputCls} col-span-2 sm:col-span-1`} maxLength={160} value={l.name} onChange={(e) => line(i, { name: e.target.value })} />
                <input aria-label={`Item ${i + 1} pack`} placeholder="Pack" className={inputCls} maxLength={60} value={l.pack} onChange={(e) => line(i, { pack: e.target.value })} />
                <input aria-label={`Item ${i + 1} count`} inputMode="numeric" className={inputCls} value={l.quantity} onChange={(e) => line(i, { quantity: e.target.value.replace(/\D/g, '').slice(0, 6) })} />
                <input aria-label={`Item ${i + 1} price`} inputMode="decimal" placeholder="₹ each" className={inputCls} value={l.price} onChange={(e) => line(i, { price: e.target.value.replace(/[^\d.]/g, '').slice(0, 10) })} />
                <button type="button" className={buttonClass('ghost', 'sm')} aria-label={`Remove ${l.name}`} onClick={() => setLines((ls) => ls.filter((_, k) => k !== i))}>
                  Remove
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className={buttonClass('secondary', 'sm')} onClick={() => setLines((ls) => [...ls, { name: '', pack: '', quantity: '1', price: '' }])}>
            + Add an item
          </button>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Delivery charge (₹)">
              <input className={inputCls} inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value.replace(/[^\d.]/g, ''))} />
            </Field>
            <Field label="Discount (₹)">
              <input className={inputCls} inputMode="decimal" value={discount} onChange={(e) => setDiscount(e.target.value.replace(/[^\d.]/g, ''))} />
            </Field>
            <Field label="Advance (₹) — empty: the usual percent. The rest is taken at delivery">
              <input className={inputCls} inputMode="decimal" placeholder={r.quoteVersion && r.advance ? `last time ${r.advance}` : 'automatic'} value={advance} onChange={(e) => setAdvance(e.target.value.replace(/[^\d.]/g, ''))} />
            </Field>
            <Field label="Delivery date">
              <input type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} />
            </Field>
            <Field label="Time (as he will read it)">
              <input className={inputCls} maxLength={40} value={time} onChange={(e) => setTime(e.target.value)} />
            </Field>
          </div>
          <Field label="Note for the customer">
            <textarea className={textareaCls} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
          </Field>
          <p className="text-lg font-bold tabular-nums">Total ₹{(total / 100).toFixed(2)}</p>
          {priced ? null : <p className="text-base text-ink-3">Every item needs a name, a count and a price.</p>}
          <button
            type="button"
            className={buttonClass('primary', 'md')}
            disabled={busy !== null || !priced || !date}
            onClick={() =>
              void act(
                'quote',
                `/admin/bulk-requests/${r.number}/quote`,
                { lines: lines.map((l) => ({ name: l.name.trim(), pack: l.pack.trim() || undefined, quantity: Number(l.quantity), price: l.price })), deliveryFee: fee || '0', discount: discount || '0', advance: advance || undefined, deliveryDate: date, deliveryTime: time.trim() || undefined, note: note.trim() || undefined },
                'Price sent to the customer',
                'PUT',
              )
            }
          >
            Send the price
          </button>
        </section>
      ) : (
        <section className="fb-card p-4 text-base">
          <h2 className="text-lg font-semibold">Price list {r.quoteVersion}</h2>
          <ul className="divide-y divide-line">
            {r.items.map((i, k) => (
              <li key={k} className="flex justify-between gap-2 py-1">
                <span>
                  {i.name} · {i.quantity} × {i.pack ?? ''} ₹{i.price}
                </span>
                <span className="tabular-nums">₹{i.lineTotal}</span>
              </li>
            ))}
          </ul>
          {r.finalTotal ? (
            <p className="pt-1 text-lg font-bold tabular-nums">
              Total ₹{r.finalTotal}
              {r.advance !== r.finalTotal ? ` · advance ₹${r.advance}` : ''}
            </p>
          ) : null}
        </section>
      )}

      {r.status === 'QUOTED' && r.finalTotal ? (
        <p className="fb-card p-3 text-base font-semibold tabular-nums">
          With him: advance ₹{r.advance} now, ₹{((paise(r.finalTotal) - paise(r.advance ?? '0')) / 100).toFixed(2)} at delivery
        </p>
      ) : null}
      {r.payPart && canVerify ? (
        <section className="fb-card space-y-2 p-4">
          <h2 className="text-lg font-semibold">{r.payPart === 'ADVANCE' ? 'He paid the advance in cash or by bank' : 'He paid the rest in cash or by bank'}</h2>
          <Field label={`Who took ₹${r.payAmount} / UTR (exactly this amount)`}>
            <input className={inputCls} maxLength={80} value={reference} onChange={(e) => setReference(e.target.value)} />
          </Field>
          <button type="button" className={buttonClass('primary', 'md')} disabled={busy !== null || reference.trim().length < 3} onClick={() => void act('paid', `/admin/bulk-requests/${r.number}/paid-by-hand`, { version: r.quoteVersion, part: r.payPart, reference: reference.trim() }, 'Payment recorded').then(() => setReference(''))}>
            Record ₹{r.payAmount} received
          </button>
        </section>
      ) : null}

      {r.status === 'PAID' ? (
        <section className="fb-card space-y-2 p-4">
          <h2 className="text-lg font-semibold">
            Delivery {r.deliveryDate} {r.deliveryTime ?? ''}
          </h2>
          {due ? <p className="text-base font-semibold text-warn">Take ₹{r.due} at delivery. He can also pay it from his phone{canVerify ? '' : '; cash is recorded by somebody who may verify payments'}. “Delivered” opens after that.</p> : null}
          <button type="button" className={buttonClass('primary', 'md')} disabled={busy !== null || due} onClick={() => void act('done', `/admin/bulk-requests/${r.number}/done`, {}, 'Marked delivered')}>
            Delivered
          </button>
        </section>
      ) : null}

      {r.refunds.length ? (
        <section className="fb-card space-y-3 p-4">
          <h2 className="text-lg font-semibold">Money back</h2>
          {r.refunds.map((x) => {
            const hand = (x.method === 'MANUAL' && x.status === 'PENDING') || x.status === 'FAILED';
            return (
              <div key={x.id} className="space-y-2 border-t border-line pt-3 first:border-0 first:pt-0">
                <p className="text-base">
                  <b className="tabular-nums">₹{x.amount}</b> · {x.method === 'WALLET' ? 'to his wallet' : x.method === 'ONLINE' ? 'to the account he paid from (Cashfree)' : 'by hand (bank / UPI)'} ·{' '}
                  <b className={x.status === 'SENT' ? 'text-ok' : x.status === 'FAILED' ? 'text-danger' : 'text-warn'}>{x.status === 'SENT' ? 'sent' : x.status === 'FAILED' ? 'Cashfree refused' : hand ? 'you must send it' : 'on its way'}</b>
                  {x.reference ? ` · ${x.reference}` : ''}
                </p>
                {hand && canRefund ? (
                  <div className="flex flex-wrap items-end gap-2">
                    {x.status === 'FAILED' ? (
                      <button type="button" className={buttonClass('primary', 'md')} disabled={busy !== null} onClick={() => void act('retry', `/admin/bulk-requests/${r.number}/refunds/${x.id}/retry`, {}, 'Sent to Cashfree again')}>
                        Try Cashfree again
                      </button>
                    ) : null}
                    <Field label={x.status === 'FAILED' ? 'Or sent from the bank: reference (UTR). Check the Cashfree dashboard first' : 'After sending it: bank reference (UTR)'}>
                      <input className={inputCls} maxLength={80} value={utr[x.id] ?? ''} onChange={(e) => setUtr((u) => ({ ...u, [x.id]: e.target.value }))} />
                    </Field>
                    <button type="button" className={buttonClass('secondary', 'md')} disabled={busy !== null || (utr[x.id] ?? '').trim().length < 3} onClick={() => void act('sent', `/admin/bulk-requests/${r.number}/refunds/${x.id}/sent`, { reference: (utr[x.id] ?? '').trim() }, 'Written down — he has been told')}>
                      Sent
                    </button>
                  </div>
                ) : null}
              </div>
            );
          })}
        </section>
      ) : null}

      {r.status !== 'CANCELLED' && (r.status !== 'DONE' || (canRefund && left > 0)) ? (
        <section className="fb-card space-y-2 p-4">
          <h2 className="text-lg font-semibold">Changes</h2>
          <Field label="Reason (the customer reads it)">
            <input className={inputCls} maxLength={255} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          {r.status === 'QUOTED' || r.status === 'PAID' ? (
            <div className="flex flex-wrap items-end gap-2">
              <Field label="New delivery date">
                <input type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} />
              </Field>
              <Field label="Time">
                <input className={inputCls} maxLength={40} value={time} onChange={(e) => setTime(e.target.value)} />
              </Field>
              <button type="button" className={buttonClass('secondary', 'md')} disabled={busy !== null || !why || !date} onClick={() => void act('move', `/admin/bulk-requests/${r.number}/delivery`, { deliveryDate: date, deliveryTime: time.trim() || undefined, reason: reason.trim() }, 'Delivery changed', 'PUT')}>
                Change delivery
              </button>
            </div>
          ) : null}
          {canRefund && left > 0 ? (
            <div className="flex flex-wrap items-end gap-2">
              <Field label={`Give back a part (up to ₹${left.toFixed(2)}, the way it came)`}>
                <input className={inputCls} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^\d.]/g, ''))} />
              </Field>
              <button type="button" className={buttonClass('secondary', 'md')} disabled={busy !== null || !why || !(Number(amount) > 0)} onClick={() => void act('refund', `/admin/bulk-requests/${r.number}/refund`, { amount, reason: reason.trim() }, 'Going back the way it came — see “Money back”').then((x) => x !== null && setAmount(''))}>
                Give back
              </button>
            </div>
          ) : null}
          {r.status !== 'DONE' && (left <= 0 || canRefund) ? (
            <button type="button" className={buttonClass('danger', 'md')} disabled={busy !== null || !why} onClick={() => void act('cancel', `/admin/bulk-requests/${r.number}/cancel`, { reason: reason.trim() }, left > 0 ? 'Cancelled — see “Money back” below' : 'Cancelled')}>
              {left > 0 ? `Cancel and give back ₹${left.toFixed(2)}` : 'Cancel this order'}
            </button>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}
