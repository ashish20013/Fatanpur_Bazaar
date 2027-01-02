import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { isFeatureOn, type AddressView, type DealView } from '@fb/shared-types';
import { DealRoom } from '@/components/deals/DealRoom';
import { ApiError } from '@/lib/api';
import { authed, getSettings } from '@/lib/data';
import { currentLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** v2 P14d — one booking for later, the customer's side (only its two people; the API answers 404 to anyone else). */
export default async function Page({ params, searchParams }: { params: Promise<{ no: string }>; searchParams: Promise<{ check?: string }> }): Promise<ReactNode> {
  const [{ no }, sp, lang, s] = await Promise.all([params, searchParams, currentLang(), getSettings()]);
  if (!/^DL-\d{8}-\d{4,6}$/.test(no)) notFound();
  const v = await authed<DealView>(`/deals/${no}`).catch((e: unknown) => {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  });
  const addresses = v.canOffer ? await authed<AddressView[]>('/users/me/addresses').catch(() => [] as AddressView[]) : [];
  return <DealRoom lang={lang} initial={v} addresses={addresses} chatOn={isFeatureOn(s.raw, 'support_chat')} check={sp.check === '1'} />;
}
