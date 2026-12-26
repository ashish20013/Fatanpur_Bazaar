'use client';

import { useState } from 'react';
import type { PayoutBank, PayoutDue, PayoutMethod, PayoutRecord } from '@fb/shared-types';
import { call, errText } from '@/lib/client';
import { buttonClass } from '../ui';

const istToday = (): string => new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 10);
const when = (iso: string | null): string => (iso ? new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }) : '—');

/**
 * v2 P7b — "भेजना बाकी" + "भेज दिया" (A41, C146). The owner pays from the bank himself; this records it.
 * A shop is paid its whole due at once (the server refuses any other amount); a rider up to the wallet balance.
 */
export function PayoutsBoard({ initialDue, initialHistory }: { initialDue: PayoutDue[]; initialHistory: PayoutRecord[] }): React.ReactNode {
  const [due, setDue] = useState(initialDue);
  const [hist, setHist] = useState(initialHistory);
  const [open, setOpen] = useState<string | null>(null);
  const [form, setForm] = useState({ amount: '', method: 'BANK' as PayoutMethod, reference: '', paidOn: istToday(), note: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [banks, setBanks] = useState<Record<number, PayoutBank>>({});
  const showBank = async (id: number): Promise<void> => {
    try {
      const b = await call<PayoutBank>(`/admin/payouts/bank/${id}`);
      setBanks((x) => ({ ...x, [id]: b }));
    } catch (e) {
      setErr(errText(e, 'en'));
    }
  };

  const reload = async (): Promise<void> => {
    const [d, h] = await Promise.all([call<PayoutDue[]>('/admin/payouts/due'), call<PayoutRecord[]>('/admin/payouts')]);
    setDue(d);
    setHist(h);
  };
  const start = (d: PayoutDue): void => {
    setOpen(`${d.party}:${d.partyId}`);
    setForm({ amount: d.due, method: 'BANK', reference: '', paidOn: istToday(), note: '' });
    setErr(null);
    setDone(null);
  };
  const submit = async (d: PayoutDue): Promise<void> => {
    setBusy(true);
    setErr(null);
    try {
      const r = await call<PayoutRecord>('/admin/payouts', {
        method: 'POST',
        body: { party: d.party, partyId: d.partyId, amount: form.amount, method: form.method, reference: form.reference || undefined, paidOn: form.paidOn, note: form.note || undefined },
      });
      setDone(`Recorded ₹${r.amount} to ${r.name}. They have been told.`);
      setOpen(null);
      await reload();
    } catch (e) {
      setErr(errText(e, 'en'));
    } finally {
      setBusy(false);
    }
  };

  const total = due.reduce((a, d) => a + Number(d.due), 0);
  const field = 'h-12 w-full rounded border border-line-2 bg-card px-3 text-body';
  return (
    <div className="space-y-5">
      {done ? <p role="status" className="fb-card bg-em-50 p-3 text-base text-em-700">{done}</p> : null}
      <section className="space-y-2">
        <h2 className="text-lg font-bold">
          To pay <span className="tabular-nums">(₹{total.toFixed(2)})</span>
        </h2>
        {due.length === 0 ? (
          <p className="fb-card p-4 text-base text-ink-2">Nothing waiting. Shops are added when their orders are delivered; riders when they earn.</p>
        ) : (
          <ul className="space-y-2">
            {due.map((d) => {
              const k = `${d.party}:${d.partyId}`;
              const badge = d.level === 'ALERT' ? 'bg-danger text-white' : d.level === 'REMIND' ? 'bg-au-50 text-au-700' : 'bg-paper-2 text-ink-2';
              return (
                <li key={k} className={`fb-card space-y-3 p-4 ${d.level === 'ALERT' ? 'ring-2 ring-danger' : ''}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold">
                        {d.name} <span className="text-sm font-normal text-ink-3">· {d.party === 'SELLER' ? 'Shop' : 'Rider'}</span>
                      </p>
                      <p className="text-sm text-ink-3">
                        {d.entries} {d.party === 'SELLER' ? 'orders' : 'deliveries'} · oldest {when(d.oldestAt)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className={`rounded-full px-3 py-1 text-sm font-semibold ${badge}`}>{d.hours} h</span>
                      <span className="text-lg font-bold tabular-nums">₹{d.due}</span>
                    </div>
                  </div>
                  {d.party === 'SELLER' ? (
                    banks[d.partyId] ? (
                      <p className="rounded bg-paper px-3 py-2 text-base">
                        <span className="font-semibold">{banks[d.partyId]!.holder}</span> · A/c <span className="tabular-nums">{banks[d.partyId]!.account}</span> · IFSC {banks[d.partyId]!.ifsc}
                      </p>
                    ) : d.bank ? (
                      <p className="text-sm text-ink-2">
                        Bank {d.bank.ifsc} · ••{d.bank.last4}{' '}
                        <button type="button" onClick={() => void showBank(d.partyId)} className="font-semibold text-em-700 underline">
                          Show full account (recorded)
                        </button>
                      </p>
                    ) : (
                      <p className="text-sm text-danger">No bank account on file — ask the shop.</p>
                    )
                  ) : null}
                  {open === k ? (
                    <form
                      className="grid gap-3 sm:grid-cols-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void submit(d);
                      }}
                    >
                      <label className="space-y-1 text-sm">
                        <span>Amount (₹)</span>
                        <input className={field} inputMode="decimal" value={form.amount} readOnly={d.party === 'SELLER'} onChange={(e) => setForm({ ...form, amount: e.target.value })} required />
                      </label>
                      <label className="space-y-1 text-sm">
                        <span>How</span>
                        <select className={field} value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value as PayoutMethod })}>
                          <option value="BANK">Bank transfer</option>
                          <option value="UPI">UPI</option>
                          <option value="CASH">Cash</option>
                        </select>
                      </label>
                      <label className="space-y-1 text-sm">
                        <span>UTR / reference {form.method === 'CASH' ? '(optional)' : ''}</span>
                        <input className={field} value={form.reference} maxLength={80} required={form.method !== 'CASH'} minLength={form.method === 'CASH' ? 0 : 4} onChange={(e) => setForm({ ...form, reference: e.target.value })} />
                      </label>
                      <label className="space-y-1 text-sm">
                        <span>Paid on</span>
                        <input className={field} type="date" max={istToday()} value={form.paidOn} onChange={(e) => setForm({ ...form, paidOn: e.target.value })} required />
                      </label>
                      <label className="space-y-1 text-sm sm:col-span-2">
                        <span>Note (optional)</span>
                        <input className={field} value={form.note} maxLength={255} onChange={(e) => setForm({ ...form, note: e.target.value })} />
                      </label>
                      {err ? <p role="alert" className="text-base text-danger sm:col-span-2">{err}</p> : null}
                      <div className="flex flex-wrap gap-2 sm:col-span-2">
                        <button type="submit" disabled={busy} className={buttonClass('primary', 'md')}>
                          Paid — record it (भेज दिया)
                        </button>
                        <button type="button" onClick={() => setOpen(null)} className={buttonClass('ghost', 'md')}>
                          Cancel
                        </button>
                      </div>
                      <p className="text-sm text-ink-3 sm:col-span-2">First send the money from your bank, then record it here. This cannot be undone — a mistake is fixed with a new entry.</p>
                    </form>
                  ) : (
                    <button type="button" onClick={() => start(d)} className={buttonClass('secondary', 'sm')}>
                      I have paid this
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <section className="space-y-2">
        <h2 className="text-lg font-bold">Paid</h2>
        {hist.length === 0 ? (
          <p className="fb-card p-4 text-base text-ink-2">No payments recorded yet.</p>
        ) : (
          <div className="fb-card overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-ink-3">
                <tr>
                  <th className="p-3">Date</th>
                  <th className="p-3">To</th>
                  <th className="p-3 text-right">Amount</th>
                  <th className="p-3">How</th>
                  <th className="p-3">UTR</th>
                  <th className="p-3">By</th>
                </tr>
              </thead>
              <tbody>
                {hist.map((h) => (
                  <tr key={h.id} className="border-t border-line">
                    <td className="p-3 whitespace-nowrap">{h.paidOn}</td>
                    <td className="p-3">
                      {h.name} <span className="text-ink-3">· {h.party === 'SELLER' ? 'Shop' : 'Rider'}</span>
                    </td>
                    <td className="p-3 text-right font-semibold tabular-nums">₹{h.amount}</td>
                    <td className="p-3">{h.method}</td>
                    <td className="p-3 break-all">{h.reference ?? '—'}</td>
                    <td className="p-3">{h.paidBy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
