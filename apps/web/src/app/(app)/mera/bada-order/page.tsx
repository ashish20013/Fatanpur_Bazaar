import Link from 'next/link';
import type { ReactNode } from 'react';
import type { BulkListRow } from '@fb/shared-types';
import { BULK_TONE } from '@/components/BulkDetail';
import { Badge, EmptyState, buttonClass } from '@/components/ui';
import { authed } from '@/lib/data';
import { formatDate, rupees } from '@/lib/format';
import { pickNs } from '@/lib/i18n/pick';
import { bulk as nsBulk } from '@/lib/i18n/ns/bulk';
import { currentLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** v2 P11d — "मेरे बड़े ऑर्डर". Stays readable when the feature is switched off: money may be in it. */
export default async function Page(): Promise<ReactNode> {
  const lang = await currentLang();
  const t = pickNs(lang, { b: nsBulk }).b;
  const list = await authed<BulkListRow[]>('/bulk-requests/mine');
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">{t.mine}</h1>
      {list.length ? (
        <ul className="space-y-2">
          {list.map((c) => (
            <li key={c.number}>
              <Link href={`/mera/bada-order/${c.number}`} className="fb-card block space-y-1 p-3 no-underline">
                <span className="flex items-center justify-between gap-2">
                  <span className="text-body font-semibold text-ink">
                    {t.occasions[c.occasion]} · {formatDate(c.deliveryDate ?? c.needDate, lang)}
                  </span>
                  <Badge tone={BULK_TONE[c.status] ?? 'muted'}>{Number(c.due) > 0 ? t.advanceIn : t.status[c.status]}</Badge>
                </span>
                <span className="block text-base tabular-nums text-ink-2">
                  {c.number} · {c.finalTotal ? rupees(c.finalTotal) : `${t.est} ${rupees(c.estTotal)}`}
                  {Number(c.due) > 0 ? ` · ${t.dueNow} ${rupees(c.due)}` : ''}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState icon="gift" title={t.mineEmpty} action={<Link href="/bada-order" className={buttonClass('primary', 'md')}>{t.title}</Link>} />
      )}
    </div>
  );
}
