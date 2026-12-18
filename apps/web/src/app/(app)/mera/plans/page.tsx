import Link from 'next/link';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { isFeatureOn, type SubscriptionView } from '@fb/shared-types';
import { EmptyState, buttonClass } from '@/components/ui';
import { SubSummary } from '@/components/plans/SubSummary';
import { authed, getSettings } from '@/lib/data';
import { pickNs } from '@/lib/i18n/pick';
import { plans as nsPlans } from '@/lib/i18n/ns/plans';
import { currentLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** v2 P5d — "मेरे प्लान". */
export default async function MyPlansPage(): Promise<ReactNode> {
  const [lang, settings] = await Promise.all([currentLang(), getSettings()]);
  if (!isFeatureOn(settings.raw, 'plans')) notFound();
  const t = pickNs(lang, { plans: nsPlans }).plans;
  const list = await authed<SubscriptionView[]>('/users/me/plans').catch(() => [] as SubscriptionView[]);
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">{t.mine}</h1>
      {list.length ? (
        <ul className="space-y-3">
          {list.map((s) => (
            <li key={s.subNumber}>
              <Link href={`/mera/plans/${s.subNumber}`} className="fb-card block p-4 no-underline">
                <SubSummary lang={lang} sub={s} />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState icon="calendar" title={t.mineEmpty} action={<Link href="/plans" className={buttonClass('primary', 'md')}>{t.seePlans}</Link>} />
      )}
    </div>
  );
}
