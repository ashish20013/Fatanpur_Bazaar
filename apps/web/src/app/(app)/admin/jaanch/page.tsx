import type { ReactNode } from 'react';
import type { CareBookingListItem, CareServiceMine } from '@fb/shared-types';
import { notFound } from 'next/navigation';
import { CareAdmin, type AdminCentre } from '@/components/admin/CareAdmin';
import { ApiError } from '@/lib/api';
import { authed, getMe } from '@/lib/data';

export const dynamic = 'force-dynamic';

/** v2 P14h — test centres (care.manage). */
export default async function Page(): Promise<ReactNode> {
  const [centres, services, bookings] = await Promise.all([authed<AdminCentre[]>('/admin/care/centres'), authed<{ items: CareServiceMine[]; total: number }>('/admin/care/services'), authed<{ items: CareBookingListItem[]; total: number }>('/admin/care/bookings')]).catch((e: unknown) => {
    if (e instanceof ApiError && (e.status === 404 || e.status === 403)) notFound();
    throw e;
  });
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">Test centres and hospitals</h1>
      <CareAdmin centres={centres} services={services} bookings={bookings} owner={(await getMe())?.isGlobalAdmin === true} />
    </div>
  );
}
