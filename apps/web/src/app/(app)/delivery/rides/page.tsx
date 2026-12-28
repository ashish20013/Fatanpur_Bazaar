import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { isFeatureOn, type DealListItem } from '@fb/shared-types';
import { DealList } from '@/components/deals/DealList';
import { RiderRides, type RiderBoard } from '@/components/delivery/RiderRides';
import { ApiError } from '@/lib/api';
import { authed, getSettings } from '@/lib/data';
import { pickNs } from '@/lib/i18n/pick';
import { deals as nsDeals } from '@/lib/i18n/ns/deals';
import { rides as nsRides } from '@/lib/i18n/ns/rides';
import { staffLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** v2 P10b — the rider's ride board. The API decides: rides switched off → 404, except while his ride is still on (C165). */
export default async function Page(): Promise<ReactNode> {
  const [lang, s] = await Promise.all([staffLang(), getSettings()]);
  const board = await authed<RiderBoard>('/rider/rides').catch((e: unknown) => {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  });
  const later = await authed<DealListItem[]>('/deals/mine').catch(() => [] as DealListItem[]);
  const mine = later.filter((x) => x.side === 'PROVIDER' && x.vehicle && x.status !== 'CANCELLED');
  const { d, r } = pickNs(lang, { d: nsDeals, r: nsRides });
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">{r.board}</h1>
      <DealList lang={lang} items={mine.filter((x) => x.status !== 'DONE')} base="/delivery/deals" />
      <RiderRides lang={lang} initial={board} chatOn={isFeatureOn(s.raw, 'support_chat')} map={s.map} />
      <DealList lang={lang} items={mine.filter((x) => x.status === 'DONE')} title={d.past} base="/delivery/deals" />
    </div>
  );
}
