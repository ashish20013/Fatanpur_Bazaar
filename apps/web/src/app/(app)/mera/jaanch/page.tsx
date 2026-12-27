import type { ReactNode } from 'react';
import Link from 'next/link';
import { isFeatureOn, type CareBookingListItem } from '@fb/shared-types';
import { CareList } from '@/components/care/CareList';
import { buttonClass } from '@/components/ui';
import { authed, getSettings } from '@/lib/data';
import { pickNs } from '@/lib/i18n/pick';
import { care as nsCare } from '@/lib/i18n/ns/care';
import { currentLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** v2 P14h — my tests and reports. They stay readable while the feature is off. */
export default async function Page(): Promise<ReactNode> {
  const [lang, items, { raw }] = await Promise.all([currentLang(), authed<CareBookingListItem[]>('/care/bookings'), getSettings()]);
  const m = pickNs(lang, { m: nsCare }).m;
  return (
    <div className="mx-auto max-w-lg space-y-3 px-4 py-4">
      <h1 className="text-xl font-bold">{m.mine}</h1>
      {items.length ? <CareList lang={lang} items={items} base="/mera/jaanch" /> : <p className="fb-card p-4 text-base">{m.noneMine}</p>}
      {isFeatureOn(raw, 'labs') ? <Link href="/jaanch" className={buttonClass('secondary', 'md', true)}>{m.title}</Link> : null}
      {isFeatureOn(raw, 'hospital') ? <Link href="/hospital" className={buttonClass('secondary', 'md', true)}>{m.hTitle}</Link> : null}
    </div>
  );
}
