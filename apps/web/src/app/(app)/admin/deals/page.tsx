import type { ReactNode } from 'react';
import { DealsAdmin, type AdminDeal } from '@/components/admin/DealsAdmin';
import { authed } from '@/lib/data';

export const dynamic = 'force-dynamic';

/** v2 P14d — bookings for later (rides.verify). */
export default async function Page(): Promise<ReactNode> {
  const data = await authed<{ items: AdminDeal[]; total: number }>('/admin/deals');
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">Bookings for later</h1>
      <DealsAdmin initial={data} />
    </div>
  );
}
