import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import type { MyReferrals } from '@fb/shared-types';
import { ReferPanel } from '@/components/ReferPanel';
import { authed, getSettings } from '@/lib/data';
import { isFeatureOn } from '@fb/shared-types';
import { currentLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** v2 P8b — Refer & earn (A43). Hidden when the owner switches the feature off. */
export default async function Page(): Promise<ReactNode> {
  const [lang, settings] = await Promise.all([currentLang(), getSettings()]);
  if (!isFeatureOn(settings.raw, 'referral')) notFound();
  const data = await authed<MyReferrals>('/referrals/me');
  return <ReferPanel lang={lang} data={data} />;
}
