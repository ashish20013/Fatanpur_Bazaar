import Link from 'next/link';
import type { ReactNode } from 'react';
import { sayStamp, type DealListItem, type RideView } from '@fb/shared-types';
import { DealList } from '@/components/deals/DealList';
import { authed } from '@/lib/data';
import { pickNs } from '@/lib/i18n/pick';
import { rides as nsRides } from '@/lib/i18n/ns/rides';
import { currentLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** v2 P10b — the customer's rides. */
export default async function Page(): Promise<ReactNode> {
  const [lang, list, later] = await Promise.all([currentLang(), authed<RideView[]>('/rides/mine').catch(() => [] as RideView[]), authed<DealListItem[]>('/deals/mine').catch(() => [] as DealListItem[])]);
  const r = pickNs(lang, { r: nsRides }).r;
  return (
    <div className="mx-auto max-w-lg space-y-3 px-4 py-4">
      <h1 className="text-xl font-bold">{r.mine}</h1>
      <DealList lang={lang} items={later.filter((x) => x.side === 'CUSTOMER' && x.vehicle)} base="/mera/deals" />
      {list.length === 0 && !later.some((x) => x.side === 'CUSTOMER' && x.vehicle) ? (
        <p className="rounded border border-line bg-card p-4 text-base">
          {r.noneMine}{' '}
          <Link href="/sawari" className="font-semibold text-em-700">
            {r.title}
          </Link>
        </p>
      ) : null}
      <ul className="space-y-2">
        {list.map((v) => (
          <li key={v.rideNumber}>
            <Link href={`/mera/rides/${v.rideNumber}`} className="block min-h-12 rounded border border-line bg-card p-3 text-base">
              <span className="flex justify-between gap-2">
                <b>
                  {r.kind[v.kind]} · ₹{v.fare}
                </b>
                <span className="text-ink-2">{r.status[v.status]}</span>
              </span>
              <span className="block truncate text-ink-2">
                {v.pickup.label} → {v.drop.label}
              </span>
              {v.startsAt ? <span className="block">{sayStamp(v.startsAt, lang === 'en' ? 'en' : 'hi')}</span> : null}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
