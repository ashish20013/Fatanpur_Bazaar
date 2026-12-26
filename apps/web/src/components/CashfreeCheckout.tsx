'use client';

import { useEffect, useState } from 'react';

type CashfreeFactory = (o: { mode: 'sandbox' | 'production' }) => { checkout: (o: { paymentSessionId: string; redirectTarget: '_self' }) => Promise<unknown> };

/**
 * v2 P4 — hands the customer to Cashfree's own payment page. Their script loads only here (never on
 * the home page), and only the session id leaves our site — amount and order come from our server.
 */
export function CashfreeCheckout({ sid, live, opening, failed }: { sid: string; live: boolean; opening: string; failed: string }): React.ReactNode {
  const [err, setErr] = useState(false);
  useEffect(() => {
    const go = (): void => {
      const Cf = (window as unknown as { Cashfree?: CashfreeFactory }).Cashfree;
      if (!Cf) return setErr(true);
      Cf({ mode: live ? 'production' : 'sandbox' })
        .checkout({ paymentSessionId: sid, redirectTarget: '_self' })
        .catch(() => setErr(true));
    };
    // a script that never answers (bad network) must not leave him staring at "opening…" forever
    const slow = window.setTimeout(() => setErr(true), 20_000);
    const goOnce = (): void => {
      window.clearTimeout(slow);
      go();
    };
    if ((window as unknown as { Cashfree?: unknown }).Cashfree) return goOnce();
    const s = document.createElement('script');
    s.src = 'https://sdk.cashfree.com/js/v3/cashfree.js';
    s.async = true;
    s.onload = goOnce;
    s.onerror = () => {
      window.clearTimeout(slow);
      setErr(true);
    };
    document.head.appendChild(s);
    return () => window.clearTimeout(slow);
  }, [sid, live]);
  return <p role="status" className={`text-lg ${err ? 'text-danger' : 'text-ink-2'}`}>{err ? failed : opening}</p>;
}
