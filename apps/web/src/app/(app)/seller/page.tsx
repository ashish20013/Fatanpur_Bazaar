import Link from 'next/link';
import type { ReactNode } from 'react';
import type { SellerHome, SellerTask } from '@fb/shared-types';
import { SellerPanel } from '@/components/seller/SellerPanel';
import { ApiError } from '@/lib/api';
import { authedRaw } from '@/lib/data';
import { dict } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { shopPanel } from '@/lib/i18n/ns/shopPanel';
import { medical as nsMed } from '@/lib/i18n/ns/medical';
import { care as nsCare } from '@/lib/i18n/ns/care';
import { currentLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** v2 P7a — the shop's panel: orders to pack (A41/A55). */
export default async function SellerHomePage({ searchParams }: { searchParams: Promise<{ tab?: string }> }): Promise<ReactNode> {
  const [lang, sp] = await Promise.all([currentLang(), searchParams]);
  const tab = sp.tab === 'items' || sp.tab === 'money' || sp.tab === 'done' ? sp.tab : 'open';
  const t = dict(lang);
  const data = await Promise.all([authedRaw<SellerHome>('/seller/home'), authedRaw<SellerTask[]>('/seller/orders?scope=open')]).catch((e: unknown) => {
    if (e instanceof ApiError && (e.status === 404 || e.status === 403)) return null;
    throw e;
  });
  if (!data) {
    return (
      <div className="fb-card space-y-3 p-5">
        <h1 className="text-xl font-bold">{t.partner.sellerTitle}</h1>
        <p className="text-body text-ink-2">{pickNs(lang, { shopPanel }).shopPanel.noShop}</p>
        <Link href="/mera/help" className="inline-flex h-12 items-center rounded-full bg-em-700 px-5 font-semibold text-white no-underline">
          {lang === 'hi' ? 'कस्टमर केयर से चैट करें' : 'Chat with customer care'}
        </Link>
      </div>
    );
  }
  return (
    <>
      {/* v2 P14g — a medical store has its own desk for medicines */}
      {data[0].medical ? (
        <Link href="/seller/dawa" className="fb-card mb-4 flex min-h-14 items-center justify-between gap-3 border-em-700 p-4 text-body font-bold no-underline">
          {pickNs(lang, { m: nsMed }).m.toPanel}
          <span aria-hidden="true">→</span>
        </Link>
      ) : null}
      {data[0].care ? (
        <Link href="/seller/jaanch" className="fb-card mb-4 flex min-h-14 items-center justify-between gap-3 border-em-700 p-4 text-body font-bold no-underline">
          {data[0].care === 'HOSPITAL' ? pickNs(lang, { m: nsCare }).m.toHosp : pickNs(lang, { m: nsCare }).m.toPanel}
          <span aria-hidden="true">→</span>
        </Link>
      ) : null}
      <SellerPanel lang={lang} initialHome={data[0]} initialOpen={data[1]} initialTab={tab} />
    </>
  );
}
