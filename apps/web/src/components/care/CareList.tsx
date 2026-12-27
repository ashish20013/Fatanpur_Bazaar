import Link from 'next/link';
import { sayWhen, type CareBookingListItem } from '@fb/shared-types';
import type { Lang } from '@/lib/i18n';
import { pickNs } from '@/lib/i18n/pick';
import { care as nsCare, careWords } from '@/lib/i18n/ns/care';

const HOT = { CUSTOMER: ['UNPAID', 'COMING', 'REPORTED'], CENTRE: ['BOOKED', 'ACCEPTED', 'COMING', 'DONE'], ADMIN: [] as string[] };

/** The customer's bookings (/mera/jaanch) and the centre's (/seller/jaanch): what waits for this person is marked. */
export function CareList({ lang, items, base }: { lang: Lang; items: CareBookingListItem[]; base: string }): React.ReactNode {
  const words = pickNs(lang, { m: nsCare }).m;
  return (
    <ul className="space-y-2">
      {items.map((v) => {
        const m = careWords(words, v.kind === 'HOSPITAL');
        const hot = HOT[v.side].includes(v.status);
        const desk = v.side === 'CENTRE';
        return (
          <li key={v.bookingNo}>
            <Link href={`${base}/${v.bookingNo}`} prefetch={false} className={`block min-h-14 rounded border bg-card p-3 text-base no-underline ${hot ? 'border-em-700' : 'border-line'}`}>
              <span className="flex flex-wrap justify-between gap-2">
                <b className="text-ink">{v.now ? `🚑 ${m.nowTag} · ` : ''}{sayWhen(v.date, v.time, lang)}</b>
                <span className={v.late && desk ? 'font-semibold text-danger' : hot ? 'font-semibold text-em-700' : 'text-ink-2'}>{(desk ? m.stDesk : m.st)[v.status]}</span>
              </span>
              <span className="block text-ink">{v.tests.join(', ')}</span>
              <span className="block text-sm text-ink-2">{desk ? [v.patientName, v.village, m.howsDesk[v.how]].filter(Boolean).join(' · ') : `${v.centreName} · ${v.patientName}`}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
