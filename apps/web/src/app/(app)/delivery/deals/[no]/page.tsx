import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { isFeatureOn, type DealView } from '@fb/shared-types';
import { DealRoom } from '@/components/deals/DealRoom';
import { ApiError } from '@/lib/api';
import { authed, getSettings } from '@/lib/data';
import { staffLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** v2 P14d — one booking for later, the rider's side (only its two people; the API answers 404 to anyone else). */
export default async function Page({ params }: { params: Promise<{ no: string }> }): Promise<ReactNode> {
  const [{ no }, lang, s] = await Promise.all([params, staffLang(), getSettings()]);
  if (!/^DL-\d{8}-\d{4,6}$/.test(no)) notFound();
  const v = await authed<DealView>(`/deals/${no}`).catch((e: unknown) => {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  });
  return <DealRoom lang={lang} initial={v} chatOn={isFeatureOn(s.raw, 'support_chat')} />;
}
