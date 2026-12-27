import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { isFeatureOn, type DealListItem, type WorkMine } from '@fb/shared-types';
import { DealList } from '@/components/deals/DealList';
import { WorkerPanel } from '@/components/WorkerPanel';
import { authed, getMeOrFail, getSettings } from '@/lib/data';
import { pickNs } from '@/lib/i18n/pick';
import { work as nsWork } from '@/lib/i18n/ns/work';
import { currentLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

type Home = { available: boolean; skills: { id: number; name: string; nameHi: string | null }[]; skillChoices: { id: number; name: string; nameHi: string | null }[]; walletBalance: string };

/** v2 P9c-2 (C156) — the worker panel (approved WORKER accounts). */
export default async function WorkerHome(): Promise<ReactNode> {
  const [lang, me, settings] = await Promise.all([currentLang(), getMeOrFail(), getSettings()]);
  if (!me) redirect(`/login?next=${encodeURIComponent('/worker')}`);
  if (me.role !== 'WORKER') redirect('/mera');
  // v2 P14e — his listed jobs (null while the owner keeps services off) and their bookings
  const [home, mine, deals] = await Promise.all([authed<Home>('/worker/home'), authed<WorkMine>('/worker/ads').catch(() => null), authed<DealListItem[]>('/deals/mine').catch(() => [] as DealListItem[])]);
  const booked = deals.filter((x) => x.side === 'PROVIDER' && x.work && x.status !== 'CANCELLED');
  return <WorkerPanel chatOn={isFeatureOn(settings.raw, 'support_chat')} lang={lang} initial={home} mine={mine} bookings={booked.length ? <DealList lang={lang} items={booked} base="/worker/deals" title={pickNs(lang, { w: nsWork }).w.bookings} /> : null} />;
}
