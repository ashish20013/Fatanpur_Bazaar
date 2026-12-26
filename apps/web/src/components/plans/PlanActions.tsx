'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import type { SubscriptionView } from '@fb/shared-types';
import { call, errText } from '@/lib/client';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { plans as nsPlans } from '@/lib/i18n/ns/plans';
import { buttonClass } from '../ui';

/** v2 P5d — pay (Cashfree), "paid? check" (asks OUR server, which asks the gateway) and stop the plan. */
export function PlanActions({ lang, sub, autoCheck }: { lang: Lang; sub: SubscriptionView; autoCheck: boolean }): React.ReactNode {
  const t = pickNs(lang, { plans: nsPlans }).plans;
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const base = `/users/me/plans/${sub.subNumber}`;
  const check = useCallback(async () => {
    setBusy('check');
    try {
      const r = await call<SubscriptionView>(`${base}/check`, { method: 'POST', body: {} });
      if (r.status !== sub.status) router.refresh();
    } catch {
      /* nothing is claimed */
    } finally {
      setBusy(null);
    }
  }, [base, router, sub.status]);
  useEffect(() => {
    if (autoCheck && sub.status === 'PENDING_PAYMENT') void check();
  }, [autoCheck, check, sub.status]);

  const pay = async (): Promise<void> => {
    setBusy('pay');
    setMsg(null);
    try {
      const m = await call<{ gateway: boolean }>('/payments/methods');
      if (!m.gateway) throw new Error('online payment off');
      const r = await call<{ paymentSessionId: string; mode: string }>(`${base}/pay`, { method: 'POST', body: {} });
      router.push(`/pay/s?sid=${encodeURIComponent(r.paymentSessionId)}&m=${r.mode === 'PROD' ? 'p' : 't'}&o=${encodeURIComponent(sub.subNumber)}`);
    } catch {
      setMsg(t.payOff);
      setBusy(null);
    }
  };
  const cancel = async (): Promise<void> => {
    const reason = window.prompt(t.cancelAsk);
    if (!reason || reason.trim().length < 2) return;
    setBusy('cancel');
    setMsg(null);
    try {
      await call(`${base}/cancel`, { method: 'POST', body: { reason: reason.trim() } });
      setMsg(t.cancelled);
      router.refresh();
    } catch (e) {
      setMsg(errText(e, lang));
    } finally {
      setBusy(null);
    }
  };

  if (sub.status !== 'PENDING_PAYMENT' && sub.status !== 'ACTIVE') return msg ? <p role="status" className="text-base font-semibold">{msg}</p> : null;
  return (
    <div className="space-y-2">
      {msg ? <p role="status" className="text-base font-semibold">{msg}</p> : null}
      <div className="flex flex-wrap gap-2">
        {sub.status === 'PENDING_PAYMENT' ? (
          <>
            <button type="button" disabled={busy !== null} onClick={() => void pay()} className={buttonClass('primary', 'md')}>{t.pay}</button>
            <button type="button" disabled={busy !== null} onClick={() => void check()} className={buttonClass('secondary', 'md')}>{t.check}</button>
          </>
        ) : null}
        <button type="button" disabled={busy !== null} onClick={() => void cancel()} className={buttonClass('secondary', 'md')}>{t.cancel}</button>
      </div>
    </div>
  );
}
