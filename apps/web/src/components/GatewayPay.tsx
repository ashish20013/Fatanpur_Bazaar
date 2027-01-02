'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { call } from '@/lib/client';
import { buttonClass } from './ui';

type Strings = { pending: string; checking: string; payAgain: string; checkAgain: string; failed: string };

/**
 * v2 P4 — an online order still waiting for its money. "Check" asks OUR server, which asks Cashfree;
 * the page never decides "paid" itself. "Pay again" opens the same Cashfree order once more.
 */
export function GatewayPay({ orderNumber, autoCheck, s }: { orderNumber: string; autoCheck: boolean; s: Strings }): React.ReactNode {
  const router = useRouter();
  const [busy, setBusy] = useState<'check' | 'pay' | null>(autoCheck ? 'check' : null);
  const [err, setErr] = useState(false);
  const check = useCallback(async () => {
    setBusy('check');
    try {
      const r = await call<{ paymentStatus: string }>(`/payments/gateway/check/${orderNumber}`, { method: 'POST', body: {} });
      if (r.paymentStatus === 'PAID') router.refresh();
    } catch {
      /* the button stays; nothing is claimed */
    } finally {
      setBusy(null);
    }
  }, [orderNumber, router]);
  useEffect(() => {
    if (autoCheck) void check();
  }, [autoCheck, check]);
  const payAgain = async (): Promise<void> => {
    setBusy('pay');
    setErr(false);
    try {
      const r = await call<{ paymentSessionId: string; mode: string }>(`/payments/gateway/session/${orderNumber}`, { method: 'POST', body: {} });
      router.push(`/pay/s?sid=${encodeURIComponent(r.paymentSessionId)}&m=${r.mode === 'PROD' ? 'p' : 't'}&o=${encodeURIComponent(orderNumber)}`);
    } catch {
      await check(); // perhaps he has paid already: then the page reloads as paid
      setErr(true);
    }
  };
  return (
    <section className="fb-card space-y-3 border-au-300 bg-au-50 p-4">
      <p className="text-lg font-semibold">{busy === 'check' ? s.checking : s.pending}</p>
      {err ? <p role="alert" className="text-base text-danger">{s.failed}</p> : null}
      <div className="flex flex-wrap gap-2">
        <button type="button" disabled={busy !== null} onClick={() => void payAgain()} className={buttonClass('primary', 'md')}>
          {s.payAgain}
        </button>
        <button type="button" disabled={busy !== null} onClick={() => void check()} className={buttonClass('secondary', 'md')}>
          {s.checkAgain}
        </button>
      </div>
    </section>
  );
}
