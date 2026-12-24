import type { ReactNode } from 'react';
import { RidesAdmin, type AdminRide } from '@/components/admin/RidesAdmin';
import { authed } from '@/lib/data';

export const dynamic = 'force-dynamic';

/** v2 P10b — every ride (rides.verify): waiting ones first; assign a ready rider or cancel with a full refund. */
export default async function Page(): Promise<ReactNode> {
  const data = await authed<{ items: AdminRide[]; total: number }>('/admin/rides');
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">Rides</h1>
      <RidesAdmin initial={data} />
    </div>
  );
}
