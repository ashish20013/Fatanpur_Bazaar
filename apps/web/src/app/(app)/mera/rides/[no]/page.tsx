import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { isFeatureOn, type RideView } from '@fb/shared-types';
import { RideDetail } from '@/components/RideDetail';
import { ApiError } from '@/lib/api';
import { authed, getSettings } from '@/lib/data';
import { currentLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** v2 P10b — one ride (own only; the API answers 404 for anyone else's). */
export default async function Page({ params, searchParams }: { params: Promise<{ no: string }>; searchParams: Promise<{ check?: string }> }): Promise<ReactNode> {
  const [{ no }, sp, lang] = await Promise.all([params, searchParams, currentLang()]);
  if (!/^RD-\d{8}-\d{4,6}$/.test(no)) notFound();
  let v: RideView;
  try {
    v = await authed<RideView>(`/rides/${no}`);
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  }
  const s = await getSettings();
  return <RideDetail lang={lang} initial={v} check={sp.check === '1'} chatOn={isFeatureOn(s.raw, 'support_chat')} map={s.map} />;
}
