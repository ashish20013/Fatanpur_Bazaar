import { notFound } from 'next/navigation';
import type { ReactNode } from 'react';
import type { CareBookingListItem, CareCentreMine } from '@fb/shared-types';
import { CareDesk } from '@/components/care/CareDesk';
import { ApiError } from '@/lib/api';
import { authed } from '@/lib/data';
import { staffLang } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** v2 P14h — the test centre's desk (404 for a shop that is not one). */
export default async function Page(): Promise<ReactNode> {
  const lang = await staffLang();
  const data = await Promise.all([authed<CareCentreMine>('/seller/care/centre'), authed<CareBookingListItem[]>('/seller/care/bookings')]).catch((e: unknown) => {
    if (e instanceof ApiError && (e.status === 404 || e.status === 403)) notFound();
    throw e;
  });
  return <CareDesk lang={lang} initial={data[0]} bookings={data[1]} />;
}
