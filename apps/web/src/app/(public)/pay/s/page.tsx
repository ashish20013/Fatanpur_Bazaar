import Link from 'next/link';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { CashfreeCheckout } from '@/components/CashfreeCheckout';
import { buttonClass } from '@/components/ui';
import { dict } from '@/lib/i18n';
import { currentLang } from '@/lib/session';

export const metadata: Metadata = { title: 'भुगतान — फतनपुर बाज़ार', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

const SID = /^session_[A-Za-z0-9_-]{8,600}$/;
const ORDER = /^FB-\d{8}-\d{4,6}$/;

/** v2 P4 — opens Cashfree's page for a payment session (web checkout and the Android app both come here). */
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }): Promise<ReactNode> {
  const sp = await searchParams;
  const lang = await currentLang();
  const t = dict(lang);
  const sid = sp.sid && SID.test(sp.sid) ? sp.sid : null;
  const order = sp.o && ORDER.test(sp.o) ? sp.o : null;
  // v2 P9d-2 — a doctor consultation pays through the same page
  const consult = sp.o && /^DC-\d{8}-\d{4,6}$/.test(sp.o) ? sp.o : null;
  // v2 P10b — a ride (RD-…) too
  const ride = sp.o && /^RD-\d{8}-\d{4,6}$/.test(sp.o) ? sp.o : null;
  // v2 P11d — a big order (BK-…)
  const bulk = sp.o && /^BK-\d{8}-\d{4,6}$/.test(sp.o) ? sp.o : null;
  const plan = sp.o && /^SUB-\d{8}-\d{4,6}$/.test(sp.o) ? sp.o : null;
  return (
    <div className="mx-auto max-w-lg space-y-4 px-4 py-10 text-center">
      <h1 className="fb-display text-2xl">{t.checkout.online}</h1>
      {sid ? <CashfreeCheckout sid={sid} live={sp.m === 'p'} opening={t.checkout.opening} failed={t.pay.failed} /> : <p className="text-lg text-danger">{t.pay.bad}</p>}
      {order ? (
        <Link href={`/mera/order/${order}?check=1`} className={buttonClass('secondary', 'md')}>
          {t.pay.seeOrder}
        </Link>
      ) : null}
      {consult ? (
        <Link href={`/mera/consultations/${consult}?check=1`} className={buttonClass('secondary', 'md')}>
          {t.pay.seeOrder}
        </Link>
      ) : null}
      {bulk ? (
        <Link href={`/mera/bada-order/${bulk}?check=1`} className={buttonClass('secondary', 'md')}>
          {t.pay.seeOrder}
        </Link>
      ) : null}
      {plan ? (
        <Link href={`/mera/plans/${plan}?check=1`} className={buttonClass('secondary', 'md')}>
          {t.pay.seeOrder}
        </Link>
      ) : null}
      {ride ? (
        <Link href={`/mera/rides/${ride}?check=1`} className={buttonClass('secondary', 'md')}>
          {t.pay.seeOrder}
        </Link>
      ) : null}
    </div>
  );
}
