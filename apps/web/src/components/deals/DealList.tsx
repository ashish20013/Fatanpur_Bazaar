import Link from 'next/link';
import type { DealListItem } from '@fb/shared-types';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { deals as nsDeals } from '@/lib/i18n/ns/deals';
import { rides as nsRides } from '@/lib/i18n/ns/rides';

export const dealWhen = (iso: string, lang: Lang): string => new Date(iso).toLocaleString(lang === 'en' ? 'en-IN' : 'hi-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', numberingSystem: 'latn' });

/** v2 P14d — my bookings for later (customer: /mera/rides; rider: /delivery/rides). Nothing when there are none. */
export function DealList({ lang, items, base, title }: { lang: Lang; items: DealListItem[]; base: string; title?: string }): React.ReactNode {
  const { d, r } = pickNs(lang, { d: nsDeals, r: nsRides });
  if (!items.length) return null;
  return (
    <section className="space-y-2" aria-labelledby="deals-h">
      <h2 id="deals-h" className="text-lg font-bold">{title ?? d.mine}</h2>
      <ul className="space-y-2">
        {items.map((v) => (
          <li key={v.dealNumber}>
            <Link href={`${base}/${v.dealNumber}`} className="block min-h-12 rounded border border-line bg-card p-3 text-base no-underline">
              <span className="flex flex-wrap justify-between gap-2">
                <b className="text-ink">
                  {v.vehicle ? r.kind[v.vehicle.kind] : v.work?.title} · {v.otherName}
                  {v.price ? ` · ₹${Number(v.price)}` : ''}
                </b>
                <span className={v.status === 'PAID' || v.status === 'STARTED' ? 'font-semibold text-em-700' : 'text-ink-2'}>{v.work && v.status === 'STARTED' ? d.workStarted : d.status[v.status]}</span>
              </span>
              {v.startsAt ? <span className="block text-ink-2">{dealWhen(v.startsAt, lang)}</span> : null}
              {v.pickup ? (
                <span className="block truncate text-ink-2">
                  {v.pickup.label}
                  {v.drop ? ` → ${v.drop.label}` : ''}
                </span>
              ) : null}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
