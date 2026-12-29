import { Trail } from '@/components/Trail';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { isFeatureOn } from '@fb/shared-types';
import { ListShop } from '@/components/ListShop';
import { getSettings } from '@/lib/data';
import { pickNs } from '@/lib/i18n/pick';
import { listShop as nsListShop } from '@/lib/i18n/ns/listShop';
import { buildMetadata } from '@/lib/seo';
import { photoMode } from '@/lib/photo-mode';
import { currentLang, currentUser } from '@/lib/session';

export const dynamic = 'force-dynamic';

export function generateMetadata(): Metadata {
  return buildMetadata({ title: 'लिस्ट से खरीदें — बोलकर या लिखकर', description: 'जो सामान चाहिए बोलें या लिखें, जाँचें और कार्ट में डालें।', path: '/list', noindex: true });
}

/** v2 P11b (C167, A45) — say or write a whole list (flag `list_shopping`). */
export default async function Page({ searchParams }: { searchParams: Promise<{ photo?: string }> }): Promise<ReactNode> {
  const [lang, s, me] = await Promise.all([currentLang(), getSettings(), currentUser()]);
  if (!isFeatureOn(s.raw, 'list_shopping')) notFound();
  return (
    <div className="mx-auto max-w-lg space-y-3 px-4 pb-24 pt-4">
      <Trail lang={lang} at={[{ name: pickNs(lang, { t: nsListShop }).t.title, path: '/list' }]} />
      <h1 className="text-xl font-bold">{pickNs(lang, { t: nsListShop }).t.title}</h1>
      <ListShop lang={lang} voiceOn={s.raw.list_voice_enabled !== '0'} guideOn={isFeatureOn(s.raw, 'voice_guide')} photo={photoMode(s.raw, Boolean(me), (await searchParams).photo)} />
    </div>
  );
}
