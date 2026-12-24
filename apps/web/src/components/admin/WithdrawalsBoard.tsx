'use client';

import { useState } from 'react';
import type { WithdrawalView } from '@fb/shared-types';
import { call, errText } from '@/lib/client';
import { buttonClass } from '../ui';

type Dest = { method: 'BANK'; holder: string; account: string; ifsc: string } | { method: 'UPI'; holder: string; upi: string };
const when = (iso: string | null): string => (iso ? new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }) : '—');
const DONE = { PAID: 'Sent', REJECTED: 'Refused — back in the wallet', CANCELLED: 'Taken back by the customer', REQUESTED: '' } as const;

/** C181 — customers who want wallet money in their bank. The money already left the wallet; the owner sends it and records it. */
export function WithdrawalsBoard({ initialOpen, initialDone }: { initialOpen: WithdrawalView[]; initialDone: WithdrawalView[] }): React.ReactNode {
  const [list, setList] = useState(initialOpen);
  const [done, setDone] = useState(initialDone);
  const [dest, setDest] = useState<Record<string, Dest>>({});
  const [text, setText] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const act = async (fn: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
    } catch (e) {
      setMsg({ ok: false, text: errText(e, 'en') });
    } finally {
      setBusy(false);
    }
  };
  const close = (w: WithdrawalView, paid: boolean): Promise<void> =>
    act(async () => {
      const v = (text[w.number] ?? '').trim();
      await call(`/admin/withdrawals/${w.number}/${paid ? 'paid' : 'reject'}`, { method: 'POST', body: paid ? { reference: v } : { reason: v } });
      const [a, b] = await Promise.all([call<WithdrawalView[]>('/admin/withdrawals'), call<WithdrawalView[]>('/admin/withdrawals?done=1')]);
      setList(a);
      setDone(b);
      setMsg({ ok: true, text: paid ? `Recorded ₹${w.amount}. The customer has been told.` : `₹${w.amount} is back in the customer's wallet.` });
    });
  return (
    <div className="space-y-5">
      {msg ? <p role={msg.ok ? 'status' : 'alert'} className={`fb-card p-3 text-base font-semibold ${msg.ok ? 'text-em-700' : 'text-danger'}`}>{msg.text}</p> : null}
      <section className="space-y-2">
        <h2 className="text-lg font-bold">To send <span className="tabular-nums">(₹{list.reduce((a, x) => a + Number(x.amount), 0).toFixed(2)})</span></h2>
        {list.length ? (
          <ul className="space-y-2">
            {list.map((w) => {
              const d = dest[w.number];
              const v = (text[w.number] ?? '').trim();
              return (
                <li key={w.number} className="fb-card space-y-3 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold">{w.customer?.name ?? `Customer ${w.customer?.id ?? ''}`}</p>
                      <p className="text-sm text-ink-3">{w.number} · {when(w.createdAt)}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`rounded-full px-3 py-1 text-sm font-semibold ${(w.waitingHours ?? 0) >= 48 ? 'bg-danger text-white' : (w.waitingHours ?? 0) >= 24 ? 'bg-au-50 text-au-700' : 'bg-paper-2 text-ink-2'}`}>{w.waitingHours} h</span>
                      <span className="text-lg font-bold tabular-nums">₹{w.amount}</span>
                    </div>
                  </div>
                  {d ? (
                    <p className="rounded bg-paper px-3 py-2 text-base">
                      <span className="font-semibold">{d.holder}</span> · {d.method === 'BANK' ? <>A/c <span className="tabular-nums">{d.account}</span> · IFSC {d.ifsc}</> : <>UPI <span className="break-all">{d.upi}</span></>}
                    </p>
                  ) : (
                    <button type="button" disabled={busy} onClick={() => void act(async () => { const x = await call<Dest>(`/admin/withdrawals/${w.number}/account`); setDest((o) => ({ ...o, [w.number]: x })); })} className={buttonClass('secondary', 'md')}>
                      {w.hint} — show full account
                    </button>
                  )}
                  <label className="block space-y-1 text-sm">
                    <span>UTR / reference after sending — or the reason if you cannot send it</span>
                    <input value={text[w.number] ?? ''} maxLength={80} onChange={(e) => setText({ ...text, [w.number]: e.target.value })} className="h-12 w-full rounded border border-line-2 bg-card px-3 text-body" />
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" disabled={busy || v.length < 4} onClick={() => void close(w, true)} className={buttonClass('primary', 'md')}>Sent — record it (भेज दिया)</button>
                    <button type="button" disabled={busy || v.length < 3} onClick={() => void close(w, false)} className={buttonClass('ghost', 'md')}>Cannot send — back to wallet</button>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="fb-card p-4 text-base text-ink-2">Nobody is waiting.</p>
        )}
      </section>
      <section className="space-y-2">
        <h2 className="text-lg font-bold">Done</h2>
        {done.length ? (
          <ul className="fb-card divide-y divide-line px-4">
            {done.map((w) => (
              <li key={w.number} className="flex flex-wrap justify-between gap-2 py-2 text-base">
                <span>{w.customer?.name ?? w.customer?.id} · {DONE[w.status]}<span className="block text-sm text-ink-3">{w.number} · {when(w.handledAt)} · {w.hint}{w.reference ? ` · UTR ${w.reference}` : ''}{w.note ? ` · ${w.note}` : ''}</span></span>
                <span className="font-semibold tabular-nums">₹{w.amount}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="fb-card p-4 text-base text-ink-2">Nothing yet.</p>
        )}
      </section>
    </div>
  );
}
