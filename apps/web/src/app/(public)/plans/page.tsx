import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { FeatureJoin } from '@/components/JoinCard';
import { isFeatureOn, type AddressView, type PlanView } from '@fb/shared-types';
import { Breadcrumbs } from '@/components/list';
import { EmptyState } from '@/components/ui';
import { PlanCard } from '@/components/plans/PlanCard';
import { authed, getMe, getSettings } from '@/lib/data';
import { safeApi } from '@/lib/api';
import { pickNs } from '@/lib/i18n/pick';
import { plans as nsPlans } from '@/lib/i18n/ns/plans';
import { buildMetadata } from '@/lib/seo';
import { currentLang } from '@/lib/session';

export function generateMetadata(): Metadata {
  return buildMetadata({ title: 'साप्ताहिक / मासिक प्लान', description: 'सब्ज़ी, फल, राशन का साप्ताहिक या मासिक प्लान — सुबह या शाम, मुफ़्त डिलीवरी, कभी भी बंद करें। रानीगंज, प्रतापगढ़।', path: '/plans' });
}

/** v2 P5d — the plans the admin made (MASTER §9). Hidden (404) while the owner keeps the feature OFF. */
export default async function PlansPage(): Promise<ReactNode> {
  const [lang, settings, me] = await Promise.all([currentLang(), getSettings(), getMe()]);
  if (!isFeatureOn(settings.raw, 'plans')) notFound();
  const t = pickNs(lang, { plans: nsPlans }).plans;
  const [list, addresses] = await Promise.all([
    safeApi<PlanView[]>('/plans', [], 60),
    me ? authed<AddressView[]>('/users/me/addresses').catch(() => [] as AddressView[]) : Promise.resolve([] as AddressView[]),
  ]);
  const slots = { morning: settings.raw.plan_morning_label || 'सुबह 7–10 बजे', evening: settings.raw.plan_evening_label || 'शाम 5–8 बजे' };
  return (
    <div className="mx-auto max-w-3xl space-y-4 px-4 py-4">
      <Breadcrumbs items={[{ name: lang === 'hi' ? 'होम' : 'Home', path: '/' }, { name: t.title, path: '/plans' }]} />
      <h1 className="fb-display text-2xl">{t.title}</h1>
      <p className="text-base text-ink-2">{t.intro}</p>
      {list.length ? (
        <ul className="space-y-4">
          {list.map((p) => (
            <li key={p.id}>
              <PlanCard lang={lang} plan={p} loggedIn={Boolean(me)} addresses={addresses} slots={slots} />
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState icon="calendar" title={t.none} />
      )}
      <FeatureJoin slug="plans" />
    </div>
  );
}
