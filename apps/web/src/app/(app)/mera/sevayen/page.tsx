import Link from 'next/link';
import type { ReactNode } from 'react';
import type { DealListItem } from '@fb/shared-types';
import { DealList } from '@/components/deals/DealList';
import { authed } from '@/lib/data';
import { pickNs } from '@/lib/i18n/pick';
import { work as nsWork } from '@/lib/i18n/ns/work';
import { currentLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** v2 P14e — the customer's service bookings. */
export default async function Page(): Promise<ReactNode> {
  const [lang, all] = await Promise.all([currentLang(), authed<DealListItem[]>('/deals/mine').catch(() => [] as DealListItem[])]);
  const w = pickNs(lang, { w: nsWork }).w;
  const items = all.filter((x) => x.side === 'CUSTOMER' && x.work);
  return (
    <div className="mx-auto max-w-lg space-y-3 px-4 py-4">
      {items.length ? (
        <DealList lang={lang} items={items} base="/mera/deals" title={w.mine} />
      ) : (
        <>
          <h1 className="text-xl font-bold">{w.mine}</h1>
          <p className="rounded border border-line bg-card p-4 text-base">
            {w.noneMine}{' '}
            <Link href="/sevayen" className="font-semibold text-em-700">
              {w.title}
            </Link>
          </p>
        </>
      )}
    </div>
  );
}
