import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { isFeatureOn } from '@fb/shared-types';
import { Badge, EmptyState, buttonClass } from '@/components/ui';
import type { ConsultView } from '@/components/ConsultDetail';
import { authed, getSettings } from '@/lib/data';
import { pickNs } from '@/lib/i18n/pick';
import { consult as nsConsult } from '@/lib/i18n/ns/consult';
import { currentLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** v2 P9d-2 — "मेरे परामर्श". */
export default async function Page(): Promise<ReactNode> {
  const [lang, settings] = await Promise.all([currentLang(), getSettings()]);
  if (!isFeatureOn(settings.raw, 'doctor')) notFound();
  const t = pickNs(lang, { consult: nsConsult }).consult;
  const list = await authed<ConsultView[]>('/consultations/mine').catch(() => [] as ConsultView[]);
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">{t.mine}</h1>
      {list.length ? (
        <ul className="space-y-2">
          {list.map((c) => (
            <li key={c.number}>
              <Link href={`/mera/consultations/${c.number}`} className="fb-card block space-y-1 p-3 no-underline">
                <span className="flex items-center justify-between gap-2">
                  <span className="text-body font-semibold text-ink">{c.doctor.name}</span>
                  <Badge tone={c.status === 'CONFIRMED' || c.status === 'COMPLETED' ? 'ok' : c.status === 'PENDING_PAYMENT' ? 'warn' : 'muted'}>{t.status[c.status] ?? c.status}</Badge>
                </span>
                <span className="block text-base tabular-nums text-ink-2">{t.when(c.date, c.start, c.end)}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState icon="stethoscope" title={t.mineEmpty} action={<Link href="/doctors" className={buttonClass('primary', 'md')}>{t.title}</Link>} />
      )}
    </div>
  );
}
