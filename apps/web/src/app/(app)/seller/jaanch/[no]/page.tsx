import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import { isFeatureOn, type CareBookingView } from '@fb/shared-types';
import { CareBooking } from '@/components/care/CareBooking';
import { ApiError } from '@/lib/api';
import { authed, getSettings } from '@/lib/data';
import { staffLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** v2 P14h — one test booking, the centre’s side (the API answers 404 to anyone else). */
export default async function Page({ params }: { params: Promise<{ no: string }> }): Promise<ReactNode> {
  const [{ no }, lang, s] = await Promise.all([params, staffLang(), getSettings()]);
  if (!/^CB-\d{8}-\d{4,6}$/.test(no)) notFound();
  const v = await authed<CareBookingView>(`/care/bookings/${no}`).catch((e: unknown) => {
    if (e instanceof ApiError && e.status === 404) notFound();
    throw e;
  });
  return <CareBooking lang={lang} initial={v} chatOn={isFeatureOn(s.raw, 'support_chat')} />;
}
