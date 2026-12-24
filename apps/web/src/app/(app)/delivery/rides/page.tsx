import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { isFeatureOn } from '@fb/shared-types';
import { RiderRides, type RiderBoard } from '@/components/delivery/RiderRides';
import { authed, getSettings } from '@/lib/data';
import { pickNs } from '@/lib/i18n/pick';
import { rides as nsRides } from '@/lib/i18n/ns/rides';
import { staffLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** v2 P10b — the rider's ride board (flag `rides`). */
export default async function Page(): Promise<ReactNode> {
  const [lang, s] = await Promise.all([staffLang(), getSettings()]);
  if (!isFeatureOn(s.raw, 'rides')) notFound();
  const board = await authed<RiderBoard>('/rider/rides');
  const r = pickNs(lang, { r: nsRides }).r;
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">{r.board}</h1>
      <RiderRides lang={lang} initial={board} chatOn={isFeatureOn(s.raw, 'support_chat')} />
    </div>
  );
}
