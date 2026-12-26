import type { ReactNode } from 'react';
import type { RideLegalCheck, RideVehicle } from '@fb/shared-types';
import { RideVehiclesAdmin } from '@/components/admin/RideVehiclesAdmin';
import { authed, getMe } from '@/lib/data';

export const dynamic = 'force-dynamic';

/** v2 P10a — ride vehicles, their papers and the owner's legal check (rides.verify). */
export default async function Page(): Promise<ReactNode> {
  const [rows, legal, me] = await Promise.all([authed<RideVehicle[]>('/admin/ride-vehicles'), authed<RideLegalCheck[]>('/admin/ride-legal-checks'), getMe()]);
  return (
    <div className="space-y-3">
      <h1 className="text-xl font-bold">Ride vehicles</h1>
      <RideVehiclesAdmin rows={rows} legal={legal} isOwner={!!me?.isGlobalAdmin} />
    </div>
  );
}
