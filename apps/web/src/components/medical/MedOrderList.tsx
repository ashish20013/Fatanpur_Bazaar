import Link from 'next/link';
import type { MedOrderListItem } from '@fb/shared-types';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { medical as nsMed } from '@/lib/i18n/ns/medical';
import { istWhen, rs } from './bits';

const HOT = { CUSTOMER: ['UNPAID', 'OUT'], STORE: ['OPEN', 'PLACED', 'TAKEN', 'ACCEPTED', 'READY', 'OUT'], ADMIN: [] as string[] };

/** The customer's orders (/mera/dawa) and the store's (/seller/dawa): what waits for this person is marked. */
export function MedOrderList({ lang, items, base }: { lang: Lang; items: MedOrderListItem[]; base: string }): React.ReactNode {
  const m = pickNs(lang, { m: nsMed }).m;
  return (
    <ul className="space-y-2">
      {items.map((v) => {
        const hot = HOT[v.side].includes(v.status) || (v.side === 'STORE' && v.returnOpen);
        return (
          <li key={v.medNumber}>
            <Link href={`${base}/${v.medNumber}`} prefetch={false} className={`block min-h-14 rounded border bg-card p-3 text-base no-underline ${hot ? 'border-em-700' : 'border-line'}`}>
              <span className="flex flex-wrap justify-between gap-2">
                <b className="text-ink">
                  {v.side === 'STORE' ? (v.customerName ?? v.village ?? m.parchi) : (v.storeName ?? m.parchi)}
                  {v.total ? <span className="tabular-nums"> · ₹{rs(v.total)}</span> : ''}
                </b>
                <span className={hot ? 'font-semibold text-em-700' : 'text-ink-2'}>{v.returnOpen ? m.retOpen : v.side === 'STORE' ? m.stShop[v.status] : m.st[v.status]}</span>
              </span>
              <span className="block text-sm text-ink-2">{istWhen(v.createdAt, lang)}{v.kind === 'PARCHI' ? ` · ${m.parchi}` : ''}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
