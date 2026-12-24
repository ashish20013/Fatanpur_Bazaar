'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { BulkView } from '@fb/shared-types';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { bulk as nsBulk } from '@/lib/i18n/ns/bulk';
import { Badge, buttonClass } from './ui';

export const BULK_TONE: Record<string, 'ok' | 'warn' | 'danger' | 'muted' | 'info'> = { NEW: 'info', CONTACTED: 'info', QUOTED: 'warn', PAID: 'ok', DONE: 'ok', CANCELLED: 'danger' };

/** v2 P11d (C169) — one big order for the customer: where it stands, the price list, the advance, then the rest at delivery (P11f), cancel before paying. */
export function BulkDetail({ lang, initial, balance, check }: { lang: Lang; initial: BulkView; balance: string; check: boolean }): React.ReactNode {
  const t = pickNs(lang, { b: nsBulk }).b;
  const router = useRouter();
  const [c, setC] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const day = (d: string): string => new Date(`${d}T00:00:00+05:30`).toLocaleDateString(lang === 'hi' ? 'hi-IN-u-nu-latn' : 'en-IN', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Kolkata' });
  const run = async (fn: () => Promise<BulkView | void>): Promise<void> => {
    setBusy(true);
    setErr(null);
    try {
      const r = await fn();
      if (r) setC(r);
    } catch (e) {
      setErr(errText(e, lang));
      // a new price list may have come while he was reading this one
      await call<BulkView>(`/bulk-requests/${initial.number}`).then(setC, () => undefined);
    } finally {
      setBusy(false);
      setSure(false);
    }
  };
  const recheck = (): Promise<void> => run(() => call<BulkView>(`/bulk-requests/${initial.number}/check`, { method: 'POST', body: {} }));
  useEffect(() => {
    if (check && initial.canPay) void recheck();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const amount = c.payAmount ?? '0.00';
  const enough = Number(balance) >= Number(amount);
  const due = Number(c.due) > 0;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold tabular-nums">{c.number}</h1>
        <Badge tone={BULK_TONE[c.status] ?? 'muted'}>{due ? t.advanceIn : t.status[c.status]}</Badge>
      </div>
      <div className="fb-card space-y-1 p-4">
        <p className="text-body font-semibold">{due ? t.advanceWhat(c.due) : t.what[c.status]}</p>
        {c.status === 'NEW' ? <p className="text-base text-em-700">{t.soon(c.contactHours)}</p> : null}
        <p className="text-base text-ink-2">
          {t.occasions[c.occasion]}
          {c.people ? ` · ${t.people2(c.people)}` : ''} · {c.deliveryDate ? `${t.delivery}: ${day(c.deliveryDate)}${c.deliveryTime ? `, ${c.deliveryTime}` : ''}` : `${t.needOn}: ${day(c.needDate)}`}
        </p>
        <p className="text-base text-ink-2">{[c.ship.name, c.ship.line1, c.ship.landmark, c.ship.village].filter(Boolean).join(', ')}</p>
        {c.cancelReason ? <p className="text-base text-ink-3">{c.cancelReason}</p> : null}
      </div>
      <section className="fb-card p-4">
        <h2 className="mb-1 text-lg font-semibold">{c.quoteVersion ? t.finalList : t.yourList}</h2>
        <ul className="divide-y divide-line">
          {c.items.map((i, k) => (
            <li key={k} className="flex justify-between gap-3 py-2 text-base">
              <span className="min-w-0">
                <span className="block font-semibold">{i.name}</span>
                {i.price === null ? null : (
                  <span className="block text-ink-2">
                    {i.quantity} × {i.pack ? `${i.pack} · ` : ''}₹{i.price}
                  </span>
                )}
              </span>
              <span className="shrink-0 text-right tabular-nums">{i.lineTotal === null ? <span className="text-ink-3">{t.weTell}</span> : `₹${i.lineTotal}`}</span>
            </li>
          ))}
        </ul>
        <dl className="space-y-1 border-t border-line pt-2 text-base">
          {Number(c.deliveryFee) > 0 ? (
            <div className="flex justify-between">
              <dt>{t.fee}</dt>
              <dd className="tabular-nums">₹{c.deliveryFee}</dd>
            </div>
          ) : null}
          {Number(c.discount) > 0 ? (
            <div className="flex justify-between text-ok">
              <dt>{t.discount}</dt>
              <dd className="tabular-nums">−₹{c.discount}</dd>
            </div>
          ) : null}
          <div className="flex justify-between text-lg font-bold">
            <dt>{c.finalTotal ? t.total : t.est}</dt>
            <dd className="fb-price">₹{c.finalTotal ?? c.estTotal}</dd>
          </div>
          {c.status === 'QUOTED' && c.advance && c.finalTotal && c.advance !== c.finalTotal ? (
            <>
              <div className="flex justify-between font-semibold text-em-700">
                <dt>{t.advance}</dt>
                <dd className="tabular-nums">₹{c.advance}</dd>
              </div>
              <div className="flex justify-between">
                <dt>{t.rest}</dt>
                <dd className="tabular-nums">₹{(Number(c.finalTotal) - Number(c.advance)).toFixed(2)}</dd>
              </div>
            </>
          ) : null}
          {due ? (
            <div className="flex justify-between font-semibold text-warn">
              <dt>{t.dueNow}</dt>
              <dd className="tabular-nums">₹{c.due}</dd>
            </div>
          ) : null}
        </dl>
        {c.finalTotal ? null : <p className="text-base text-ink-3">{t.estNote}</p>}
        {c.quoteNote ? <p className="mt-2 text-base">{c.quoteNote}</p> : null}
      </section>
      {Number(c.amountPaid) > 0 ? <p className="fb-card p-3 text-base font-semibold text-ok">{t.paid(c.amountPaid)}</p> : null}
      {c.refunds.map((x) => (
        <p key={x.id} className={`fb-card p-3 text-base font-semibold ${x.status === 'SENT' ? 'text-ok' : 'text-warn'}`}>{t.refund(x)}</p>
      ))}
      {c.expired ? <p className="text-base font-semibold text-danger">{t.expired}</p> : null}
      {err ? <p role="alert" className="text-base font-semibold text-danger">{err}</p> : null}
      {c.canPay ? (
        <div className="space-y-2">
          {c.payPart === 'ADVANCE' && c.validUntil ? <p className="text-base text-ink-2">{t.validTill(day(new Date(Date.parse(c.validUntil) + 5.5 * 3_600_000).toISOString().slice(0, 10)))}</p> : null}
          {c.onlineOpen ? (
            <>
              <button
                type="button"
                disabled={busy}
                className={buttonClass('primary', 'lg', true)}
                onClick={() =>
                  void run(async () => {
                    const s = await call<{ paymentSessionId: string; mode: string }>(`/bulk-requests/${c.number}/pay`, { method: 'POST', body: { method: 'ONLINE', version: c.quoteVersion, part: c.payPart } });
                    router.push(`/pay/s?sid=${encodeURIComponent(s.paymentSessionId)}&m=${s.mode === 'PROD' ? 'p' : 't'}&o=${encodeURIComponent(c.number)}`);
                  })
                }
              >
                {t.payOnline(amount)}
              </button>
              <button type="button" disabled={busy} className={buttonClass('ghost', 'md', true)} onClick={() => void recheck()}>
                {t.checkPay}
              </button>
            </>
          ) : null}
          {enough ? (
            <button type="button" disabled={busy} className={buttonClass(c.onlineOpen ? 'secondary' : 'primary', 'lg', true)} onClick={() => void run(() => call<BulkView>(`/bulk-requests/${c.number}/pay`, { method: 'POST', body: { method: 'WALLET', version: c.quoteVersion, part: c.payPart } }))}>
              {t.payWallet(amount)}
            </button>
          ) : Number(balance) > 0 ? (
            <p className="text-base text-ink-2">{t.walletShort(balance)}</p>
          ) : null}
          <p className="text-base text-ink-2">{t.payOther}</p>
        </div>
      ) : null}
      <Link href={`/mera/help?msg=${encodeURIComponent(t.careMsg(c.number))}`} prefetch={false} className={buttonClass('secondary', 'md', true)}>
        {t.care}
      </Link>
      {c.canCancel ? (
        sure ? (
          <div className="flex gap-2">
            <button type="button" disabled={busy} className={buttonClass('danger', 'md', true)} onClick={() => void run(() => call<BulkView>(`/bulk-requests/${c.number}/cancel`, { method: 'POST', body: {} }))}>
              {t.cancelSure}
            </button>
            <button type="button" className={buttonClass('secondary', 'md', true)} onClick={() => setSure(false)}>
              {t.cancelNo}
            </button>
          </div>
        ) : (
          <button type="button" className={buttonClass('ghost', 'md', true)} onClick={() => setSure(true)}>
            {t.cancel}
          </button>
        )
      ) : null}
    </div>
  );
}
