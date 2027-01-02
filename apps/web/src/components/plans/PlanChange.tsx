'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { PlanChangeQuote, PlanSettle, SubscriptionView } from '@fb/shared-types';
import { call, errText } from '@/lib/client';
import { rupees } from '@/lib/format';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { planEdit as nsEdit } from '@/lib/i18n/ns/planEdit';
import { plans as nsPlans } from '@/lib/i18n/ns/plans';
import { buttonClass } from '../ui';
import { PlanItems, type PlanLine } from './PlanItems';

const ddmm = (d: string | null): string => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : '');

/**
 * C180 — a running plan: change the list, see what it does to the money, save. More than the plan holds → he picks
 * wallet, online, or fewer deliveries. The server counts every figure; `extra` goes back with the save so that a sum
 * that moved meanwhile is shown again instead of being charged.
 */
export function PlanChange({ lang, sub, autoCheck }: { lang: Lang; sub: SubscriptionView; autoCheck: boolean }): React.ReactNode {
  const { e: t, p } = pickNs(lang, { e: nsEdit, p: nsPlans });
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<PlanLine[]>(sub.items);
  const [quote, setQuote] = useState<PlanChangeQuote | null>(null);
  const [settle, setSettle] = useState<PlanSettle>('NONE');
  const [ways, setWays] = useState<{ wallet: string; online: boolean }>({ wallet: '0', online: false });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const base = `/users/me/plans/${sub.subNumber}`;
  const changed = JSON.stringify(items.map((i) => [i.productId, i.quantity])) !== JSON.stringify(sub.items.map((i) => [i.productId, i.quantity]));

  useEffect(() => {
    if (!open) return;
    void Promise.all([call<{ balance: string }>('/users/me/wallet'), call<{ gateway: boolean }>('/payments/methods')]).then(([w, m]) => setWays({ wallet: w.balance, online: m.gateway }), () => undefined);
  }, [open]);
  useEffect(() => {
    setQuote(null);
    if (!open || !items.length || !changed) return;
    let live = true;
    const h = setTimeout(() => {
      call<PlanChangeQuote>(`${base}/items/quote`, { method: 'POST', body: { items: items.map((i) => ({ productId: i.productId, quantity: i.quantity })) } }).then(
        (r) => {
          if (!live) return;
          setMsg(null);
          setQuote(r);
          setSettle('NONE');
        },
        (e) => live && setMsg({ ok: false, text: errText(e, lang) }),
      );
    }, 300);
    return () => {
      live = false;
      clearTimeout(h);
    };
  }, [open, items, changed, base, lang]);
  useEffect(() => {
    if (autoCheck && sub.pendingChange) void check();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoCheck]);

  const goPay = async (number: string): Promise<void> => {
    const r = await call<{ paymentSessionId: string; mode: string }>(`/users/me/plan-changes/${number}/pay`, { method: 'POST', body: {} });
    router.push(`/pay/s?sid=${encodeURIComponent(r.paymentSessionId)}&m=${r.mode === 'PROD' ? 'p' : 't'}&o=${encodeURIComponent(sub.subNumber)}`);
  };
  const act = async (fn: () => Promise<void>): Promise<void> => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
    } catch (e) {
      setMsg({ ok: false, text: errText(e, lang) });
    } finally {
      setBusy(false);
    }
  };
  const check = (): Promise<void> =>
    act(async () => {
      const r = await call<SubscriptionView>(`${base}/check`, { method: 'POST', body: {} });
      if (!r.pendingChange) {
        setItems(r.items);
        router.refresh();
      }
    });
  const save = (): Promise<void> =>
    act(async () => {
      if (!quote) return;
      const r = await call<{ subscription: SubscriptionView; payChange: string | null }>(`${base}/items`, { method: 'POST', body: { items: items.map((i) => ({ productId: i.productId, quantity: i.quantity })), settle: Number(quote.extra) > 0 ? settle : 'NONE', extra: quote.extra } });
      if (r.payChange) return goPay(r.payChange);
      setItems(r.subscription.items);
      setOpen(false);
      setMsg({ ok: true, text: t.saved });
      router.refresh();
    });

  const extra = Number(quote?.extra ?? 0);
  const ways3: { key: PlanSettle; text: string; off?: boolean }[] = quote
    ? [
        { key: 'WALLET', text: t.wallet(rupees(ways.wallet)), off: Number(ways.wallet) < extra },
        { key: 'ONLINE', text: ways.online ? t.online : `${t.online} — ${p.payOff}`, off: !ways.online },
        { key: 'FEWER', text: quote.fewer ? t.fewer(quote.fewer) : t.noFewer, off: !quote.fewer },
      ]
    : [];
  return (
    <section className="fb-card space-y-3 p-4">
      <p className="text-base">{t.balance}: <span className="fb-price">{rupees(sub.balance)}</span></p>
      {sub.pendingChange && !open ? (
        <div className="space-y-2 rounded-lg bg-au-50 p-3">
          <p className="text-base font-semibold">{t.pending(rupees(sub.pendingChange.extra))}</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} onClick={() => void act(() => goPay(sub.pendingChange!.number))} className={buttonClass('primary', 'md')}>{t.payNow}</button>
            <button type="button" disabled={busy} onClick={() => void check()} className={buttonClass('secondary', 'md')}>{t.check}</button>
          </div>
        </div>
      ) : null}
      {msg ? <p role={msg.ok ? 'status' : 'alert'} className={`text-base font-semibold ${msg.ok ? 'text-em-700' : 'text-danger'}`}>{msg.text}</p> : null}
      {!open ? (
        <button type="button" onClick={() => { setMsg(null); setItems(sub.items); setOpen(true); }} className={buttonClass('secondary', 'md')}>{t.change}</button>
      ) : (
        <>
          <p className="text-base text-ink-2">{t.lead} {t.leadRunning}</p>
          <PlanItems lang={lang} items={items} onChange={setItems} />
          {quote ? (
            <div className="space-y-2 rounded-lg bg-paper-2 p-3">
              <p className="text-base">{t.per}: <span className="fb-price text-lg">{rupees(quote.perDelivery)}</span>{quote.nextDate ? ` · ${t.from(ddmm(quote.nextDate))}` : ''}</p>
              {extra === 0 ? (
                Number(quote.leftAtEnd) > 0 ? <p className="text-base font-semibold text-em-700">{t.back(rupees(quote.leftAtEnd))}</p> : null
              ) : (
                <fieldset className="space-y-2">
                  <legend className="mb-2 text-base font-semibold">{t.need(rupees(quote.extra), quote.remaining)}</legend>
                  {ways3.map((w) => (
                    <label key={w.key} className={`flex min-h-12 items-center gap-3 rounded-lg border bg-card px-3 py-2 text-base ${settle === w.key ? 'border-em-700' : 'border-line-2'} ${w.off ? 'text-ink-3' : 'cursor-pointer'}`}>
                      <input type="radio" name="settle" disabled={w.off} checked={settle === w.key} onChange={() => setSettle(w.key)} className="h-5 w-5 accent-em-700" />
                      {w.text}
                    </label>
                  ))}
                </fieldset>
              )}
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy || !quote || (extra > 0 && settle === 'NONE')} onClick={() => void save()} className={buttonClass('primary', 'md')}>{t.save}</button>
            <button type="button" onClick={() => { setOpen(false); setMsg(null); }} className={buttonClass('ghost', 'md')}>{t.close}</button>
          </div>
        </>
      )}
    </section>
  );
}
